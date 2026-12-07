// Prints the command and URL for the live board; starts nothing.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { runFile } from "./lib/runfile.mjs";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const server = join(root, "features", "live-debugger", "board_server.py");
if (!existsSync(server)) {
  console.log("board_server.py not found under features/live-debugger/ in this project.");
  console.log("Run it from a checkout of agent-call-sheet: python3 features/live-debugger/board_server.py --run-file <path to crew-run.jsonl>");
} else {
  console.log(`Start the board:  python3 ${server} --run-file ${runFile()}`);
  console.log("Then open:        http://127.0.0.1:8765/");
}
