// What the pane shows and what the log keeps. No I/O.
export const MAIN = "main";
const ACTIVE = new Set(["pending", "running", "waiting", "idle"]);
const RANK = { waiting: 0, idle: 1, running: 2, pending: 3 };
const MARK = { waiting: "!", idle: "…", running: "▸", pending: "…", completed: "✓", failed: "×", killed: "×" };
export const QUIET_SECONDS = 120;

// Control, invisible and direction-changing characters can disguise text on screen.
export const clean = (v, max = 100) =>
  String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, " ").trim().slice(0, max);

export const isActive = (a) => ACTIVE.has(a.status);
export const nameOf = (a) => `${clean(a.type, 32) || "agent"}-${String(a.id).slice(0, 8)}`;

export const ago = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

// Stable order for both the pane and `/nudge <number>`.
export const order = (agents) =>
  [...agents].sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) || a.startTime - b.startTime);

// seen: id -> { at, tool, nudgedAt }. links: Set of "from\tto" for messages actually sent.
export function rowsFor(agents, seen, links, now) {
  const names = new Map(agents.map((a) => [a.id, nameOf(a)]));
  const called = (id) => names.get(id) ?? clean(id, 32);
  return order(agents).map((a, i) => {
    const s = seen.get(a.id) ?? {};
    const active = isActive(a);
    const quiet = now - (s.at ?? a.startTime);
    const talked = [...links].map((l) => l.split("\t")).filter(([from]) => from === a.id).map(([, to]) => called(to));
    const parts = [
      `${i + 1}. ${MARK[a.status] ?? "·"} ${names.get(a.id)} “${clean(a.description, 60)}”`,
      a.status === "waiting" ? "waiting" : a.status,
      `under ${a.parentId ? called(a.parentId) : MAIN}`,
      talked.length ? `messaged ${talked.join(", ")}` : "",
      s.tool ? `last tool ${clean(s.tool, 32)}` : "",
      active && quiet >= QUIET_SECONDS * 1000 ? `quiet ${ago(quiet)}` : "",
      s.nudgedAt ? (s.at > s.nudgedAt ? "activity since nudge" : "nudge sent") : "",
    ];
    return { id: a.id, active, line: parts.filter(Boolean).join(" · ") };
  });
}

export function summaryFor(agents, seen, now) {
  const active = agents.filter(isActive);
  if (active.length === 0) return "";
  const waiting = active.filter((a) => a.status === "waiting").length;
  const quiet = active.filter((a) => now - (seen.get(a.id)?.at ?? a.startTime) >= QUIET_SECONDS * 1000).length;
  return ["Call sheet", `${active.length} active`, waiting ? `${waiting} waiting` : "", quiet ? `${quiet} quiet` : "", "/crew"]
    .filter(Boolean)
    .join(" · ");
}

// By the number shown in the pane, or by the start of an id or name.
export function pick(agents, query) {
  if (/^\d{1,3}$/.test(query)) return order(agents)[Number(query) - 1] ?? null;
  const found = agents.filter((a) => a.id.startsWith(query) || nameOf(a).startsWith(query));
  return found.length === 1 ? found[0] : null;
}

// The log is an allowlist: ids, types, tool names, states and times. Never text anyone wrote.
const FIELDS = ["event", "agent", "parent", "to", "type", "tool", "status"];
export function record(fields, now) {
  const out = { v: 1, ts: new Date(now).toISOString() };
  for (const key of FIELDS) {
    const value = fields[key];
    if (typeof value === "string" && /^[A-Za-z0-9_.:@-]{1,80}$/.test(value)) out[key] = value;
  }
  return JSON.stringify(out) + "\n";
}
