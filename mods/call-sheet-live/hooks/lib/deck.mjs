// Incremental fold of a session's run file into what the deck shows. No I/O of its own.
const CHUNK = 1024 * 1024;
const MAX_ROWS = 6;
const LINGER_MS = 30000; // how long finished seats stay listed once nobody is working

const utf8Length = (s) => {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
};

export function createDeck() {
  let seats, titles, asked;
  const reset = () => {
    seats = new Map();
    titles = new Map();
    asked = new Map();
  };
  reset();

  const addLine = (raw) => {
    let o;
    try { o = JSON.parse(raw); } catch { return; }
    if (!o || typeof o.agent !== "string" || typeof o.status !== "string") return;
    if (o.status === "waiting" && o.tool) asked.set(o.agent, o.tool);
    else asked.delete(o.agent);
    if (typeof o.seat === "string" && o.seat_title) titles.set(o.seat, String(o.seat_title));
    if (o.agent === "main") return;
    if (o.title) titles.set(o.agent, String(o.title));
    const at = Date.parse(o.ts) || 0;
    const s = seats.get(o.agent) ?? { seat: o.agent, start: at, steps: 0, failed: 0, tokens: 0 };
    s.status = o.status;
    s.at = at;
    if (typeof o.say === "string") s.say = o.say;
    if (o.phase === "STEP" || o.phase === "FAILED") s.steps++;
    if (o.phase === "FAILED") s.failed++;
    if (typeof o.cost === "number") s.tokens = o.cost;
    seats.set(o.agent, s);
  };

  return {
    reset,
    // Folds the complete lines of `text`; returns the UTF-8 bytes consumed.
    consume(text) {
      const end = text.lastIndexOf("\n");
      if (end < 0) return 0;
      const done = text.slice(0, end + 1);
      for (const raw of done.split("\n")) if (raw.trim()) addLine(raw);
      return utf8Length(done);
    },
    // The agent (by the engine's id; none for the main loop) waiting on the person for `tool`.
    waiting(agentId, tool) {
      const tail = agentId && `-${agentId.slice(0, 8)}`;
      return [...asked].find(([agent, t]) => t === tool && (tail ? agent.endsWith(tail) : agent === "main"))?.[0];
    },
    view: () => [...seats.values()].map((s) => ({ ...s, title: titles.get(s.seat) ?? "" })),
  };
}

// Reads what was appended since cursor.offset, all of it in one call. A new path or a shrunken
// file starts over.
export async function poll(deck, cursor, path, size, read) {
  if (cursor.path !== path || size < cursor.offset) {
    deck.reset();
    cursor.path = path;
    cursor.offset = 0;
  }
  while (cursor.offset < size) {
    const length = Math.min(size - cursor.offset, CHUNK);
    const used = deck.consume(await read(cursor.offset, length));
    // A single line longer than one chunk can never complete: step past it.
    if (used === 0 && length < CHUNK) return;
    cursor.offset += used || length;
  }
}

const time = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};
const count = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const RANK = { waiting: 0, running: 1, blocked: 2, done: 3 };
const MARK = { waiting: "!", running: "▸", blocked: "×", done: "✓" };

function seatRow(s, now) {
  const active = s.status === "running" || s.status === "waiting";
  return [
    `${MARK[s.status] ?? "·"} ${s.seat}${s.title ? ` “${s.title}”` : ""}`,
    s.status === "done" && s.say === "finished" ? "done" : s.say,
    s.steps ? plural(s.steps, "step") : "",
    s.failed ? `${s.failed} failed` : "",
    s.tokens ? `${count(s.tokens)} tokens` : "",
    s.start ? time((active ? now : s.at) - s.start) : "",
  ].filter(Boolean).join(" · ");
}

export function deckRows(seats, now = Date.now()) {
  if (seats.length === 0) return [];
  const n = (status) => seats.filter((s) => s.status === status).length;
  const head = ["Call sheet"];
  if (n("waiting")) head.push(`${n("waiting")} waiting for you`);
  if (n("running")) head.push(`${n("running")} working`);
  if (n("done")) head.push(`${n("done")} done`);
  if (n("blocked")) head.push(`${n("blocked")} ended early`);
  const rows = [head.join(" · ")];
  const active = n("running") + n("waiting") > 0;
  if (!active && now - Math.max(...seats.map((s) => s.at)) > LINGER_MS) return rows;
  const listed = [...seats].sort((a, b) => (RANK[a.status] ?? 4) - (RANK[b.status] ?? 4) || b.at - a.at);
  for (const s of listed.slice(0, MAX_ROWS)) rows.push(seatRow(s, now));
  if (listed.length > MAX_ROWS) rows.push(`+${listed.length - MAX_ROWS} more`);
  return rows;
}
