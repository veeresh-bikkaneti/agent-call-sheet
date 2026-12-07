import test from "node:test";
import assert from "node:assert/strict";
import { buildLines, serialize } from "../hooks/lib/events.mjs";
import { deckRows, foldDeck, tailOffset } from "../hooks/lib/deck.mjs";

const run = (...evs) => serialize(evs.flatMap(([e, p]) => buildLines(e, p)));

test("deck shows seats, handoff feed, steps and gate from hook output", () => {
  const text = run(
    ["SubagentStart", { agent_type: "builder", agent_id: "aa11" }],
    ["PostToolUse", { tool_name: "Edit", tool_input: { file_path: "a.md" }, agent_id: "aa11", agent_type: "builder" }],
    ["SubagentStart", { agent_type: "checker", agent_id: "bb22" }],
    ["SubagentStop", { agent_type: "builder", agent_id: "aa11", last_assistant_message: "built it" }],
  ) + JSON.stringify({ agent: "checker-bb22", task: "t", phase: "GATE", status: "blocked", artifact: "" }) + "\n";
  const d = foldDeck(text);
  assert.equal(d.steps, 1);
  assert.equal(d.gate, "blocked");
  assert.deepEqual(d.seats.map((s) => [s.seat, s.status]), [["builder-aa11", "done"], ["checker-bb22", "blocked"]]);
  assert.ok(d.feed.some((f) => f.from === "main" && f.to === "builder-aa11"));
  assert.ok(d.feed.some((f) => f.from === "builder-aa11" && f.text === "built it"));
  assert.ok(d.feed.some((f) => f.from === "builder-aa11" && f.to === "main"));
  assert.match(deckRows(d)[0], /seats 0\/2 active|seats 1\/2 active/);
});

test("malformed lines are skipped and counted, never thrown", () => {
  const d = foldDeck('{"agent":"x"}\nnot json\n[1]\nnull\n{"agent":"s","status":"running","say":"hi"}\n\n{');
  assert.equal(d.skipped, 5);
  assert.equal(d.seats.length, 1);
  assert.deepEqual(foldDeck(undefined).seats, []);
});

test("feed keeps only the latest six and tail starts inside large files", () => {
  const lines = Array.from({ length: 20 }, (_, i) => JSON.stringify({ agent: "s", status: "running", say: `m${i}` })).join("\n");
  assert.deepEqual(foldDeck(lines).feed.map((f) => f.text), ["m14", "m15", "m16", "m17", "m18", "m19"]);
  assert.equal(tailOffset(10), 0);
  assert.equal(tailOffset(100 * 1024), 60 * 1024);
});
