// Pure mapping from a hook payload to run-status lines (contract v3.3).
// Subagent seats are status lines: handoff target in waiting_on, message in say.
const MAIN = "main";

const clean = (v, max) =>
  typeof v === "string"
    ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max)
    : "";

export function seatOf(p) {
  const role = clean(p.agent_type, 48) || "subagent";
  const id = clean(p.agent_id, 8);
  return id ? `${role}-${id}` : role;
}

// The board client drops a line whose required fields are empty, so artifact is never "".
const line = (agent, task, phase, status, say, waiting_on = "", artifact = "-") => ({
  agent,
  task: clean(task, 120) || "-",
  phase,
  status,
  artifact,
  say: clean(say, 280),
  waiting_on,
});

// A running line claims its task until the same agent's done line, and two agents claiming one
// task is a data error on the board. So a seat's task is its own seat name, and main's is "turn".
export function buildLines(event, payload, now = new Date()) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const ts = now.toISOString();
  let out;
  // Claude Code also fires SubagentStop for internal helper agents (observed live: three
  // extra stops with no start and an empty agent_type in a four-agent parallel run).
  // They are not crew seats, so an untyped subagent event yields no lines.
  if ((event === "SubagentStart" || event === "SubagentStop") && !clean(payload.agent_type, 48)) return [];
  if (event === "SubagentStart") {
    const seat = seatOf(payload);
    out = [
      line(MAIN, "turn", "HANDOFF", "running", `handoff to ${seat}`, seat),
      line(seat, seat, "SUBAGENT", "running", "started"),
    ];
  } else if (event === "SubagentStop") {
    const seat = seatOf(payload);
    const summary = clean(payload.last_assistant_message, 280) || "finished";
    out = [
      line(seat, seat, "SUBAGENT", "done", summary),
      line(MAIN, "turn", "HANDOFF", "running", `result from ${seat}`),
    ];
  } else if (event === "PostToolUse") {
    const tool = clean(payload.tool_name, 60);
    if (!tool) return [];
    const input = payload.tool_input && typeof payload.tool_input === "object" ? payload.tool_input : {};
    const target = clean(input.file_path ?? input.path ?? "", 160);
    const agent = payload.agent_id ? seatOf(payload) : MAIN;
    out = [line(agent, agent === MAIN ? "turn" : agent, "STEP", "running", target ? `${tool} ${target}` : tool, "", target || "-")];
  } else if (event === "Stop") {
    out = [line(MAIN, "turn", "TURN", "done", "turn complete")];
  } else {
    return [];
  }
  return out.map((o) => ({ ...o, ts }));
}

export const serialize = (lines) => lines.map((l) => JSON.stringify(l) + "\n").join("");
