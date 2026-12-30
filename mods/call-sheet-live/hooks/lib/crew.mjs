// What the pane shows and what the log keeps. No I/O.
export const MAIN = "main";
const ACTIVE = new Set(["pending", "running", "waiting", "idle"]);
export const QUIET_SECONDS = 120;
export const LONG_CALL_SECONDS = 30;

// Control, invisible and direction-changing characters can disguise text on screen.
export const clean = (v, max = 100) =>
  String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, " ").trim().slice(0, max);

export const isActive = (a) => ACTIVE.has(a.status);
const typeOf = (a) => clean(a.type, 32) || "agent";
// Quotes and middle dots are the pane's own punctuation: a text must not be able to fake a field.
export const unpunctuated = (v) => v.replace(/[“”·]/g, "'");
const quoted = (v) => `“${unpunctuated(clean(v, 60))}”`;

export const ago = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

// By start time, so rows do not move while statuses change.
const order = (agents) => [...agents].sort((a, b) => a.startTime - b.startTime || (a.id < b.id ? -1 : 1));

const KEEP = 50;

// The engine drops an agent from its list soon after it ends. Keep what was last seen of it;
// one that vanished while active ended in a way nobody saw.
export function remember(known, agents) {
  const listed = new Set(agents.map((a) => a.id));
  // A resumed agent reports a new start time; keep the first, so its row stays put.
  for (const a of agents) known.set(a.id, { ...a, startTime: known.get(a.id)?.startTime ?? a.startTime });
  for (const [id, a] of known) if (!listed.has(id) && isActive(a)) known.set(id, { ...a, status: "ended" });
  for (const [id, a] of known) {
    if (known.size <= KEEP) break;
    if (!isActive(a)) known.delete(id);
  }
  return [...known.values()];
}

// The oldest call still running, once it has run long enough to hold up a message.
export function longCall(calls, id, now) {
  const oldest = [...(calls.get(id)?.values() ?? [])].sort((a, b) => a.since - b.since)[0];
  if (!oldest || now - oldest.since < LONG_CALL_SECONDS * 1000) return "";
  return `in ${clean(oldest.tool, 32)} ${ago(now - oldest.since)}`;
}

// Whose id a message's `to` is, or null. Two agents can share a name: take the only live one.
export function recipientIn(agents, to) {
  const named = agents.filter((a) => a.id === to || a.name === to || a.teammateId === to);
  const live = named.filter(isActive);
  const found = live.length ? live : named;
  return found.length === 1 ? found[0].id : null;
}

export const recipientName = (to) => quoted(clean(to, 24));

// A failure stays until a message to that same recipient arrives.
export function noteDelivery(failed, from, to, delivered) {
  if (!delivered) failed.set(from, to);
  else if (failed.get(from) === to) failed.delete(from);
}

// "Nudge sent" is over once its agent has acted or ended since.
export const outlived = (sent, s) => Boolean(sent && s && (s.at > sent.at || s.endedAt >= sent.at));

// seen: id -> { at, tool, nudgedAt }. links: Set of "from\tto" for messages actually sent.
// calls: id -> Map of running tool calls. failed: sender -> recipient of its last undelivered message.
// mascot: id -> { face, name }, how every agent is referred to.
export function rowsFor(agents, seen, links, now, calls, failed, mascot) {
  const sorted = order(agents);
  const called = (id) => `${mascot(id).face} ${mascot(id).name}`;
  // In start order, so the first agent seen gets the first mascot.
  for (const a of sorted) mascot(a.id);
  return sorted.map((a) => {
    const s = seen.get(a.id) ?? {};
    const active = isActive(a);
    const quiet = now - (s.at ?? a.startTime);
    const talked = [...links].map((l) => l.split("\t")).filter(([from]) => from === a.id).map(([, to]) => called(to));
    const join = (parts) => parts.filter(Boolean).join(" · ");
    const inCall = active ? longCall(calls, a.id, now) : "";
    return {
      id: a.id,
      face: mascot(a.id).face,
      active,
      // State first: what matters most must survive a narrow pane.
      head: join([
        called(a.id),
        a.status,
        inCall && `${inCall}, a nudge waits for it`,
        !inCall && active && quiet >= QUIET_SECONDS * 1000 ? `quiet ${ago(quiet)}` : "",
        !inCall && s.tool ? `last tool ${clean(s.tool, 32)}` : "",
        s.nudgedAt ? (s.at > s.nudgedAt ? "activity since nudge" : "nudge sent") : "",
      ]),
      task: quoted(a.description),
      who: join([
        typeOf(a),
        `under ${called(a.parentId ?? MAIN)}`,
        talked.length ? `messaged ${talked.join(", ")}` : "",
        failed.has(a.id) ? `not delivered to ${recipientName(failed.get(a.id))}` : "",
      ]),
    };
  });
}

export const rowText = (r) => `${r.head}\n   ${r.task}\n   ${r.who}`;
export const titleOf = (a) => quoted(a.description);

export function summaryFor(agents, seen, now, calls = new Map()) {
  const active = agents.filter(isActive);
  if (active.length === 0) return "";
  const waiting = active.filter((a) => a.status === "waiting").length;
  // One inside a long call is shown as that, not as quiet.
  const quiet = active.filter((a) => !longCall(calls, a.id, now) && now - (seen.get(a.id)?.at ?? a.startTime) >= QUIET_SECONDS * 1000).length;
  return ["Call sheet", `${active.length} active`, waiting ? `${waiting} waiting` : "", quiet ? `${quiet} quiet` : "", "/crew"]
    .filter(Boolean)
    .join(" · ");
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
