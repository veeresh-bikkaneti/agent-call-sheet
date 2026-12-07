// Live coordination deck above the prompt. Reads crew-run.jsonl; never writes it.
import { atom, read, update } from "claude-code";
import { deckRows, foldDeck, tailOffset } from "./lib/deck.mjs";

const RUN_FILE = "crew-run.jsonl";
const rows = atom({ plugin: "call-sheet-live", key: "rows" }, []);

export const register = (on) => {
  on("session.start", ($, e, next) => {
    $.clock.every(1000, async () => {
      let shown = [];
      try {
        const { size } = await $.fs.stat(RUN_FILE);
        const text = await $.fs.read(RUN_FILE, { offset: tailOffset(size) });
        const deck = foldDeck(text);
        if (deck.seats.length || deck.steps) shown = deckRows(deck);
      } catch {
        // no run file yet, or unreadable: show nothing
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
      ...lines.map((l, i) => h(Text, { key: String(i), dimColor: i > 0 }, l)),
    );
  });
};
