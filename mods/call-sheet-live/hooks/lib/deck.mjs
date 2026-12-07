// Incremental fold of crew-run.jsonl into what the deck shows. No I/O of its own.
const FEED_MAX = 6;
const CHUNK = 1024 * 1024;

const utf8Length = (s) => {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
};

export function createDeck() {
  let seats, feed, steps, skipped;
  const reset = () => {
    seats = new Map();
    feed = [];
    steps = 0;
    skipped = 0;
  };
  reset();

  const addLine = (raw) => {
    if (!raw.trim()) return;
    let o;
    try { o = JSON.parse(raw); } catch { skipped++; return; }
    if (!o || typeof o !== "object" || Array.isArray(o) || typeof o.agent !== "string" || typeof o.status !== "string") {
      skipped++;
      return;
    }
    const say = typeof o.say === "string" ? o.say : "";
    const to = typeof o.waiting_on === "string" ? o.waiting_on : "";
    if (o.phase === "STEP") steps++;
    if (o.agent !== "main") seats.set(o.agent, { seat: o.agent, status: o.status, say });
    if (!say || o.phase === "STEP") return;
    const m = /^result from (.+)$/.exec(say);
    if (o.agent === "main" && to) feed.push({ from: "main", to, text: say });
    else if (o.agent === "main" && m) feed.push({ from: m[1], to: "main", text: say });
    else feed.push({ from: o.agent, to: "", text: say });
    if (feed.length > FEED_MAX) feed.shift();
  };

  return {
    reset,
    // Folds the complete lines of `text`; returns the UTF-8 bytes consumed.
    consume(text) {
      const end = text.lastIndexOf("\n");
      if (end < 0) return 0;
      const done = text.slice(0, end + 1);
      for (const raw of done.split("\n")) addLine(raw);
      return utf8Length(done);
    },
    view: () => ({ seats: [...seats.values()], feed: [...feed], steps, skipped }),
  };
}

// The first line carries a per-run timestamp, so a changed one means the file was replaced.
const headOf = (text) => text.split("\n", 1)[0].slice(0, 200);

// Reads only what was appended since cursor.offset; a shrunken or replaced file starts over.
export async function poll(deck, cursor, size, read) {
  if (size < cursor.offset) cursor.offset = 0;
  if (cursor.offset > 0 && headOf(await read(0, Math.min(size, 1024))) !== cursor.head) cursor.offset = 0;
  if (cursor.offset === 0) {
    deck.reset();
    cursor.head = undefined;
  }
  if (size <= cursor.offset) return;
  const length = Math.min(size - cursor.offset, CHUNK);
  const text = await read(cursor.offset, length);
  const used = deck.consume(text);
  // A single line longer than one chunk can never complete: step past it.
  const skipped = used === 0 && length === CHUNK;
  if (cursor.offset === 0 && (used > 0 || skipped)) cursor.head = headOf(text);
  cursor.offset += skipped ? length : used;
}

// The file the deck watches: the runFile option, else crew-run.jsonl in the folder the session
// started in. The hooks resolve against CLAUDE_PROJECT_DIR, which stays put when a Bash `cd`
// moves the session's working directory, so the deck must not follow the working directory.
export function deckRunFile(options, launchCwd) {
  if (options && typeof options.runFile === "string" && options.runFile) return options.runFile;
  const base = typeof launchCwd === "string" ? launchCwd.replace(/[\\/]+$/, "") : "";
  return base ? `${base}/crew-run.jsonl` : "crew-run.jsonl";
}

export function foldDeck(text) {
  const deck = createDeck();
  const s = String(text ?? "");
  deck.consume(s.endsWith("\n") ? s : s + "\n");
  return deck.view();
}

export function deckRows(d) {
  const active = d.seats.filter((s) => s.status === "running" || s.status === "working").length;
  const rows = [`Call sheet · seats ${active}/${d.seats.length} active · steps ${d.steps}`];
  for (const f of d.feed) rows.push(`${f.from}${f.to ? ` → ${f.to}` : ""}: ${f.text}`);
  return rows;
}
