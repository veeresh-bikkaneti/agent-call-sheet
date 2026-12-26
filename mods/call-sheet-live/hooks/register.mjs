// The crew pane: who is working on what, under whom, and a nudge that only a person can send.
import { atom, read, update } from "claude-code";
import { MAIN, clean, isActive, nameOf, pick, record, rowsFor, summaryFor } from "./lib/crew.mjs";

const view = atom({ plugin: "call-sheet-live", key: "view" }, { rows: [], summary: "", pending: null, notice: "" });
const PANE = "crew";
const PERSON = new Set(["composer", "bridge"]);
const DEFAULT_NUDGE = "Status check: say what you are doing and what is blocking you, then continue or finish with what you have.";

async function note($, state, fields) {
  state.log.push(record(fields, await $.clock.now()));
  if (state.log.length > 2000) state.log.shift();
  try {
    state.dir ??= `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA}/runs`;
    await $.fs.write(`${state.dir}/${await $.session.id()}.jsonl`, state.log.join(""));
  } catch {
    // no log is better than a failed session
  }
}

async function refresh($, state) {
  const agents = await $.agent.list();
  const now = await $.clock.now();
  for (const a of agents) {
    const s = state.seen.get(a.id) ?? { at: now };
    if (a.tokenCount !== s.tokens && s.tokens !== undefined) s.at = now;
    s.tokens = a.tokenCount;
    state.seen.set(a.id, s);
    if (s.status !== a.status) {
      s.status = a.status;
      await note($, state, { event: "agent", agent: a.id, parent: a.parentId ?? MAIN, type: a.type, status: a.status });
    }
  }
  const rows = rowsFor(agents, state.seen, state.links, now);
  const summary = summaryFor(agents, state.seen, now);
  await update($, view, (v) =>
    v.summary === summary && JSON.stringify(v.rows) === JSON.stringify(rows) ? v : { ...v, rows, summary });
  return agents;
}

const say = ($, notice, pending = null) => update($, view, (v) => ({ ...v, notice, pending }));

async function prepare($, state, query, text) {
  const agent = pick(await refresh($, state), query);
  if (!agent) return say($, `No single agent matches “${clean(query, 40)}”.`);
  const pending = { id: agent.id, text: clean(text, 500) || DEFAULT_NUDGE, finished: !isActive(agent) };
  await say($, `Nudge ${nameOf(agent)}?`, pending);
}

async function send($, state) {
  const { pending } = await read($, view);
  if (!pending) return say($, "Nothing to send.");
  await say($, "Sending…");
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
  const s = state.seen.get(pending.id) ?? { at: await $.clock.now() };
  s.nudgedAt = await $.clock.now();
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
  await say($, "Nudge sent. It is read at the agent's next step.");
}

export const register = (on) => {
  const state = { seen: new Map(), links: new Set(), log: [], dir: undefined, busy: false };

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
    }
    return next(e);
  });

  // Messages between agents are the collaboration the pane shows. Their text is not kept.
  on("session.send", async ($, e, next) => {
    const result = await next(e);
    if (e.origin?.kind !== "plugin") {
      state.links.add(`${e.agentId ?? MAIN}\t${e.to}`);
      await note($, state, { event: "message", agent: e.agentId ?? MAIN, to: String(e.to) });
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
    if (first === "send") await send($, state);
    else if (first === "cancel") await say($, "Cancelled. Nothing was sent.");
    else if (first) await prepare($, state, first, rest.join(" "));
    else return { text: (await refresh($, state), (await read($, view)).rows.map((r) => r.line).join("\n")) || "No subagents yet." };
    const { notice, pending } = await read($, view);
    return { text: pending ? `${notice}\n“${pending.text}”\n${pending.finished ? "It has finished; sending resumes it.\n" : ""}/nudge send or /nudge cancel` : notice };
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e);
    const { rows, pending, notice } = await read($, view);
    return h(
      Box,
      { flexDirection: "column" },
      rows.length === 0 && h(Text, { dimColor: true }, "No subagents yet."),
      ...rows.map((r) =>
        h(Box, { key: r.id, gap: 1 },
          h(Text, { dimColor: !r.active, wrap: "truncate-end" }, r.line),
          r.active && h(Button, { key: `nudge-${r.id}`, label: `Nudge ${r.id.slice(0, 8)}`, onPress: () => prepare($, state, r.id, "") }),
        )),
      notice && h(Text, {}, notice),
      pending && h(Text, { dimColor: true }, `“${pending.text}”${pending.finished ? " (finished; sending resumes it)" : ""}`),
      pending && h(Box, { gap: 1 },
        h(Button, { key: "send", label: "Send nudge", onPress: () => send($, state) }),
        h(Button, { key: "cancel", label: "Cancel", onPress: () => say($, "Cancelled. Nothing was sent.") })),
    );
  });

  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    const { summary } = await read($, view);
    if (e.props.hasSurvey || !summary) return next(e);
    const { Text } = $.ui.resolve(e);
    return h(Text, { wrap: "truncate-end" }, summary);
  });
};
