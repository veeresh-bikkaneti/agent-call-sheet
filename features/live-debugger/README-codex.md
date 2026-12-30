# Watch Codex CLI subagents on the crew board

Codex hooks call `codex_recorder.py`, which appends to
`~/.agent-call-sheet/run.jsonl`, and the board follows that file. You need
Python 3 and this folder. Each subagent gets lines for: started, the brief it
was spawned with, a note that further messages arrived, and turn ended with its
last message.

**Tested:** Codex CLI 0.180.0 on Linux, against a local mock model provider
(2026-12-30). **Not tested:** Windows with Codex, real OpenAI models, other
Codex versions.

## Install

Nothing edits your Codex config. Run one of these in the repository root:

```sh
python3 features/live-debugger/codex_recorder.py --print-config     # Linux
python features\live-debugger\codex_recorder.py --print-config      # Windows
```

Paste the output into `~/.codex/hooks.json` (Windows:
`%USERPROFILE%\.codex\hooks.json`; use `$CODEX_HOME` if you set it). If the
file already exists, add the three events to its `hooks` object. The output
holds the full paths of your Python and of this folder, so print it again if
either moves.

**Trust the hooks.** Start `codex`. It says the hooks need review ("Hooks need
review"). Read them, then trust them; `/hooks` opens the same list later.
Until you do, they do not run, and `codex exec` skips them without saying so.
A changed command needs trust again.

## Open the board

```sh
python3 features/live-debugger/board_server.py --run-file ~/.agent-call-sheet/run.jsonl          # Linux
python features\live-debugger\board_server.py --run-file "$HOME\.agent-call-sheet\run.jsonl"     # Windows PowerShell
```

Open the `http://127.0.0.1:8765/` link it prints, then ask Codex to use a
subagent.

## What is saved, and who can read it

- Each subagent's spawn brief and its last message at every turn end are saved
  **unmasked**, including any secret in them. Each is cut at 2,000 characters
  and marked `[truncated]`.
- Your prompts to the main thread are not saved. Neither is anything sent to a
  subagent after its brief, by you or by Codex: the board only says that a
  message arrived.
- Two ways your own words can still be saved: a subagent's last message may
  quote them; and if a Codex setup delivers the brief some other way than a
  prompt (possibly `multi_agent_v2`, not tested), text you type into that
  subagent's thread during its first turn would be taken for the brief.
- The folder is mode 0700 and the file 0600 on Linux. On Windows they rely on
  your user profile's permissions.
- While the board server runs, its read endpoints (`/`, `/state`, `/stream`,
  `/runs/...`) need **no token**: any local process or user that can reach the
  port can read everything. Set `BOARD_AUTH=1` and `BOARD_AUTH_TOKEN` to
  require one.
- "done" on the board means the turn ended. It does not mean the work
  succeeded.
- **Nudging is not delivered.** The board's nudge button only writes a line to
  the file; Codex never receives it.

## Delete it

Stop the board server, then delete the folder:

```sh
rm -r ~/.agent-call-sheet                                        # Linux
Remove-Item -Recurse -Force "$HOME\.agent-call-sheet"            # Windows PowerShell
```

To stop recording, remove the three entries from `hooks.json`.

## If nothing shows up

Check `/hooks` for trust, then `~/.agent-call-sheet/recorder.log`. The recorder
never blocks Codex and never prints: it logs a failure there and exits 0.
