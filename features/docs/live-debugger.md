# The live board

The board shows a crew at work in your browser: who holds which task, what they last reported, and who has gone quiet. It reads a run file, one JSON object per line, in the format set by [`status-contract.md`](../front-door/status-contract.md).

In Claude Code, install the [`call-sheet-live` plugin](../../mods/call-sheet-live/README.md) and run `/call-sheet-live:call-sheet-board`. The rest of this page is for running the board by hand.

The plugin's deck and board show only what the plugin recorded itself. A `crew-run.jsonl` that your coordinator writes appears only when you point the board at it by hand, as below. The board refuses a run file that is a symlink.

## Start it

You need Python 3.8 or newer and nothing else.

```bash
# the bundled sample
python3 mods/call-sheet-live/board/board_server.py --run-file mods/call-sheet-live/board/sample-run.jsonl

# your own run
python3 mods/call-sheet-live/board/board_server.py --run-file crew-run.jsonl
```

The server prints a link that ends in `?token=...`. Open that link. It signs your browser in, and the board then follows the file as lines are added.

| Flag | Default | What it does |
|---|---|---|
| `--run-file` | required | The run file to serve and append to |
| `--port` | `8765` | Port to listen on; `0` picks a free one |
| `--host` | `127.0.0.1` | Address to listen on |
| `--silence` | `120` | Seconds before an agent holding a task counts as silent |
| `--extra-run` | none | Another run file to serve under `/runs/<name>`; repeatable |
| `--controls` | off | Show Nudge and Intervene (see below) |
| `--idle-exit` | `0` (never) | Stop once no board has been open for this many seconds |
| `--board-dir` | the script's folder | Folder holding `board.html` |

You can also open `mods/call-sheet-live/board/board.html` directly, with no server, to replay a run file.

## The access token

Every request needs the token, reads included. It is random at each start. To choose your own, set `BOARD_AUTH_TOKEN` (letters, digits and `. _ ~ -`). Scripts send it as a header:

```bash
curl -H "Authorization: Bearer $BOARD_AUTH_TOKEN" http://127.0.0.1:8765/state
```

With `--host 0.0.0.0` other machines can reach the board. They still need the token, but the traffic is not encrypted, so use that only on a network you trust.

## Endpoints

| Method and path | What it does |
|---|---|
| `GET /` | The board |
| `GET /state` | The run folded per agent: last line, open tasks, silence |
| `GET /stream` | Every line so far, a `ready` event, then new lines as they are written (server-sent events) |
| `GET /runs/<name>` | A run file named by `--run-file` or `--extra-run` |
| `POST /events` | Appends one status or `heartbeat` line; answers 201 with the line as stored |
| `POST /nudge`, `POST /intervene` | Append a request line; 403 unless the server runs with `--controls` |

Writes are limited to 60 a minute per address, plus a burst of 10. After that the server answers 429 with `Retry-After`.

## Nudge and Intervene

These only add a line to the run file. Nothing in this kit delivers them to an agent, so they are off by default. Turn them on with `--controls` only when your coordinator reads the run file and acts on those lines, as the Crew Orchestrator prompt asks it to.

## From Python

`mods/call-sheet-live/board/live_debugger.py` writes run files for you. Copy it beside your code.

```python
from live_debugger import LiveDebugger

dbg = LiveDebugger(run_file="crew-run.jsonl")
dbg.start_run("Login page")
dbg.event(agent="Builder", task="Build the form", phase="BUILD", status="running", artifact="login.py")
dbg.event(agent="Builder", task="Build the form", phase="BUILD", status="done", artifact="login.py", cost=0.02, cost_unit="USD")
dbg.end_run()
```

Point the board at the same file. Pass `server_url` only when the server keeps a different file; with the same file every line would be recorded twice. `server_url` needs the token, from `token=` or `BOARD_AUTH_TOKEN`.
