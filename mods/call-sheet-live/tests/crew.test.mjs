import test from "node:test";
import assert from "node:assert/strict";
import { noteDelivery, outlived, pick, record, remember, rowsFor, summaryFor } from "../hooks/lib/crew.mjs";
import { addEntry, mascotFor, talkLines, talkText } from "../hooks/lib/talk.mjs";

const agent = (id, over = {}) => ({ id, type: "Explore", description: "Count files", status: "running", startTime: 0, ...over });

test("a row leads with state and keeps task, parent and messages on their own lines", () => {
  const rows = rowsFor([agent("aaaaaaaa1"), agent("bbbbbbbb2", { parentId: "aaaaaaaa1", startTime: 1 })],
    new Map([["aaaaaaaa1", { at: 290000, tool: "Read" }]]), new Set(["bbbbbbbb2\taaaaaaaa1"]), 300000);
  assert.deepEqual([rows[0].head, rows[0].task, rows[0].who], ["1. ▸ running · last tool Read", "“Count files”", "Explore-aaaaaaaa · under main"]);
  assert.equal(rows[1].head, "2. ▸ running · quiet 5m 0s");
  assert.equal(rows[1].who, "Explore-bbbbbbbb · under #1 “Count files” · messaged #1 “Count files”");
});

test("numbers do not move when a status changes, and finished ones are not counted", () => {
  const agents = [agent("a", { status: "completed" }), agent("b", { status: "waiting", startTime: 1 })];
  assert.deepEqual(rowsFor(agents, new Map(), new Set(), 0).map((r) => [r.id, r.number, r.active]), [["a", 1, false], ["b", 2, true]]);
  assert.equal(pick(agents, "1").id, "a");
  assert.equal(summaryFor(agents, new Map(), 1), "Call sheet · 1 active · 1 waiting · /crew");
});

test("an agent the engine drops stays listed, as ended if nobody saw how", () => {
  const known = new Map();
  remember(known, [agent("a", { status: "failed" }), agent("b")]);
  assert.deepEqual(remember(known, []).map((a) => a.status), ["failed", "ended"]);
  for (let i = 0; i < 60; i++) remember(known, [agent(`x${i}`, { status: "completed" })]);
  assert.equal(known.size, 50);
});

test("a task description cannot fake a field", () => {
  const row = rowsFor([agent("a", { description: "x” · completed · under main" })], new Map(), new Set(), 0)[0];
  assert.equal(row.task, "“x' ' completed ' under main”");
});

test("a later tool call shows as activity since the nudge", () => {
  const head = (at) => rowsFor([agent("a")], new Map([["a", { at, nudgedAt: 10 }]]), new Set(), 20)[0].head;
  assert.match(head(5), /nudge sent$/);
  assert.match(head(15), /activity since nudge$/);
});

test("pick takes a shown number or an unambiguous start of an id", () => {
  const agents = [agent("ab1"), agent("ab2", { startTime: 1 })];
  assert.equal(pick(agents, "2").id, "ab2");
  assert.equal(pick(agents, "ab1").id, "ab1");
  assert.equal(pick(agents, "ab"), null);
  assert.equal(pick(agents, "9"), null);
});

test("the log drops every field and value that could carry someone's text", () => {
  const out = JSON.parse(record({ event: "nudge", agent: "a1", status: "sent", text: "secret", description: "x", tool: "not a tool!", to: "two words" }, 0));
  assert.deepEqual(out, { v: 1, ts: "1970-01-01T00:00:00.000Z", event: "nudge", agent: "a1", status: "sent" });
});

test("a resumed agent keeps its number", () => {
  const known = new Map();
  remember(known, [agent("a"), agent("b", { startTime: 1 })]);
  const after = remember(known, [agent("a", { startTime: 9 }), agent("b", { startTime: 1 })]);
  assert.deepEqual(rowsFor(after, new Map(), new Set(), 9).map((r) => r.id), ["a", "b"]);
});

test("a long call is shown, and a quick one beside it does not hide it", () => {
  const calls = new Map([["a", new Map([[1, { tool: "Bash", since: 0 }], [2, { tool: "Read", since: 59000 }]])]]);
  assert.equal(rowsFor([agent("a")], new Map(), new Set(), 60000, calls)[0].head, "1. ▸ running · in Bash 1m 0s, a nudge waits for it");
  assert.equal(rowsFor([agent("a", { status: "completed" })], new Map(), new Set(), 60000, calls)[0].head, "1. ✓ completed");
  assert.equal(rowsFor([agent("a")], new Map(), new Set(), 20000, calls)[0].head, "1. ▸ running");
});

test("an undelivered message shows on its sender, and its recipient cannot fake a field", () => {
  const [row] = rowsFor([agent("aaaaaaaa1")], new Map(), new Set(), 0, new Map(), new Map([["aaaaaaaa1", "x · nudge sent"]]));
  assert.equal(row.who, "Explore-aaaaaaaa · under main · not delivered to “x ' nudge sent”");
});

test("a failed message is cleared only by one that reaches the same recipient", () => {
  const failed = new Map();
  noteDelivery(failed, "a", "nobody", false);
  noteDelivery(failed, "a", "main", true);
  assert.equal(failed.get("a"), "nobody");
  noteDelivery(failed, "a", "nobody", true);
  assert.equal(failed.size, 0);
});

test("the sent notice expires on later activity or an end, not on an earlier one", () => {
  const sent = { id: "a", at: 10 };
  assert.equal(outlived(sent, { at: 5, endedAt: 9 }), false);
  assert.equal(outlived(sent, { at: 11 }), true);
  assert.equal(outlived(sent, { at: 5, endedAt: 10 }), true);
  assert.equal(outlived(null, { at: 11 }), false);
});

test("an agent inside a long call is not also counted as quiet", () => {
  const calls = new Map([["a", new Map([[1, { tool: "Bash", since: 0 }]])]]);
  assert.equal(summaryFor([agent("a")], new Map(), 200000, calls), "Call sheet · 1 active · /crew");
});

test("an agent keeps its mascot when rows are renumbered, and every reference shows it", () => {
  const mascots = new Map();
  const face = (id) => mascotFor(mascots, id);
  const links = new Set(["b\tmain"]);
  const before = rowsFor([agent("a"), agent("b", { startTime: 1, parentId: "a" })], new Map(), links, 0, new Map(), new Map(), face);
  assert.equal(before[1].head, "🐙 2. ▸ running");
  assert.match(before[1].who, /under 🦊 #1 “Count files” · messaged 🎬 main$/);
  const after = rowsFor([agent("b", { startTime: 1 })], new Map(), new Set(), 0, new Map(), new Map(), face);
  assert.equal(after[0].head, "🐙 1. ▸ running");
});

const entry = (kind, from, to, text, at = 0) => ({ kind, from, to, text, at });

test("a text cannot fake a row, and is capped", () => {
  assert.equal(talkText("x”\n· 🎬 main “y"), "x' ' 🎬 main 'y");
  assert.equal(talkText("a".repeat(2000)), "a".repeat(1500) + "…");
  assert.equal(talkText("a".repeat(1500)), "a".repeat(1500));
});

test("the timeline is in time order, short, and a thread is one agent's in full", () => {
  const books = new Map();
  addEntry(books, "s", entry("report", "a", "main", "r".repeat(300), 3));
  addEntry(books, "s", entry("brief", "main", "a", "count", 1));
  addEntry(books, "s", entry("message", "b", "main", "hi", 2));
  const { entries, mascots } = books.get("s");
  const faces = Object.fromEntries(mascots);
  const rows = [{ id: "a", number: 1 }, { id: "b", number: 2 }];
  const all = talkLines(entries, faces, rows);
  assert.deepEqual(all.map((l) => l.head), ["🎬 main → 🦊 #1, brief", "🐙 #2 → 🎬 main, message", "🦊 #1 → 🎬 main, report"]);
  assert.equal(all[2].body.length, 202);
  const own = talkLines(entries, faces, rows, "a");
  assert.equal(own.length, 2);
  assert.equal(own[1].body.length, 302);
});

test("a resume that repeats a message is one entry, in either order", () => {
  for (const [first, second] of [["message", "resumed"], ["resumed", "message"]]) {
    const books = new Map();
    addEntry(books, "s", entry(first, "main", "a", "go on"));
    addEntry(books, "s", entry(second, "main", "a", "go on"));
    assert.deepEqual(books.get("s").entries.map((x) => x.kind), ["message"]);
  }
});

test("a late entry stays with its own session, and the book keeps 200", () => {
  const books = new Map();
  addEntry(books, "old", entry("brief", "main", "a", "count"));
  addEntry(books, "new", entry("report", "a", "main", "done"));
  assert.equal(books.has("new"), false);
  for (let i = 0; i < 250; i++) addEntry(books, "new", entry("message", "b", "main", `${i}`, i));
  assert.equal(books.get("new").entries.length, 200);
  assert.equal(books.get("new").entries[0].text, "50");
});
