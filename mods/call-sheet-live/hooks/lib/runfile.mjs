import { join } from "node:path";

// One file per session, in the plugin's own data folder. Never in the project: a repository
// could ship a forged run file there, or a symlink that sends the writes somewhere else.
export const runsDir = (dataDir) => join(dataDir, "runs");

const SESSION = /^[A-Za-z0-9-]{1,64}$/;
export const runFile = (dataDir, sessionId) =>
  dataDir && typeof sessionId === "string" && SESSION.test(sessionId) ? join(runsDir(dataDir), `${sessionId}.jsonl`) : "";
