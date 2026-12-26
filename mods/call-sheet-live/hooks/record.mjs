// Hook entry: stdin payload -> lines appended to this session's run file. Never fails the session.
import { closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, unlinkSync, writeSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { buildLines, closeOpen, serialize } from "./lib/events.mjs";
import { runFile, runsDir } from "./lib/runfile.mjs";

const KEEP_DAYS = 14;

// What the agent was asked to do and how much context it used, from the files Claude Code keeps
// beside the session's transcript. Their layout is not documented, so every read may come back empty.
function agentFacts(event, p) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(p.agent_id ?? "")) return {};
  const facts = {};
  const transcript = typeof p.agent_transcript_path === "string"
    ? p.agent_transcript_path
    : join(dirname(p.transcript_path ?? ""), basename(p.transcript_path ?? "", ".jsonl"), "subagents", `agent-${p.agent_id}.jsonl`);
  try { facts.title = JSON.parse(readFileSync(transcript.replace(/\.jsonl$/, ".meta.json"), "utf8")).description; } catch {}
  if (event === "SubagentStop") {
    try {
      for (const raw of readFileSync(transcript, "utf8").trimEnd().split("\n").reverse()) {
        const u = JSON.parse(raw).message?.usage;
        if (!u) continue;
        facts.tokens = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"]
          .reduce((n, k) => n + (Number(u[k]) || 0), 0);
        break;
      }
    } catch {}
  }
  return facts;
}

function append(file, text) {
  if (!text) return;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  // One write, O_APPEND: concurrent hooks interleave whole records only. Never through a symlink.
  const fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600);
  try { writeSync(fd, text); } finally { closeSync(fd); }
}

function prune(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (/^[A-Za-z0-9-]{1,64}\.jsonl$/.test(name) && Date.now() - statSync(path).mtimeMs > KEEP_DAYS * 86400000) unlinkSync(path);
  }
}

try {
  const event = process.argv[2];
  const payload = JSON.parse(readFileSync(0, "utf8"));
  const data = process.env.CLAUDE_PLUGIN_DATA;
  const file = runFile(data, payload?.session_id);
  if (file) {
    if (event === "SessionStart" || event === "SessionEnd") {
      if (existsSync(file)) append(file, serialize(closeOpen(readFileSync(file, "utf8"))));
      if (event === "SessionStart") prune(runsDir(data));
    } else {
      const messages = /^(1|true)$/i.test(process.env.CLAUDE_PLUGIN_OPTION_RECORDMESSAGES ?? "");
      append(file, serialize(buildLines(event, payload, { ...agentFacts(event, payload), messages })));
    }
  }
} catch {
  // malformed payload or unwritable folder: drop the record, keep the session
}
