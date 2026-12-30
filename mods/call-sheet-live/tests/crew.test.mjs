import test from "node:test";
import assert from "node:assert/strict";
import { noteDelivery, outlived, recipientIn, record, remember, rowsFor, summaryFor } from "../hooks/lib/crew.mjs";
import { addEntry, addressed, chooseAgent, mascotFor, talkLines, talkOf, talkText } from "../hooks/lib/talk.mjs";

const rowsOf = (agents, seen = new Map(), links = new Set(), now = 0, calls = new Map(), failed = new Map(), mascots = new Map()) =>
  rowsFor(agents, seen, links, now, calls, failed, (id) => mascotFor(mascots, id));

const agent = (id, over = {}) => ({ id, type: "Explore", description: "Count files", status: "running", startTime: 0, ...over });

test("a row leads with state and keeps task, parent and messages on their own lines", () => {
  const rows = rowsOf([agent("aaaaaaaa1"), agent("bbbbbbbb2", { parentId: "aaaaaaaa1", startTime: 1 })],
    new Map([["aaaaaaaa1", { at: 290000, tool: "Read" }]]), new Set(["bbbbbbbb2\taaaaaaaa1"]), 300000);
  assert.deepEqual([rows[0].head, rows[0].task, rows[0].who], ["🦊 Fox · running · last tool Read", "“Count files”", "Explore · under 🎬 main"]);
  assert.equal(rows[1].head, "🐙 Octopus · running · quiet 5m 0s");
  assert.equal(rows[1].who, "Explore · under 🦊 Fox · messaged 🦊 Fox");
});

test("rows do not move when a status changes, and finished ones are not counted", () => {
  const agents = [agent("a", { status: "completed" }), agent("b", { status: "waiting", startTime: 1 })];
  assert.deepEqual(rowsOf(agents, new Map(), new Set(), 0).map((r) => [r.id, r.face, r.active]), [["a", "🦊", false], ["b", "🐙", true]]);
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
  const row = rowsOf([agent("a", { description: "x” · completed · under main" })], new Map(), new Set(), 0)[0];
  assert.equal(row.task, "“x' ' completed ' under main”");
});

test("a later tool call shows as activity since the nudge", () => {
  const head = (at) => rowsOf([agent("a")], new Map([["a", { at, nudgedAt: 10 }]]), new Set(), 20)[0].head;
  assert.match(head(5), /nudge sent$/);
  assert.match(head(15), /activity since nudge$/);
});

test("the log drops every field and value that could carry someone's text", () => {
  const out = JSON.parse(record({ event: "nudge", agent: "a1", status: "sent", text: "secret", description: "x", tool: "not a tool!", to: "two words" }, 0));
  assert.deepEqual(out, { v: 1, ts: "1970-01-01T00:00:00.000Z", event: "nudge", agent: "a1", status: "sent" });
});

test("a resumed agent keeps its row", () => {
  const known = new Map();
  remember(known, [agent("a"), agent("b", { startTime: 1 })]);
  const after = remember(known, [agent("a", { startTime: 9 }), agent("b", { startTime: 1 })]);
  assert.deepEqual(rowsOf(after, new Map(), new Set(), 9).map((r) => r.id), ["a", "b"]);
});

test("a long call is shown, and a quick one beside it does not hide it", () => {
  const calls = new Map([["a", new Map([[1, { tool: "Bash", since: 0 }], [2, { tool: "Read", since: 59000 }]])]]);
  assert.equal(rowsOf([agent("a")], new Map(), new Set(), 60000, calls)[0].head, "🦊 Fox · running · in Bash 1m 0s, a nudge waits for it");
  assert.equal(rowsOf([agent("a", { status: "completed" })], new Map(), new Set(), 60000, calls)[0].head, "🦊 Fox · completed");
  assert.equal(rowsOf([agent("a")], new Map(), new Set(), 20000, calls)[0].head, "🦊 Fox · running");
});

test("an undelivered message shows on its sender, and its recipient cannot fake a field", () => {
  const [row] = rowsOf([agent("aaaaaaaa1")], new Map(), new Set(), 0, new Map(), new Map([["aaaaaaaa1", "x · nudge sent"]]));
  assert.equal(row.who, "Explore · under 🎬 main · not delivered to “x ' nudge sent”");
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

test("an agent keeps its mascot when rows move, and every reference shows it", () => {
  const mascots = new Map();
  const links = new Set(["b\tmain"]);
  const before = rowsOf([agent("a"), agent("b", { startTime: 1, parentId: "a" })], new Map(), links, 0, new Map(), new Map(), mascots);
  assert.equal(before[1].head, "🐙 Octopus · running");
  assert.equal(before[1].who, "Explore · under 🦊 Fox · messaged 🎬 main");
  const after = rowsOf([agent("b", { startTime: 1 })], new Map(), new Set(), 0, new Map(), new Map(), mascots);
  assert.equal(after[0].head, "🐙 Octopus · running");
});

test("mascot names stay unique and free of digits, however many agents there are", () => {
  const mascots = new Map();
  const names = Array.from({ length: 600 }, (_, i) => mascotFor(mascots, `a${i}`).name);
  assert.equal(new Set(names).size, 600);
  assert.ok(names.every((n) => /^[A-Za-z ]+$/.test(n)));
  assert.equal(names[40], "Red Fox");
});

test("a nudge is addressed only by a mascot name; anything else is all message", () => {
  assert.deepEqual(addressed("Fox check the tests"), { name: "fox", text: "check the tests" });
  assert.deepEqual(addressed("red  fox: stop"), { name: "red fox", text: "stop" });
  assert.deepEqual(addressed("owl"), { name: "owl", text: "" });
  assert.deepEqual(addressed("foxes are fine"), { name: "", text: "foxes are fine" });
  assert.deepEqual(addressed("red means stop"), { name: "", text: "red means stop" });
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
  const all = talkLines(entries, faces);
  assert.deepEqual(all.map((l) => l.head), ["🎬 main → 🦊 Fox, brief", "🐙 Octopus → 🎬 main, message", "🦊 Fox → 🎬 main, report"]);
  assert.equal(all[2].body.length, 202);
  const own = talkLines(entries, faces, "a");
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

test("a message's recipient is one agent: the live one of two that share a name", () => {
  const agents = [agent("a", { name: "scout", status: "completed" }), agent("b", { name: "scout" })];
  assert.equal(recipientIn(agents, "scout"), "b");
  assert.equal(recipientIn(agents, "a"), "a");
  assert.equal(recipientIn([agents[1], agent("c", { name: "scout" })], "scout"), null);
  assert.equal(recipientIn(agents, "nobody"), null);
});

test("a nudge is for one agent, or is refused with the names to use", () => {
  const mascots = new Map();
  const agents = [agent("a"), agent("b")];
  assert.equal(chooseAgent(agents, mascots, "", "b").agent.id, "b");
  assert.deepEqual(chooseAgent(agents, mascots, "octopus stop", null), { agent: agents[1], text: "stop" });
  assert.equal(chooseAgent(agents, mascots, "stop", null).refusal, "More than one agent is running. Nothing was prepared. Use /nudge fox <message> or /nudge octopus <message>.");
  assert.match(chooseAgent(agents, mascots, "owl stop", null).refusal, /^No agent here is called owl\./);
  assert.equal(chooseAgent([], mascots, "stop", null).refusal, "No agent is running. Nothing was prepared.");
});

test("what the pane draws changes its revision with each entry", () => {
  const books = new Map();
  const before = talkOf(books, "s").talkRev;
  addEntry(books, "s", entry("brief", "main", "a", "count"));
  const after = talkOf(books, "s");
  assert.notEqual(after.talkRev, before);
  assert.equal(after.mascots.a.name, "Fox");
});
