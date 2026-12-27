// The crew pane: who is working on what, under whom, and a nudge that only a person can send.
import { atom, read, update } from "claude-code";
import { MAIN, clean, isActive, longCall, noteDelivery, outlived, pick, recipientName, record, remember, rowText, rowsFor, summaryFor, titleOf } from "./lib/crew.mjs";

const view = atom({ plugin: "call-sheet-live", key: "view" }, { rows: [], summary: "", pending: null, notice: "", sent: null, undelivered: "" });
const PANE = "crew";
const PERSON = new Set(["composer", "bridge"]);
const DEFAULT_NUDGE = "Status check: say what you are doing and what is blocking you, then continue or finish with what you have.";

// One write at a time, and each session keeps its own file: read what is there before
// the first write, so a resume adds to the log instead of replacing it.
function note($, state, fields) {
  state.writing = state.writing.then(async () => {
    const id = await $.session.id();
    state.dir ??= `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA}/runs`;
    const path = `${state.dir}/${id}.jsonl`;
    if (state.id !== id) {
      state.id = id;
      let old = "";
      try { old = String(await $.fs.read(path)); } catch {} // none yet
      state.log = old.split("\n").filter(Boolean).map((l) => l + "\n");
    }
    state.log.push(record(fields, await $.clock.now()));
    if (state.log.length > 2000) state.log.shift();
    await $.fs.write(path, state.log.join(""));
  }).catch(() => {}); // no log is better than a failed session
  return state.writing;
}

// Who a message is for, only if it is this session's own agent: anything else is text someone wrote.
async function recipient($, to) {
  if (to === MAIN) return MAIN;
  const agents = await $.agent.list();
  const named = agents.filter((a) => a.id === to || a.name === to || a.teammateId === to);
  // Two agents can share a name: take the only live one, or draw no link.
  const live = named.filter(isActive);
  const found = live.length ? live : named;
  return found.length === 1 ? found[0].id : null;
}

async function refresh($, state) {
  const listed = await $.agent.list();
  const now = await $.clock.now();
  // /clear starts a new session: its pane starts empty.
  const session = await $.session.id();
  // On the first look there is nothing to drop, and hooks may already have recorded calls.
  if (state.session !== undefined && state.session !== session) {
    state.known.clear();
    state.seen.clear();
    state.links.clear();
    state.failed.clear();
    state.calls.clear();
  }
  state.session = session;
  const agents = remember(state.known, listed);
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
  const rows = rowsFor(agents, state.seen, state.links, now, state.calls, state.failed);
  const summary = summaryFor(agents, state.seen, now, state.calls);
  const undelivered = state.failed.has(MAIN) ? `Not delivered: main to ${recipientName(state.failed.get(MAIN))}` : "";
  await update($, view, (v) => {
    // Only the "Nudge sent" notice expires; a draft or another notice stays.
    const stale = outlived(v.sent, state.seen.get(v.sent?.id));
    if (!stale && v.summary === summary && v.undelivered === undelivered && JSON.stringify(v.rows) === JSON.stringify(rows)) return v;
    return { ...v, rows, summary, undelivered, ...(stale && { notice: "", sent: null }) };
  });
  return agents;
}

// Returns what it wrote, so a command's reply cannot be emptied by a refresh in between.
async function say($, notice, pending = null, sent = null) {
  await update($, view, (v) => ({ ...v, notice, pending, sent }));
  return { notice, pending };
}

async function prepare($, state, query, text) {
  let agents;
  try {
    agents = await refresh($, state);
  } catch {
    return say($, "The agent list could not be read. Nothing was sent.");
  }
  const agent = pick(agents, query);
  if (!agent) return say($, `No single agent matches “${clean(query, 40)}”.`);
  const pending = { id: agent.id, text: clean(text, 500) || DEFAULT_NUDGE, finished: !isActive(agent) };
  await say($, `Nudge ${titleOf(agent)}?`, pending);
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
    agent = remember(state.known, await $.agent.list()).find((a) => a.id === pending.id);
  } catch {
    return say($, "The agent list could not be read. Nothing was sent.", pending);
  }
  if (!agent) return say($, "That agent is gone. Nothing was sent.");
  if (!pending.finished && !isActive(agent)) {
    return say($, "It finished since you prepared this. Sending would resume it. Send again to confirm.", { ...pending, finished: true });
  }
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
  if (outcome !== "sent") return say($, "The nudge could not be delivered.");
  const now = await $.clock.now();
  const s = state.seen.get(pending.id) ?? { at: now };
  s.nudgedAt = now;
  state.seen.set(pending.id, s);
  // Tell the main conversation, so a changed result does not surprise it.
  try {
    await $.session.append({
      message: {
        type: "user",
        content: [{ type: "text", text: `[call-sheet-live] The person nudged subagent ${pending.id} with: ${pending.text}` }],
      },
    });
  } catch {
    return say($, "Nudge sent. The main conversation could not be told.");
  }
  const inCall = longCall(state.calls, pending.id, now);
  const when = inCall ? `It is ${inCall} and reads this only when that call ends.` : "It is read at the agent's next step.";
  return say($, `Nudge sent. ${when}`, null, { id: pending.id, at: now });
}

export const register = (on) => {
  const state = { calls: new Map(), failed: new Map(), known: new Map(), session: undefined, seen: new Map(), links: new Set(), log: [], id: undefined, dir: undefined, writing: Promise.resolve(), busy: false };

  on("session.start", async ($, e, next) => {
    await $.command.register({ name: "crew", description: "Show the subagent pane" });
    await $.command.register({ name: "nudge", description: "Nudge a subagent: /nudge <number> [message], then /nudge send" });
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
      await note($, state, { event: "tool", agent: e.agentId, tool: e.tool });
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

  // Messages between agents are the collaboration the pane shows. Their text is not kept.
  on("session.send", async ($, e, next) => {
    const result = await next(e);
    // Failures are shown, not logged: the recipient is text someone wrote.
    if (e.origin?.kind !== "plugin") noteDelivery(state.failed, e.agentId ?? MAIN, e.to, result?.isDelivered !== false);
    if (e.origin?.kind !== "plugin" && result?.isDelivered !== false) {
      try {
        const to = await recipient($, e.to);
        const from = e.agentId ?? MAIN;
        if (to) state.links.add(`${from}\t${to}`);
        await note($, state, { event: "message", agent: from, ...(to && { to }) });
      } catch {
        // the message was sent; only the pane misses it
      }
    }
    return result;
  });

  on("command.run", { command: "crew" }, async ($) => {
    await refresh($, state);
    await $.ui.open({ id: PANE, title: "Crew" });
    return { text: "Crew pane opened." };
  });

  on("command.run", { command: "nudge" }, async ($, e) => {
    if (!PERSON.has(e.origin?.kind)) return { text: "Only the person at the keyboard can send a nudge." };
    const [first = "", ...rest] = e.args.trim().split(/\s+/);
    // "/nudge send 2 ..." is a mistake, not a confirmation of an older draft.
    if ((first === "send" || first === "cancel") && rest.length) {
      return { text: `Nothing was sent: /nudge ${first} takes no other words.` };
    }
    let reply;
    if (first === "send") reply = await send($, state);
    else if (first === "cancel") await say($, "Cancelled. Nothing was sent.");
    else if (first) await prepare($, state, first, rest.join(" "));
    else return { text: (await refresh($, state), (await read($, view)).rows.map(rowText).join("\n")) || "No subagents yet." };
    const { notice, pending } = reply ?? (await read($, view));
    return { text: pending ? `${notice}\n“${pending.text}”\n${pending.finished ? "It has finished; sending resumes it.\n" : ""}/nudge send or /nudge cancel` : notice };
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e);
    const { rows, pending, notice, undelivered } = await read($, view);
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
      rows.length === 0 && h(Text, { dimColor: true }, "No subagents yet."),
      ...rows.map((r) =>
        h(Box, { key: r.id, flexDirection: "column" },
          h(Box, { gap: 1 },
            h(Text, { dimColor: !r.active, wrap: "wrap" }, r.head),
            r.active && h(Button, { key: `nudge-${r.id}`, label: `Nudge ${r.number}`, onPress: () => prepare($, state, r.id, "") })),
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
