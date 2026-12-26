// Starts the live board for one session and prints its link.
// Usage: node board.mjs <plugin data folder> <session id>
import { spawn } from "node:child_process";
import { closeSync, constants, mkdirSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runFile } from "./lib/runfile.mjs";

const IDLE_EXIT_S = 600;
const START_MS = 10000;
const [data, session] = process.argv.slice(2);
const file = runFile(data, session);
const server = join(dirname(fileURLToPath(import.meta.url)), "..", "board", "board_server.py");

// Resolves with the server's link, or undefined when this interpreter could not start it.
const start = (python) => new Promise((done) => {
  const child = spawn(python, [server, "--run-file", file, "--port", "0", "--idle-exit", String(IDLE_EXIT_S)],
    { detached: true, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  let out = "";
  const finish = (link) => {
    clearTimeout(timer);
    child.stdout?.destroy();
    link ? child.unref() : child.kill();
    done(link);
  };
  const timer = setTimeout(finish, START_MS);
  child.on("error", () => finish());
  child.on("exit", () => finish());
  child.stdout?.on("data", (d) => {
    out += d;
    const link = /^Board: (\S+)\r?\n/m.exec(out)?.[1];
    if (link) finish(link);
  });
});

function ready() {
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    closeSync(openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600));
    return true;
  } catch {
    return false;
  }
}

if (!file) {
  console.log("The board could not start: Claude Code did not give this command a session id.");
} else if (!ready()) {
  console.log(`The board could not start: ${file} cannot be opened safely.`);
} else {
  let link;
  for (const python of ["python3", "python"]) if ((link ??= await start(python))) break;
  console.log(link
    ? `Live board: ${link}\nIt runs on this computer only and stops ${IDLE_EXIT_S / 60} minutes after you close it.`
    : "The board could not start. It needs Python 3.8 or newer on your PATH.");
}
