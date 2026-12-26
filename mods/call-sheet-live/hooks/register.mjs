// Live crew deck above the prompt. Reads this session's run file; never writes it.
import { atom, read, update } from "claude-code";
import { createDeck, deckRows, poll } from "./lib/deck.mjs";

const rows = atom({ plugin: "call-sheet-live", key: "rows" }, []);

export const register = (on) => {
  const deck = createDeck();
  const cursor = { offset: 0 };
  let runs;
  let busy = false;

  on("session.start", ($, e, next) => {
    $.clock.every(1000, async () => {
      if (busy) return;
      busy = true;
      let shown = [];
      try {
        runs ??= `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA}/runs`;
        // Asked every time: /clear moves the session to a new id.
        const path = `${runs}/${await $.session.id()}.jsonl`;
        const { size } = await $.fs.stat(path);
        await poll(deck, cursor, path, size, (offset, length) => $.fs.read(path, { offset, length }));
        shown = deckRows(deck.view());
      } catch {
        // no run file yet, or unreadable: show nothing
      } finally {
        busy = false;
      }
      await update($, rows, (prev) => (JSON.stringify(prev) === JSON.stringify(shown) ? prev : shown));
    });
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
