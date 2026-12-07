import test from "node:test";
import assert from "node:assert/strict";
import { buildLines, serialize } from "../hooks/lib/events.mjs";
import { createDeck, deckRows, foldDeck, poll } from "../hooks/lib/deck.mjs";

const run = (...evs) => serialize(evs.flatMap(([e, p]) => buildLines(e, p)));

test("deck shows seats, handoff feed and steps from hook output", () => {
  const text = run(
    ["SubagentStart", { agent_type: "builder", agent_id: "aa11" }],
    ["PostToolUse", { tool_name: "Edit", tool_input: { file_path: "a.md" }, agent_id: "aa11", agent_type: "builder" }],
    ["SubagentStart", { agent_type: "checker", agent_id: "bb22" }],
    ["SubagentStop", { agent_type: "builder", agent_id: "aa11", last_assistant_message: "built it" }],
  ) + JSON.stringify({ agent: "checker-bb22", task: "t", phase: "BUILD", status: "blocked", artifact: "-" }) + "\n";
  const d = foldDeck(text);
  assert.equal(d.steps, 1);
  assert.equal("gate" in d, false);
  assert.deepEqual(d.seats.map((s) => [s.seat, s.status]), [["builder-aa11", "done"], ["checker-bb22", "blocked"]]);
  assert.ok(d.feed.some((f) => f.from === "main" && f.to === "builder-aa11"));
  assert.ok(d.feed.some((f) => f.from === "builder-aa11" && f.text === "built it"));
  assert.ok(d.feed.some((f) => f.from === "builder-aa11" && f.to === "main"));
  assert.equal(deckRows(d)[0], "Call sheet · seats 0/2 active · steps 1");
});

test("malformed lines are skipped and counted, never thrown", () => {
  const d = foldDeck('{"agent":"x"}\nnot json\n[1]\nnull\n{"agent":"s","status":"running","say":"hi"}\n\n{');
  assert.equal(d.skipped, 5);
  assert.equal(d.seats.length, 1);
  assert.deepEqual(foldDeck(undefined).seats, []);
});

test("feed keeps only the latest six", () => {
  const lines = Array.from({ length: 20 }, (_, i) => JSON.stringify({ agent: "s", status: "running", say: `m${i}` })).join("\n");
  assert.deepEqual(foldDeck(lines).feed.map((f) => f.text), ["m14", "m15", "m16", "m17", "m18", "m19"]);
});

const bigRun = () => {
  const early = JSON.stringify({ agent: "early-e1", task: "t", phase: "SUBAGENT", status: "running", artifact: "-", say: "é early" }) + "\n";
  const steps = Array.from({ length: 400 }, (_, i) => JSON.stringify({ agent: "worker-w1", task: "Edit", phase: "STEP", status: "running", artifact: `f${i}`, say: "x".repeat(300) + "é" }) + "\n").join("");
  return Buffer.from(early + steps);
};
const reader = (buf) => async (offset, length) => buf.subarray(offset, offset + length).toString("utf8");

test("a run far past the old 40 KB window keeps every seat and every step", async () => {
  const buf = bigRun();
  assert.ok(buf.length > 100 * 1024);
  const deck = createDeck();
  const cursor = { offset: 0 };
  await poll(deck, cursor, buf.length, reader(buf));
  const v = deck.view();
  assert.deepEqual(v.seats.map((s) => s.seat), ["early-e1", "worker-w1"]);
  assert.equal(v.steps, 400);
  assert.equal(cursor.offset, buf.length);
});

test("growth is read incrementally across partial lines; truncation resets", async () => {
  const buf = bigRun();
  const deck = createDeck();
  const cursor = { offset: 0 };
  for (let size = 1000; ; size = Math.min(size + 7001, buf.length)) {
    await poll(deck, cursor, size, reader(buf));
    if (size === buf.length) break;
  }
  assert.equal(deck.view().steps, 400);
  assert.equal(deck.view().skipped, 0);
  await poll(deck, cursor, 10, reader(Buffer.alloc(0)));
  assert.equal(deck.view().steps, 0);
  assert.equal(cursor.offset, 0);
});

test("a run file replaced by a larger one is refolded from the start", async () => {
  const L = (agent, ts) => JSON.stringify({ agent, task: "t", phase: "SUBAGENT", status: "running", artifact: "-", say: "hi", ts }) + "\n";
  let buf = Buffer.from(L("old-a", "2026-01-01T00:00:00.000Z") + L("old-b", "2026-01-01T00:00:01.000Z"));
  const read = async (o, n) => buf.subarray(o, o + n).toString("utf8");
  const deck = createDeck();
  const cursor = { offset: 0 };
  await poll(deck, cursor, buf.length, read);
  assert.deepEqual(deck.view().seats.map((s) => s.seat), ["old-a", "old-b"]);
  const oldSize = buf.length;
  buf = Buffer.from(L("new-a", "2026-02-02T00:00:00.000Z") + L("new-b", "2026-02-02T00:00:01.000Z") + L("new-c", "2026-02-02T00:00:02.000Z"));
  assert.ok(buf.length >= oldSize);
  await poll(deck, cursor, buf.length, read);
  assert.deepEqual(deck.view().seats.map((s) => s.seat), ["new-a", "new-b", "new-c"]);
  assert.equal(deck.view().skipped, 0);
  assert.equal(cursor.offset, buf.length);
});

test("appending to the same file keeps the fold (no spurious reset)", async () => {
  const line = (i) => JSON.stringify({ agent: `s${i}`, task: "t", phase: "SUBAGENT", status: "running", artifact: "-", ts: "2026-01-01T00:00:00.000Z" }) + "\n";
  let buf = Buffer.from(line(1));
  const reads = [];
  const read = async (o, n) => (reads.push([o, n]), buf.subarray(o, o + n).toString("utf8"));
  const deck = createDeck();
  const cursor = { offset: 0 };
  await poll(deck, cursor, buf.length, read);
  buf = Buffer.concat([buf, Buffer.from(line(2))]);
  reads.length = 0;
  await poll(deck, cursor, buf.length, read);
  assert.deepEqual(deck.view().seats.map((s) => s.seat), ["s1", "s2"]);
  assert.ok(reads.every(([o]) => o === 0 ? true : o === cursor.offset - Buffer.byteLength(line(2))));
  assert.equal(reads.filter(([o]) => o !== 0).length, 1);
});
