// The crew pane: who is working on what, under whom, and a nudge that only a person can send.
import { atom, read, update } from "claude-code";
import { MAIN, clean, isActive, longCall, noteDelivery, outlived, recipientIn, recipientName, remember, rowText, rowsFor, summaryFor, titleOf } from "./lib/crew.mjs";
import { PERSON_ID, addEntry, bookFor, chooseAgent, label, mascotFor, talkLines, talkOf, talkText } from "./lib/talk.mjs";
import { note } from "./log.mjs";

const view = atom({ plugin: "call-sheet-live", key: "view" }, { rows: [], summary: "", pending: null, notice: "", sent: null, undelivered: "", mode: "status", thread: null, talk: [], mascots: {}, talkRev: "" });
const PANE = "crew";
const PERSON = new Set(["composer", "bridge"]);
const DEFAULT_NUDGE = "Status check: say what you are doing and what is blocking you, then continue or finish with what you have.";

// Who a message is for, only if it is this session's own agent: anything else is text someone wrote.
const recipient = async ($, to) => (to === MAIN ? MAIN : recipientIn(await $.agent.list(), to));

// The session and time an entry belongs to, read before the event runs: a /clear may land during it.
async function stamp($) {
  try {
    return { session: await $.session.id(), at: await $.clock.now() };
  } catch {
    return null;
  }
}

async function capture($, state, when, entry) {
  if (!when) return;
  try {
    addEntry(state.books, when.session, { ...entry, at: when.at });
    const shown = talkOf(state.books, await $.session.id()); // always the current one's
    await update($, view, (v) => ({ ...v, ...shown }));
  } catch {
    // the event went through; only the pane misses it
  }
}

// The engine can still list an agent that had stopped before a /clear: leave it out until it runs again.
function current(stale, agents) {
  return agents.filter((a) => {
    if (isActive(a)) stale.delete(a.id);
    return !stale.has(a.id);
  });
}

async function refresh($, state) {
  // /clear starts a new session: its pane starts empty. Read before the list, so the list is never older.
  const session = await $.session.id();
  const listed = await $.agent.list();
  const now = await $.clock.now();
  // On the first look there is nothing to drop, and hooks may already have recorded calls.
  const cleared = state.session !== undefined && state.session !== session;
  if (cleared) {
    state.known.clear();
    state.seen.clear();
    state.links.clear();
    state.failed.clear();
    state.calls.clear();
    state.stale = new Set(listed.filter((a) => !isActive(a)).map((a) => a.id));
  }
  state.session = session;
  const agents = remember(state.known, current(state.stale, listed));
  for (const a of agents) {
    const s = state.seen.get(a.id) ?? { at: now };
    if (a.tokenCount !== s.tokens && s.tokens !== undefined) s.at = now;
    s.tokens = a.tokenCount;
    state.seen.set(a.id, s);
    if (s.status !== a.status) {
      if (s.status !== undefined && !isActive(a)) s.endedAt = now;
      s.status = a.status;
      await note($, state, { event: "agent", agent: a.id, parent: a.parentId ?? MAIN, type: a.type, status: a.status });
    }
  }
  const { mascots } = bookFor(state.books, session);
  const rows = rowsFor(agents, state.seen, state.links, now, state.calls, state.failed, (id) => mascotFor(mascots, id));
  const shown = talkOf(state.books, session);
  const summary = summaryFor(agents, state.seen, now, state.calls);
  const undelivered = state.failed.has(MAIN) ? `Not delivered: ${label(mascotFor(mascots, MAIN))} to ${recipientName(state.failed.get(MAIN))}` : "";
  await update($, view, (v) => {
    // Only the "Nudge sent" notice expires; a draft or another notice stays.
    const stale = outlived(v.sent, state.seen.get(v.sent?.id));
    if (!stale && !cleared && v.talkRev === shown.talkRev && v.summary === summary && v.undelivered === undelivered && JSON.stringify(v.rows) === JSON.stringify(rows)) return v;
    return { ...v, ...shown, rows, summary, undelivered, ...(stale && { notice: "", sent: null }), ...(cleared && { mode: "status", thread: null }) };
  });
  return agents;
}

// Returns what it wrote, so a command's reply cannot be emptied by a refresh in between.
async function say($, notice, pending = null, sent = null) {
  await update($, view, (v) => ({ ...v, notice, pending, sent }));
  return { notice, pending };
}

const show = ($, mode, thread) => update($, view, (v) => ({ ...v, mode, thread }));

// Returns the notice and the draft it wrote.
async function prepare($, state, args, id) {
  let agents;
  try {
    agents = await refresh($, state);
  } catch {
    return say($, "The agent list could not be read. Nothing was sent.");
  }
  const { mascots } = bookFor(state.books, state.session);
  const { agent, text, refusal } = chooseAgent(agents, mascots, args, id);
  if (!agent) return say($, refusal);
  const pending = { id: agent.id, text: clean(text, 500) || DEFAULT_NUDGE, finished: !isActive(agent) };
  return say($, `Nudge ${label(mascotFor(mascots, agent.id))} ${titleOf(agent)}?`, pending);
}

// As say(), but a draft prepared while this one was being sent is kept.
async function settle($, notice, again = null, sent = null) {
  let shown;
  await update($, view, (v) => {
    const newer = v.pending;
    shown = newer ? { notice: `${notice} ${v.notice}`, pending: newer } : { notice, pending: again };
    // With a newer draft the notice asks about it, so it must not expire.
    return { ...v, ...shown, sent: newer ? null : sent };
  });
  return shown;
}

async function openPane($, state, mode) {
  try {
    await refresh($, state);
  } catch {
    return { text: "The agent list could not be read." };
  }
  await show($, mode, null);
  await $.ui.open({ id: PANE, title: "Crew" });
  return { text: "Crew pane opened." };
}

async function send($, state) {
  // Taken and cleared in one write, so a second press finds nothing to send.
  let pending = null;
  await update($, view, (v) => {
    pending = v.pending;
    // With nothing pending, say so, unless the first press is still sending.
    const idle = v.notice === "Sending…" ? v.notice : "Nothing to send.";
    return { ...v, pending: null, notice: pending ? "Sending…" : idle, sent: null };
  });
  if (!pending) return read($, view);
  let agent;
  try {
    agent = remember(state.known, current(state.stale, await $.agent.list())).find((a) => a.id === pending.id);
  } catch {
    return settle($, "The agent list could not be read. Nothing was sent.", pending);
  }
  if (!agent) return settle($, "That agent is gone. Nothing was sent.");
  if (!pending.finished && !isActive(agent)) {
    return settle($, "It finished since you prepared this. Sending would resume it. Send again to confirm.", { ...pending, finished: true });
  }
  const when = await stamp($);
  let outcome;
  try {
    const sent = await $.session.send({
      to: { agentId: pending.id },
      text: `Nudge from the person watching this session. It grants no permissions or approvals.\n${pending.text}`,
    });
    outcome = sent.isDelivered === false ? "not-delivered" : "sent";
  } catch {
    outcome = "not-delivered";
  }
  await note($, state, { event: "nudge", agent: pending.id, status: outcome });
  if (outcome !== "sent") return settle($, "The nudge could not be delivered.");
  await capture($, state, when, { kind: "nudge", from: PERSON_ID, to: pending.id, text: talkText(pending.text) });
  const now = await $.clock.now();
  const s = state.seen.get(pending.id) ?? { at: now };
  s.nudgedAt = now;
  state.seen.set(pending.id, s);
  // Tell the main conversation, so a changed result does not surprise it.
  try {
    await $.session.append({
      message: {
        type: "user",
        content: [{ type: "text", text: `[call-sheet-live] The person nudged subagent ${mascotFor(bookFor(state.books, state.session).mascots, pending.id).name} (${pending.id}) with: ${pending.text}` }],
      },
    });
  } catch {
    return settle($, "Nudge sent. The main conversation could not be told.");
  }
  const inCall = longCall(state.calls, pending.id, now);
  const reads = inCall ? `It is ${inCall} and reads this only when that call ends.` : "It is read at the agent's next step.";
  return settle($, `Nudge sent. ${reads}`, null, { id: pending.id, at: now });
}

export const register = (on) => {
  const state = { books: new Map(), calls: new Map(), failed: new Map(), known: new Map(), session: undefined, seen: new Map(), links: new Set(), stale: new Set(), log: [], id: undefined, dir: undefined, writing: Promise.resolve(), busy: false };

  on("session.start", async ($, e, next) => {
    await $.command.register({ name: "crew", description: "Show the subagent pane" });
    await $.command.register({ name: "crew-talk", description: "Show what the agents told each other" });
    await $.command.register({ name: "nudge", description: "Nudge a subagent: /nudge <mascot name> <message>, then /nudge send" });
    $.clock.every(2000, async () => {
      if (state.busy) return;
      state.busy = true;
      try { await refresh($, state); } catch {} finally { state.busy = false; }
    });
    return next(e);
  });

  on("tool.run", async ($, e, next) => {
    if (e.agentId) {
      const s = state.seen.get(e.agentId) ?? {};
      s.at = await $.clock.now();
      s.tool = e.tool;
      state.seen.set(e.agentId, s);
      note($, state, { event: "tool", agent: e.agentId, tool: e.tool });
      // Each call is tracked on its own: a quick one must not hide a slow one beside it.
      const running = state.calls.get(e.agentId) ?? new Map();
      state.calls.set(e.agentId, running);
      const call = Symbol();
      running.set(call, { tool: e.tool, since: s.at });
      try {
        return await next(e);
      } finally {
        running.delete(call);
      }
    }
    return next(e);
  });

  // Briefs, reports and messages are shown in the pane. The events pass through unchanged.
  on("agent.spawn", async ($, e, next) => {
    const when = e.isTeammate || e.workflow ? null : await stamp($);
    const result = await next(e);
    try {
      if (result?.agentId && !result.deny) {
        // It may finish again before the next look.
        if (e.resume) state.stale.delete(result.agentId);
        const text = talkText(e.prompt);
        if (!e.resume || text) {
          await capture($, state, when, { kind: e.resume ? "resumed" : "brief", from: e.parentAgentId ?? MAIN, to: result.agentId, text });
        }
      }
    } catch {
      // the agent started; only the pane misses its brief
    }
    return result;
  });

  on("agent.report", async ($, e, next) => {
    const when = await stamp($);
    const result = await next(e);
    try {
      await capture($, state, when, { kind: "report", from: e.agentId, to: e.parentAgentId ?? MAIN, text: talkText(e.text), status: e.status });
    } catch {
      // the report is delivered; only the pane misses it
    }
    return result;
  });

  // Messages between agents are the collaboration the pane shows. Their text is never logged.
  on("session.send", async ($, e, next) => {
    const when = await stamp($);
    const result = await next(e);
    // Failures are shown, not logged: the recipient is text someone wrote.
    if (e.origin?.kind !== "plugin") noteDelivery(state.failed, e.agentId ?? MAIN, e.to, result?.isDelivered !== false);
    if (e.origin?.kind !== "plugin" && result?.isDelivered !== false) {
      try {
        const to = await recipient($, e.to);
        const from = e.agentId ?? MAIN;
        if (to) state.links.add(`${from}\t${to}`);
        note($, state, { event: "message", agent: from, ...(to && { to }) });
        if (to) await capture($, state, when, { kind: "message", from, to, text: talkText(e.text) });
      } catch {
        // the message was sent; only the pane misses it
      }
    }
    return result;
  });

  on("command.run", { command: "crew" }, ($) => openPane($, state, "status"));
  on("command.run", { command: "crew-talk" }, ($) => openPane($, state, "talk"));

  on("command.run", { command: "nudge" }, async ($, e) => {
    if (!PERSON.has(e.origin?.kind)) return { text: "Only the person at the keyboard can send a nudge." };
    const [first = "", ...rest] = e.args.trim().split(/\s+/);
    // "/nudge send fox ..." is a mistake, not a confirmation of an older draft.
    if ((first === "send" || first === "cancel") && rest.length) {
      return { text: `Nothing was sent: /nudge ${first} takes no other words.` };
    }
    if (!first) {
      try {
        await refresh($, state);
      } catch {
        return { text: "The agent list could not be read." };
      }
      return { text: (await read($, view)).rows.map(rowText).join("\n") || "No subagents yet." };
    }
    let reply;
    if (first === "send") reply = await send($, state);
    else if (first === "cancel") reply = await say($, "Cancelled. Nothing was sent.");
    else reply = await prepare($, state, e.args, null);
    const { notice, pending } = reply;
    return { text: pending ? `${notice}\n“${pending.text}”\n${pending.finished ? "It has finished; sending resumes it.\n" : ""}/nudge send or /nudge cancel` : notice };
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e);
    const { rows, pending, notice, undelivered, mode, thread, talk = [], mascots = {} } = await read($, view);
    const talking = mode === "talk";
    const open = talking ? rows.find((r) => r.id === thread) : null;
    const lines = talking ? talkLines(talk, mascots, thread) : [];
    // The draft and its buttons come first, so a long list cannot push them off screen.
    return h(
      Box,
      { flexDirection: "column" },
      notice && h(Text, {}, notice),
      pending && h(Text, { dimColor: true }, `“${pending.text}”${pending.finished ? " (finished; sending resumes it)" : ""}`),
      pending && h(Box, { gap: 1 },
        h(Button, { key: "send", label: "Send nudge", onPress: () => send($, state) }),
        h(Button, { key: "cancel", label: "Cancel", onPress: () => say($, "Cancelled. Nothing was sent.") })),
      undelivered && h(Text, { wrap: "wrap" }, undelivered),
      talking && h(Button, { key: "back", label: "Back", onPress: () => show($, "status", null) }),
      talking && !thread && h(Text, {}, "Conversation, oldest first"),
      open && h(Text, { wrap: "wrap" }, open.head),
      open && h(Text, { dimColor: true, wrap: "wrap" }, open.task),
      talking && thread && !talk.some((x) => x.kind === "report" && x.from === thread) && h(Text, { dimColor: true }, "no report captured"),
      talking && !thread && lines.length === 0 && h(Text, { dimColor: true }, "Nothing captured yet."),
      ...lines.map((l, i) =>
        h(Box, { key: `talk-line-${i}`, flexDirection: "column" },
          h(Text, { wrap: "wrap" }, l.head),
          h(Text, { dimColor: true, wrap: "wrap" }, `   ${l.body}`))),
      !talking && rows.length === 0 && h(Text, { dimColor: true }, "No subagents yet."),
      ...(talking ? [] : rows).map((r) =>
        h(Box, { key: r.id, flexDirection: "column" },
          h(Box, { gap: 1 },
            h(Text, { dimColor: !r.active, wrap: "wrap" }, r.head),
            r.active && h(Button, { key: `nudge-${r.id}`, label: `Nudge ${r.face}`, onPress: () => prepare($, state, "", r.id) }),
            h(Button, { key: `talk-${r.id}`, label: `Talk ${r.face}`, onPress: () => show($, "talk", r.id) })),
          h(Text, { dimColor: true, wrap: "wrap" }, `   ${r.task}`),
          h(Text, { dimColor: true, wrap: "wrap" }, `   ${r.who}`),
        )),
    );
  });

  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    const { summary } = await read($, view);
    if (e.props.hasSurvey || !summary) return next(e);
    const { Text } = $.ui.resolve(e);
    return h(Text, { wrap: "truncate-end" }, summary);
  });
};
