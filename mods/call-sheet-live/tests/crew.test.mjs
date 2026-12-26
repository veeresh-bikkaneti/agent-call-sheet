import test from "node:test";
import assert from "node:assert/strict";
import { pick, record, rowsFor, summaryFor } from "../hooks/lib/crew.mjs";

const agent = (id, over = {}) => ({ id, type: "Explore", description: "Count files", status: "running", startTime: 0, ...over });

test("a row says who, what, under whom, and how long it has been quiet", () => {
  const rows = rowsFor([agent("aaaaaaaa1"), agent("bbbbbbbb2", { parentId: "aaaaaaaa1" })], new Map([["aaaaaaaa1", { at: 290000, tool: "Read" }]]),
    new Set(["bbbbbbbb2\taaaaaaaa1"]), 300000);
  assert.equal(rows[0].line, "1. ▸ Explore-aaaaaaaa “Count files” · running · under main · last tool Read");
  assert.equal(rows[1].line, "2. ▸ Explore-bbbbbbbb “Count files” · running · under Explore-aaaaaaaa · messaged Explore-aaaaaaaa · quiet 5m 0s");
});

test("waiting agents come first and finished ones are not counted", () => {
  const agents = [agent("a", { status: "completed" }), agent("b", { status: "waiting" })];
  assert.deepEqual(rowsFor(agents, new Map(), new Set(), 0).map((r) => [r.id, r.active]), [["b", true], ["a", false]]);
  assert.equal(summaryFor(agents, new Map(), 0), "Call sheet · 1 active · 1 waiting · /crew");
  assert.equal(summaryFor([agents[0]], new Map(), 0), "");
});

test("a later tool call shows as activity since the nudge", () => {
  const line = (at) => rowsFor([agent("a")], new Map([["a", { at, nudgedAt: 10 }]]), new Set(), 20)[0].line;
  assert.match(line(5), /nudge sent$/);
  assert.match(line(15), /activity since nudge$/);
});

test("pick takes a shown number or an unambiguous start of an id", () => {
  const agents = [agent("ab1"), agent("ab2", { startTime: 1 })];
  assert.equal(pick(agents, "2").id, "ab2");
  assert.equal(pick(agents, "ab1").id, "ab1");
  assert.equal(pick(agents, "ab"), null);
  assert.equal(pick(agents, "9"), null);
});

test("the log drops every field and value that could carry someone's text", () => {
  const out = JSON.parse(record({ event: "nudge", agent: "a1", status: "sent", text: "secret", description: "x", tool: "rm -rf /", to: "two words" }, 0));
  assert.deepEqual(out, { v: 1, ts: "1970-01-01T00:00:00.000Z", event: "nudge", agent: "a1", status: "sent" });
});
