#!/usr/bin/env python3
"""Codex CLI hook recorder: subagent events -> run-status lines for the board.

    python3 codex_recorder.py --print-config   # hooks.json text to paste
    python3 codex_recorder.py < payload.json   # what Codex runs per event

See README-codex.md. Python standard library only.
"""

import hashlib
import json
import shlex
import sys
from pathlib import Path

from recorder import claim, clean, mark, run

# SubagentStart carries no brief. The first UserPromptSubmit of that same turn
# does. agent_id marks the thread, not the author, so no later prompt is saved
# (someone may have typed it). Prompts without agent_id are never recorded.
EVENTS = ("SubagentStart", "UserPromptSubmit", "SubagentStop")
SAY_MAX = 2000


def _say(prefix, text, missing):
    body = clean(text, SAY_MAX - len(prefix))
    return prefix + body if body else missing


def map_payload(payload, ts, is_brief=False):
    """Pure: one Codex hook payload -> one run line, or None to record nothing.

    A prompt's text is used only when is_brief says it is the spawn brief.
    """
    if not isinstance(payload, dict):
        raise ValueError("payload is not a JSON object")
    event = payload.get("hook_event_name")
    agent_id = payload.get("agent_id")
    if event not in EVENTS or not isinstance(agent_id, str) or not agent_id:
        return None
    kind = " ".join(clean(payload.get("agent_type"), 40).split()) or "agent"
    digest = hashlib.sha256(agent_id.encode("utf-8", "surrogatepass")).hexdigest()[:8]
    agent = f"{kind}-{digest}"
    status = "running"
    if event == "SubagentStart":
        say = "Started (brief not captured at start)."
    elif event == "UserPromptSubmit" and not is_brief:
        say = "Received a further message (not saved)."
    elif event == "UserPromptSubmit":
        say = _say("Told: ", payload.get("prompt"), "Given a turn (brief not captured).")
    else:
        status = "done"  # releases the claim; the text says what "done" means
        say = _say("Turn ended (success not verified). Last message: ",
                   payload.get("last_assistant_message"),
                   "Turn ended (success not verified). No last message captured.")
    return {
        "agent": agent,
        "task": f"Codex subagent turn ({agent})",  # unique, so no false double-claim
        "phase": "AGENT",
        "status": status,
        "artifact": "none reported",
        "say": say,
        "ts": ts,
    }


def record(payload, ts):
    """map_payload plus the one-time marker that tells the brief from later input."""
    line = map_payload(payload, ts)
    if line is None:
        return None
    ids = [str(payload.get(key)) for key in ("session_id", "agent_id", "turn_id")]
    marker = "brief-" + hashlib.sha256("\0".join(ids).encode("utf-8", "surrogatepass")).hexdigest()[:32]
    event = payload["hook_event_name"]
    if event == "SubagentStart":
        mark(marker)  # Codex waits for this hook before it submits the brief
    elif claim(marker) and event == "UserPromptSubmit":
        return map_payload(payload, ts, is_brief=True)
    return line


def hook_config(python, script):
    """The hooks.json object. Codex runs commandWindows in PowerShell."""
    def powershell(text):
        return "'" + text.replace("'", "''") + "'"

    handler = {
        "type": "command",
        # exit 0 whatever happens: exit 2 (e.g. a moved script) would steer the agent
        "command": f"{shlex.quote(python)} {shlex.quote(script)} || exit 0",
        "commandWindows": f"& {powershell(python)} {powershell(script)}; exit 0",
        "timeout": 10,
    }
    return {"hooks": {event: [{"hooks": [handler]}] for event in EVENTS}}


if __name__ == "__main__":
    if sys.argv[1:] == ["--print-config"]:
        print(json.dumps(hook_config(sys.executable, str(Path(__file__).resolve())), indent=2))
        sys.exit(0)
    sys.exit(run(record))
