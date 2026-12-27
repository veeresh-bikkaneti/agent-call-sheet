# Live Debugger Library

Python client library for the Agent Call Sheet board server. Use it to send status lines, nudges, and interventions from your agents.

## Install

```python
# Just copy live_debugger.py to your project, or:
from live_debugger import LiveDebugger, InterventionClient
```

Standard library only — no dependencies.

## Quick Start

```python
from live_debugger import LiveDebugger

# Connect to local board server
dbg = LiveDebugger(
    run_file="crew-run.jsonl",
    server_url="http://127.0.0.1:8765"
)

# Start a run (creates run file if needed)
dbg.start_run("My Crew Run")

# Emit status lines
dbg.event(
    agent="Builder",
    task="Build login page",
    phase="BUILD",
    status="running",
    artifact="login.py"
)

# Nudge a silent agent
dbg.nudge(agent="Builder", message="Status?")

# End the run
dbg.end_run()
```

## Classes

### LiveDebugger

High-level coordinator: writes to local JSONL **and** posts to board server.

```python
LiveDebugger(run_file: str, server_url: str = None)
```

Without `server_url` it only writes the run file.

**Methods:**

| Method | Description |
|--------|-------------|
| `start_run(name, description="")` | Initialize run file, write header |
| `event(agent, task, phase, status, artifact, ...)` | Emit status line (local + server) |
| `heartbeat(agent)` | Mark an agent as still working |
| `nudge(agent, message)` | Send nudge to silent agent |
| `intervention(action, agent, payload=None)` | Record an intervention |
| `end_run(summary="")` | Finalize run file |

**Event kwargs (optional):**
- `say`, `waiting_on`, `blocked_by` (strings)
- `cost` (number), `cost_unit` (string) — v3.3

### InterventionClient

Low-level HTTP client for direct server calls.

```python
InterventionClient(server_url: str)
```

**Methods:**

| Method | Description |
|--------|-------------|
| `pause(agent, reason="")` | POST `/intervene` |
| `resume(agent)` | POST `/intervene` |
| `redirect(agent, new_task, new_phase="BUILD")` | POST `/intervene` |
| `reassign(from_agent, to_agent, task)` | POST `/intervene` |
| `stop_run(reason="")` | POST `/intervene` |
| `get_state()` | GET `/state` |

**Intervention actions:**
- `pause` — `agent` required
- `resume` — `agent` required
- `redirect` — `agent`, `new_task`, `new_phase?`
- `reassign` — `from_agent`, `to_agent`, `task`
- `stop_run` — `reason?`

## Authentication

Every post to the server needs its token. Set `BOARD_AUTH_TOKEN` to the same value for the server and the client:

```bash
export BOARD_AUTH_TOKEN=mysecret
```

`LiveDebugger` and `InterventionClient` read it and send `Authorization: Bearer mysecret`.

## Rate Limiting

Server enforces **60 req/min + 10 burst**. Neither class retries.

## Error Handling

`LiveDebugger` writes the run file and ignores a failed post, so a missing or wrong token, a `429` or a stopped server drops posts to the server without an error. Check the board if lines do not show up.

`InterventionClient` raises on network errors, HTTP 4xx/5xx and invalid JSON; wrap its calls in try/except:

```python
try:
    client.pause("Builder")
except Exception as e:
    print("not delivered:", e)
```

## Integration Example

```python
# In your agent code
from live_debugger import LiveDebugger

class MyAgent:
    def __init__(self, name, run_file="crew-run.jsonl"):
        self.dbg = LiveDebugger(run_file=run_file)
        self.name = name
    
    def start_task(self, task, phase="BUILD"):
        self.dbg.event(
            agent=self.name,
            task=task,
            phase=phase,
            status="running",
            artifact=f"{task}.py"
        )
    
    def complete_task(self, task, output):
        self.dbg.event(
            agent=self.name,
            task=task,
            phase="BUILD",
            status="done",
            artifact=output,
            cost=0.02,
            cost_unit="USD"
        )
    
    def block(self, task, reason):
        self.dbg.event(
            agent=self.name,
            task=task,
            phase="BUILD",
            status="blocked",
            artifact="",
            waiting_on=reason
        )
```

## Security

- **Posts need a token** — set `BOARD_AUTH_TOKEN` for the server and the client
- **Rate limited** — server returns 429, client does not auto-retry
- **Standard library only** — no supply chain risk

## Files

- `live_debugger.py` — this library
- `board_server.py` — server it talks to
- `board.html` — dashboard
- `README-board-server.md` — server docs
