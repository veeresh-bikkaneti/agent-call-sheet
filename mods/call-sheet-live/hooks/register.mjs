// Live crew deck above the prompt. Reads this session's run file; never writes it.
import { atom, read, update } from "claude-code";
import { createDeck, deckRows, poll } from "./lib/deck.mjs";

const rows = atom({ plugin: "call-sheet-live", key: "rows" }, []);

// Folds what was appended to this session's file. False when there is nothing to read.
async function readRun($, state) {
  try {
    state.runs ??= `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA}/runs`;
    // Asked every time: /clear moves the session to a new id.
    const path = `${state.runs}/${await $.session.id()}.jsonl`;
    const { size } = await $.fs.stat(path);
    await poll(state.deck, state.cursor, path, size, (offset, length) => $.fs.read(path, { offset, length }));
    return true;
  } catch {
    return false; // no run file yet, or unreadable
  }
}

// One read at a time: two at once would fold the same lines twice.
function catchUp($, state) {
  state.reading = state.reading.then(() => readRun($, state));
  return state.reading;
}

export const register = (on) => {
  const state = { deck: createDeck(), cursor: { offset: 0 }, reading: Promise.resolve() };
  const { deck } = state;

  on("session.start", ($, e, next) => {
    $.clock.every(1000, async () => {
      const shown = (await catchUp($, state)) ? deckRows(deck.view()) : [];
      await update($, rows, (prev) => (JSON.stringify(prev) === JSON.stringify(shown) ? prev : shown));
    });
    return next(e);
  });

  // An allowed call is about to run. If its agent was waiting for this tool, the wait is over.
  on("tool.run", async ($, e, next) => {
    try {
      const agent = (await catchUp($, state)) && deck.waiting(e.agentId, e.tool);
      if (agent) {
        const seat = e.agentId ? { agent_id: e.agentId, agent_type: agent.slice(0, agent.lastIndexOf("-")) } : {};
        await $.process.run(["node", `${$.plugin.root}/hooks/record.mjs`, "ToolRun"], {
          env: await $.process.hookEnv(),
          stdin: JSON.stringify({ session_id: await $.session.id(), tool_name: e.tool, ...seat }),
          timeoutMs: 5000,
        });
      }
    } catch {
      // the deck stays one step behind; the call still runs
    }
    return next(e);
  });

  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    const lines = await read($, rows);
    if (e.props.hasSurvey || lines.length === 0) return next(e);
    const { Box, Text } = $.ui.resolve(e);
    return h(
      Box,
      { flexDirection: "column" },
      ...lines.map((l, i) => h(Text, { key: String(i), dimColor: i > 0 && !l.startsWith("!"), wrap: "truncate-end" }, l)),
    );
  });
};
