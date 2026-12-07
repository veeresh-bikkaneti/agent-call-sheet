import { join } from "node:path";

export const runFile = () =>
  process.env.CALL_SHEET_RUN_FILE ||
  join(process.env.CLAUDE_PROJECT_DIR || process.cwd(), "crew-run.jsonl");
