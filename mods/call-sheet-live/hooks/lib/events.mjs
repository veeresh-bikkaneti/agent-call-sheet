// Pure mapping from a hook payload to run-status lines (features/front-door/status-contract.md).
import { redact } from "./redact.mjs";

const MAIN = "main";

// Control characters, plus the invisible and direction-changing ones that can disguise text.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g;
// Redact before cutting, so a cut can never leave half a credential unrecognised.
const clean = (v, max) =>
  typeof v === "string" ? redact(v.slice(0, 20000)).replace(UNSAFE, " ").trim().slice(0, max) : "";

export function seatOf(p) {
  const role = clean(p.agent_type, 48) || "subagent";
  const id = clean(p.agent_id, 8);
  return id ? `${role}-${id}` : role;
}
const whoOf = (p) => (p.agent_id ? seatOf(p) : MAIN);

// A running line claims its task until the same agent's done line, and two agents claiming one
// task is a data error on the board. So a seat's task is its own seat name, and main's is "turn".
// `title` is what the agent was asked to do; the board and the deck show it in place of the task.
const line = (agent, phase, status, say, { waiting_on = "", artifact = "-", title = "", ...rest } = {}) => ({
  agent,
  task: agent === MAIN ? "turn" : agent,
  phase,
  status,
  artifact,
  say: clean(say, 280),
  waiting_on,
  ...(title && { title }),
  ...rest,
});

const relative = (path, cwd) => {
  const base = typeof cwd === "string" ? cwd.replace(/[\\/]+$/, "") : "";
  return base && (path.startsWith(`${base}/`) || path.startsWith(`${base}\\`)) ? path.slice(base.length + 1) : path;
};
const isAgentTool = (name) => name === "Agent" || name === "Task";

// extra: { title, tokens, messages } - what the caller read from the agent's own files, and
// whether the person asked for message text to be kept.
export function buildLines(event, payload, extra = {}, now = new Date()) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const typed = clean(payload.agent_type, 48);
  // Claude Code also fires SubagentStop for internal helper agents, with an empty agent_type.
  // They are not crew seats.
  if ((event === "SubagentStart" || event === "SubagentStop" || payload.agent_id) && !typed) return [];
  const who = whoOf(payload);
  const title = who === MAIN ? "" : clean(extra.title, 100);
  const text = (v) => (extra.messages ? clean(v, 240) : "");
  const tool = clean(payload.tool_name, 60);
  const input = payload.tool_input && typeof payload.tool_input === "object" ? payload.tool_input : {};
  const target = clean(relative(String(input.file_path ?? input.path ?? ""), payload.cwd), 160);
  const step = target ? `${tool} ${target}` : tool;
  const at = { artifact: target || "-", title };
  const result = payload.tool_response && typeof payload.tool_response === "object" ? payload.tool_response : {};

  let out = [];
  if (event === "SubagentStart") {
    out = [line(who, "SUBAGENT", "running", "started", { title })];
  } else if (event === "SubagentStop") {
    const tokens = Number.isFinite(extra.tokens) && extra.tokens > 0 ? { cost: extra.tokens, cost_unit: "tokens" } : {};
    out = [line(who, "SUBAGENT", "done", text(payload.last_assistant_message) || "finished", { title, ...tokens })];
  } else if (event === "PreToolUse" && isAgentTool(tool)) {
    const asked = clean(input.description, 100) || "a task";
    const detail = text(input.prompt);
    out = [line(who, "HANDOFF", "running", `asks ${clean(input.subagent_type, 48) || "an agent"}: ${asked}${detail ? ` - ${detail}` : ""}`, { title })];
  } else if (event === "PostToolUse" && isAgentTool(tool)) {
    // Fires at launch for a background agent and at the end for a foreground one. Either way it
    // is the one event that ties an agent id to the task it was given.
    const seat = result.agentId ? seatOf({ agent_type: result.agentType ?? input.subagent_type, agent_id: result.agentId }) : "";
    const ended = result.status === "completed";
    if (seat) {
      out = [line(who, "HANDOFF", "running", `${ended ? "has the result from" : "is waiting on"} ${seat}`, {
        title, waiting_on: ended ? "" : seat, seat, seat_title: clean(input.description, 100),
      })];
    }
  } else if (event === "PostToolUse" && tool) {
    out = [line(who, "STEP", "running", step, at)];
  } else if (event === "PostToolUseFailure" && tool) {
    const why = text(payload.error);
    out = [line(who, "FAILED", "running", `${step} ${payload.is_interrupt ? "was interrupted" : "failed"}${why ? `: ${why}` : ""}`, at)];
  } else if (event === "PermissionRequest" && tool) {
    out = [line(who, "PERMISSION", "waiting", `needs your permission: ${step}`, { ...at, waiting_on: "you", tool })];
  } else if (event === "ToolRun" && tool) {
    // Sent by the hooks module when an approved call starts; no command hook fires then.
    out = [line(who, "RESUMED", "running", `running ${tool}`, at)];
  } else if (event === "Stop") {
    out = [line(MAIN, "TURN", "done", "turn complete")];
  }
  return out.map((o) => ({ ...o, ts: now.toISOString() }));
}

// Seats a session left open (it ended, crashed or was resumed). "blocked" releases the claim
// without pretending the work finished.
export function closeOpen(text, now = new Date()) {
  const open = new Map();
  for (const raw of String(text).split("\n")) {
    let o;
    try { o = JSON.parse(raw); } catch { continue; }
    if (o && typeof o.agent === "string") open.set(o.agent, o);
  }
  return [...open.values()]
    .filter((o) => !["done", "blocked"].includes(o.status))
    .map((o) => ({ ...line(o.agent, "ENDED", "blocked", "session ended before this finished", { title: o.title }), ts: now.toISOString() }));
}

export const serialize = (lines) => lines.map((l) => JSON.stringify(l) + "\n").join("");
