// What the agents said to each other, and the mascot each is drawn with. No I/O.
// Kept in memory only: none of this text goes to the log file.
import { MAIN, clean, isActive, unpunctuated } from "./crew.mjs";

export const PERSON_ID = "person";
// Each is the word a person types after /nudge, so no two may be alike.
const MASCOTS = (
  "🦊 Fox,🐙 Octopus,🦉 Owl,🐢 Turtle,🐝 Bee,🐼 Panda,🦁 Lion,🐸 Frog,🦄 Unicorn,🐧 Penguin," +
  "🐨 Koala,🐯 Tiger,🐰 Rabbit,🐵 Monkey,🐶 Dog,🐱 Cat,🐭 Mouse,🐹 Hamster,🐻 Bear,🐷 Pig," +
  "🐮 Cow,🐔 Chicken,🐬 Dolphin,🐳 Whale,🦈 Shark,🐊 Crocodile,🦒 Giraffe,🦓 Zebra,🐘 Elephant,🦘 Kangaroo," +
  "🦔 Hedgehog,🦇 Bat,🦅 Eagle,🦆 Duck,🦜 Parrot,🦩 Flamingo,🐍 Snake,🦀 Crab,🦋 Butterfly,🐌 Snail"
).split(",").map((m) => m.split(" "));
// Once every animal is taken, they come round again as "Red Fox", "Blue Fox", never with a digit.
const COLOURS = ["Red", "Blue", "Gold", "Grey", "Jade", "Pink"];
const MAX_ENTRIES = 200;
const MAX_TEXT = 1500;
const SHORT = 200;
const NAMED = new RegExp(`^((?:(?:${COLOURS.join("|")})\\s+)*(?:${MASCOTS.map(([, name]) => name).join("|")}))(?:[,:]|(?=\\s)|$)`, "i");

// The mascot for the nth agent of a session, counting from none.
function nth(n) {
  const [face, animal] = MASCOTS[n % MASCOTS.length];
  const words = [animal];
  for (let round = Math.floor(n / MASCOTS.length); round > 0; round = Math.floor(round / COLOURS.length)) {
    words.unshift(COLOURS[--round % COLOURS.length]);
  }
  return { face, name: words.join(" ") };
}

// Given at first sight and kept for the session.
export function mascotFor(mascots, id) {
  if (id === MAIN) return { face: "🎬", name: "main" };
  if (id === PERSON_ID) return { face: "🧑", name: "you" };
  if (!mascots.has(id)) mascots.set(id, nth(mascots.size));
  return mascots.get(id);
}

export const label = (m) => `${m.face} ${m.name}`;

// "fox check the tests" names an agent; anything else is all message.
export function addressed(args) {
  const text = args.trim();
  const found = NAMED.exec(text);
  if (!found) return { name: "", text };
  return { name: found[1].replace(/\s+/g, " ").toLowerCase(), text: text.slice(found[0].length).trim() };
}

export const talkText = (v) => {
  const all = unpunctuated(clean(v, MAX_TEXT + 1));
  // A cut is marked, so it does not read as if the agent stopped there.
  return all.length > MAX_TEXT ? `${all.slice(0, MAX_TEXT)}…` : all;
};

// Which agent a nudge is for: the one with `id`, or else what was typed in `args` says.
// Gives { agent, text }, or { refusal } when that is not exactly one agent.
export function chooseAgent(agents, mascots, args, id) {
  const typed = id ? { name: "", text: "" } : addressed(args);
  const active = agents.filter(isActive);
  const called = (a) => mascotFor(mascots, a.id).name.toLowerCase();
  const only = active.length === 1 ? active[0] : null;
  const agent = id ? agents.find((a) => a.id === id) : typed.name ? agents.find((a) => called(a) === typed.name) : only;
  if (agent) return { agent, text: typed.text };
  const names = (active.length ? active : agents).map((a) => `/nudge ${called(a)} <message>`).join(" or ");
  const why = typed.name ? `No agent here is called ${typed.name}.` : active.length ? "More than one agent is running." : "No agent is running.";
  return { refusal: `${why} Nothing was prepared.${names ? ` Use ${names}.` : ""}` };
}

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

// What the pane draws of one session's conversation.
export function talkOf(books, session) {
  const book = bookFor(books, session);
  return { talk: book.entries, mascots: Object.fromEntries(book.mascots), talkRev: `${session}:${book.rev}:${book.mascots.size}` };
}

// The whole timeline, or with `thread` what one agent was told and said, in full.
export function talkLines(talk, mascots, thread = null) {
  const name = (id) => {
    if (id === MAIN || id === PERSON_ID) return label(mascotFor(new Map(), id));
    return mascots[id] ? label(mascots[id]) : "agent";
  };
  return talk
    .filter((x) => !thread || x.from === thread || x.to === thread)
    .map((x) => {
      const kind = x.status && x.status !== "completed" ? `${x.kind} (${clean(x.status, 16)})` : x.kind;
      const text = !thread && x.text.length > SHORT ? `${x.text.slice(0, SHORT - 1)}…` : x.text;
      return { head: `${name(x.from)} → ${name(x.to)}, ${kind}`, body: text ? `“${text}”` : "(no text)" };
    });
}
