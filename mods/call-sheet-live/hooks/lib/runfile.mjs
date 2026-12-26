import { join } from "node:path";

// The `runFile` plugin option is the one place the path is configured: the hooks read it here
// (the engine hands a hook process its options as CLAUDE_PLUGIN_OPTION_<NAME>) and the deck
// reads the same option in register.mjs. Empty means crew-run.jsonl in the project folder.
export const OPTION_ENV = "CLAUDE_PLUGIN_OPTION_RUNFILE";

export const runFile = () =>
  process.env[OPTION_ENV] ||
  join(process.env.CLAUDE_PROJECT_DIR || process.cwd(), "crew-run.jsonl");
