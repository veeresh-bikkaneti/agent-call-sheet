import test from "node:test";
import assert from "node:assert/strict";
import { buildLines, serialize } from "../hooks/lib/events.mjs";

const NOW = new Date("2026-01-01T00:00:00Z");

test("SubagentStart records parent->child handoff with seat and role", () => {
  const [parent, child] = buildLines("SubagentStart", { agent_type: "reviewer", agent_id: "abcd1234ef" }, NOW);
  assert.equal(parent.agent, "main");
  assert.equal(parent.waiting_on, "reviewer-abcd1234");
  assert.equal(child.agent, "reviewer-abcd1234");
  assert.equal(child.task, "reviewer-abcd1234");
  assert.equal(child.status, "running");
});

test("SubagentStop carries the child's message summary", () => {
  const [child, parent] = buildLines("SubagentStop", { agent_type: "reviewer", agent_id: "abcd1234", last_assistant_message: "all\nclear" }, NOW);
  assert.equal(child.say, "all clear");
  assert.equal(child.status, "done");
  assert.equal(parent.say, "result from reviewer-abcd1234");
});

test("untyped subagent events are internal helpers, not seats", () => {
  // Real SubagentStop payload shape from a live parallel run: id and message, empty agent_type.
  const helperStop = { agent_id: "ac6cbc21121a27ebc", agent_type: "", last_assistant_message: "Wait for the four line counts" };
  assert.deepEqual(buildLines("SubagentStop", helperStop, NOW), []);
  assert.deepEqual(buildLines("SubagentStop", { agent_id: "a1" }, NOW), []);
  assert.deepEqual(buildLines("SubagentStart", { agent_id: "a1", agent_type: " " }, NOW), []);
  assert.equal(buildLines("SubagentStop", { agent_id: "a1", agent_type: "Explore" }, NOW).length, 2);
});

test("PostToolUse attributes steps to the subagent seat or main, never logs commands", () => {
  const [a] = buildLines("PostToolUse", { tool_name: "Bash", tool_input: { command: "echo SECRET" } }, NOW);
  assert.equal(a.agent, "main");
  assert.equal(a.say, "Bash");
  const [b] = buildLines("PostToolUse", { tool_name: "Edit", tool_input: { file_path: "/x/y.md" }, agent_id: "ff00", agent_type: "builder" }, NOW);
  assert.equal(b.agent, "builder-ff00");
  assert.equal(b.say, "Edit /x/y.md");
});

test("Stop closes the turn", () => {
  assert.equal(buildLines("Stop", {}, NOW)[0].status, "done");
});

test("malformed or unknown input yields no lines", () => {
  for (const p of [null, undefined, "x", 5, [], {}]) assert.deepEqual(buildLines("PostToolUse", p, NOW), []);
  assert.deepEqual(buildLines("Nope", {}, NOW), []);
});

test("serialize emits exactly one JSON object per line, even with hostile text", () => {
  const lines = buildLines("SubagentStop", { agent_type: "a\nb", agent_id: "1", last_assistant_message: "x\n{\"y\":1}\r\n".repeat(200) }, NOW);
  const text = serialize(lines);
  const rows = text.split("\n");
  assert.equal(rows.pop(), "");
  assert.equal(rows.length, lines.length);
  for (const r of rows) assert.equal(typeof JSON.parse(r).agent, "string");
});

test("every line fills the board client's required fields with non-empty strings", () => {
  const evs = [["SubagentStart", { agent_type: "r", agent_id: "1" }], ["SubagentStop", {}], ["PostToolUse", { tool_name: "Bash" }], ["Stop", {}]];
  for (const [e, p] of evs)
    for (const l of buildLines(e, p))
      for (const f of ["agent", "task", "phase", "status", "artifact"]) assert.ok(typeof l[f] === "string" && l[f] !== "", `${e}.${f}`);
});

test("parallel seats of one type never hold the same task, and every claim is released", () => {
  // The board's claim fold (status-contract v3): running claims a task, the same agent's done releases it.
  const a = { agent_type: "Explore", agent_id: "aaaaaaaa1" };
  const b = { agent_type: "Explore", agent_id: "bbbbbbbb1" };
  const step = { tool_name: "Read", tool_input: { file_path: "/x" } };
  const claims = new Map();
  const run = (event, p) => {
    for (const l of buildLines(event, p, NOW)) {
      const held = claims.get(l.task) ?? new Set();
      if (l.status === "running") held.add(l.agent);
      else held.delete(l.agent);
      claims.set(l.task, held);
      assert.ok(held.size <= 1, `${l.task} is held by ${[...held]}`);
    }
  };
  run("SubagentStart", a); run("SubagentStart", b);
  run("PostToolUse", { ...step, ...a }); run("PostToolUse", { ...step, ...b }); run("PostToolUse", step);
  run("SubagentStop", a); run("SubagentStop", b); run("Stop", {});
  assert.deepEqual([...claims].filter(([, h]) => h.size).map(([t]) => t), []);
});
