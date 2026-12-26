import test from "node:test";
import assert from "node:assert/strict";
import { buildLines, serialize } from "../hooks/lib/events.mjs";
import { createDeck, deckRows, poll } from "../hooks/lib/deck.mjs";

const T0 = Date.parse("2026-01-01T00:00:00Z");
const at = (s, e, p, extra) => serialize(buildLines(e, p, extra, new Date(T0 + s * 1000)));
const A = { agent_type: "builder", agent_id: "aa11" };
const B = { agent_type: "checker", agent_id: "bb22" };
const fold = (text) => { const d = createDeck(); d.consume(text); return d.view(); };

test("the deck says what each seat was asked, what it is doing, and who needs the person", () => {
  const text = at(0, "SubagentStart", A, { title: "Build it" }) + at(0, "SubagentStart", B) +
    at(1, "PostToolUse", { tool_name: "Agent", tool_input: { description: "Check it", subagent_type: "checker" }, tool_response: { status: "async_launched", agentId: "bb22" } }) +
    at(5, "PostToolUseFailure", { ...A, tool_name: "Bash" }) +
    at(65, "SubagentStop", A, { tokens: 12345 }) + at(66, "PermissionRequest", { ...B, tool_name: "Edit", tool_input: { file_path: "a.md" } });
  assert.deepEqual(deckRows(fold(text), T0 + 70000), [
    "Call sheet · 1 waiting for you · 1 done",
    "! checker-bb22 “Check it” · needs your permission: Edit a.md · 1m 10s",
    "✓ builder-aa11 “Build it” · done · 1 step · 1 failed · 12.3k tokens · 1m 5s",
  ]);
});

test("the deck can tell which call an agent is waiting on", () => {
  const d = createDeck();
  d.consume(at(0, "SubagentStart", A) + at(1, "PermissionRequest", { ...A, tool_name: "Bash" }) + at(1, "PermissionRequest", { tool_name: "Edit" }));
  assert.equal(d.waiting("aa11", "Bash"), "builder-aa11");
  assert.equal(d.waiting("aa11", "Read"), undefined);
  assert.equal(d.waiting(undefined, "Edit"), "main");
  d.consume(at(2, "ToolRun", { ...A, tool_name: "Bash" }));
  assert.equal(d.waiting("aa11", "Bash"), undefined);
  assert.deepEqual(deckRows(d.view(), T0 + 3000)[0], "Call sheet · 1 working");
});

test("finished seats fold away after a while; nothing recorded draws nothing", () => {
  const seats = fold(at(0, "SubagentStart", A) + at(1, "SubagentStop", A));
  assert.equal(deckRows(seats, T0 + 5000).length, 2);
  assert.deepEqual(deckRows(seats, T0 + 60000), ["Call sheet · 1 done"]);
  assert.deepEqual(deckRows(fold(at(0, "Stop", {}))), []);
});

test("long crews are cut with a count", () => {
  const text = Array.from({ length: 9 }, (_, i) => at(i, "SubagentStart", { agent_type: "x", agent_id: `n${i}` })).join("");
  const rows = deckRows(fold(text), T0 + 9000);
  assert.equal(rows.length, 8);
  assert.equal(rows.at(-1), "+3 more");
});

test("malformed lines are skipped", () => {
  assert.equal(fold(`nope\n5\nnull\n{"agent":3}\n${at(0, "SubagentStart", A)}`).length, 1);
});

const reader = (get) => async (offset, length) => get().subarray(offset, offset + length).toString("utf8");

test("poll folds appends, holds back a partial line, and restarts on a new or shorter file", async () => {
  let buf = Buffer.from(at(0, "SubagentStart", { ...A, agent_type: "bü" }) + '{"agent":"par');
  const deck = createDeck(), cur = { offset: 0 };
  const go = (path = "a") => poll(deck, cur, path, buf.length, reader(() => buf));
  await go();
  assert.equal(deck.view().length, 1);
  buf = Buffer.concat([buf, Buffer.from('tial","status":"running"}\n')]);
  await go();
  assert.equal(deck.view().length, 2);
  buf = Buffer.from(at(0, "SubagentStart", B));
  await go();
  assert.deepEqual(deck.view().map((s) => s.seat), ["checker-bb22"]);
  await go("b");
  assert.equal(deck.view().length, 1);
});

test("a large backlog is caught up in one poll, past an oversized line", async () => {
  const line = at(0, "PostToolUse", { ...A, tool_name: "Read" });
  const buf = Buffer.from("x".repeat(1100000) + "\n" + line.repeat(15000));
  assert.ok(buf.length > 3 * 1024 * 1024);
  const deck = createDeck();
  await poll(deck, { offset: 0 }, "a", buf.length, reader(() => buf));
  assert.equal(deck.view()[0].steps, 15000);
});
