// What the agents said to each other, and the mascot each is drawn with. No I/O.
// Kept in memory only: none of this text goes to the log file.
import { MAIN, clean } from "./crew.mjs";

export const PERSON_ID = "person";
const MASCOTS = ["🦊", "🐙", "🦉", "🐢", "🐝", "🐼", "🦁", "🐸", "🦄", "🐧"];
const MAX_ENTRIES = 200;
const MAX_TEXT = 1500;
const SHORT = 200;

// Given at first sight and kept: a row's number can change, its agent's mascot does not.
export function mascotFor(mascots, id) {
  if (id === MAIN) return "🎬";
  if (id === PERSON_ID) return "🧑";
  if (!mascots.has(id)) mascots.set(id, MASCOTS[mascots.size % MASCOTS.length]);
  return mascots.get(id);
}

// The pane's own punctuation is replaced, so a text cannot fake a row.
export const talkText = (v) => {
  const all = clean(v, MAX_TEXT + 1).replace(/[“”·]/g, "'");
  // A cut is marked, so it does not read as if the agent stopped there.
  return all.length > MAX_TEXT ? `${all.slice(0, MAX_TEXT)}…` : all;
};

// One book per session, so /clear starts an empty one.
export function bookFor(books, session) {
  if (!books.has(session)) books.set(session, { entries: [], mascots: new Map(), rev: 0 });
  if (books.size > 3) books.delete(books.keys().next().value);
  return books.get(session);
}

// A message that resumes an agent is raised twice, as a message and as its resume.
const echo = (resumed, sent) =>
  resumed.kind === "resumed" && (sent.kind === "message" || sent.kind === "nudge") &&
  resumed.to === sent.to && Math.abs(resumed.at - sent.at) < 60000 && resumed.text.includes(sent.text);

// An agent already in an earlier session's book stays there, however late it speaks.
export function addEntry(books, session, entry) {
  const ids = [entry.from, entry.to].filter((id) => id !== MAIN && id !== PERSON_ID);
  const book = [...books.values()].find((b) => ids.some((id) => b.mascots.has(id))) ?? bookFor(books, session);
  if (book.entries.some((x) => echo(entry, x))) return;
  for (const id of ids) mascotFor(book.mascots, id);
  book.entries = [...book.entries.filter((x) => !echo(x, entry)), entry].sort((a, b) => a.at - b.at).slice(-MAX_ENTRIES);
  book.rev++;
}

// The whole timeline, or with `thread` what one agent was told and said, in full.
export function talkLines(talk, mascots, rows, thread = null) {
  const name = (id) => {
    if (id === MAIN) return "🎬 main";
    if (id === PERSON_ID) return "🧑 you";
    const row = rows.find((r) => r.id === id);
    return [mascots[id], row ? `#${row.number}` : clean(id, 8)].filter(Boolean).join(" ");
  };
  return talk
    .filter((x) => !thread || x.from === thread || x.to === thread)
    .map((x) => {
      const kind = x.status && x.status !== "completed" ? `${x.kind} (${clean(x.status, 16)})` : x.kind;
      const text = !thread && x.text.length > SHORT ? `${x.text.slice(0, SHORT - 1)}…` : x.text;
      return { head: `${name(x.from)} → ${name(x.to)}, ${kind}`, body: text ? `“${text}”` : "(no text)" };
    });
}
