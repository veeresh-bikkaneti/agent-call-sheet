// Pure fold of crew-run.jsonl text into what the deck shows. No I/O.
const FEED_MAX = 6;
const TAIL = 40;

export function foldDeck(text) {
  const seats = new Map();
  const feed = [];
  let steps = 0;
  let gate = "none";
  let skipped = 0;
  for (const raw of String(text ?? "").split("\n")) {
    if (!raw.trim()) continue;
    let o;
    try { o = JSON.parse(raw); } catch { skipped++; continue; }
    if (!o || typeof o !== "object" || Array.isArray(o) || typeof o.agent !== "string" || typeof o.status !== "string") {
      skipped++;
      continue;
    }
    const say = typeof o.say === "string" ? o.say : "";
    const to = typeof o.waiting_on === "string" ? o.waiting_on : "";
    if (o.phase === "STEP") steps++;
    if (o.phase === "GATE") gate = o.status;
    if (o.agent !== "main") seats.set(o.agent, { seat: o.agent, status: o.status, say });
    if (!say || o.phase === "STEP") continue;
    const m = /^result from (.+)$/.exec(say);
    if (o.agent === "main" && to) feed.push({ from: "main", to, text: say });
    else if (o.agent === "main" && m) feed.push({ from: m[1], to: "main", text: say });
    else feed.push({ from: o.agent, to: "", text: say });
  }
  return {
    seats: [...seats.values()],
    feed: feed.slice(-FEED_MAX),
    steps,
    gate,
    skipped,
  };
}

export function deckRows(d) {
  const active = d.seats.filter((s) => s.status === "running" || s.status === "working");
  const rows = [
    `Call sheet · seats ${active.length}/${d.seats.length} active · steps ${d.steps} · gate ${d.gate}`,
  ];
  for (const f of d.feed) rows.push(`${f.from}${f.to ? ` → ${f.to}` : ""}: ${f.text}`);
  return rows;
}

export const tailOffset = (size) => Math.max(0, size - TAIL * 1024);
