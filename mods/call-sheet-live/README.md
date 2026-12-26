# call-sheet-live

See what each Claude Code subagent was asked to do, what it is doing now, and when it needs you.

```
Call sheet · 1 waiting for you · 1 working · 1 done
! general-purpose-a6bb6768 “Write b.txt” · needs your permission: Write b.txt · 12s
▸ Explore-a3bd153b “Read missing.txt” · Read missing.txt failed · 1 step · 1 failed · 2s
✓ Explore-ad4c57c0 “Count lines in a.txt” · done · 1 step · 18.4k tokens · 3s
```

## Install

```
/plugin install call-sheet-live --marketplace veeresh-bikkaneti/agent-call-sheet
```

The list appears above the prompt as soon as Claude starts a subagent. It needs Node on your PATH; the browser board also needs Python 3.8 or newer.

## Upgrading from 0.1

The plugin no longer reads `crew-run.jsonl` from your project, or the `runFile` option: a repository could ship that file and fake the status. If your coordinator writes `crew-run.jsonl`, the list above the prompt and `/call-sheet-live:call-sheet-board` will not show it. Start the board on it by hand, as in [the live board guide](../../features/docs/live-debugger.md). `/call-sheet-reset` is gone because each session now has its own file.

## The board

`/call-sheet-live:call-sheet-board` opens this session's board and prints a link. It runs on your computer only, the link carries a random access token, and it stops 10 minutes after you close the page.

## What is recorded, and where

One file per session in the plugin's own data folder (`~/.claude/plugins/data/`, under `runs/`), readable only by you and deleted after 14 days. Nothing is written to your project, and a run file inside a project is never read.

| Recorded | Not recorded |
|---|---|
| Subagent type, and the short description it was given | Shell commands |
| Tool names and the paths of files it touched | File contents and tool output |
| Failures, permission waits, tokens, times | Prompts, final messages and error text, unless you turn them on |

To keep the start of prompts, final messages and errors too, turn on **Keep message text** in `/plugin`. Common credential shapes are masked, but no filter recognises every secret.

## Limits

- "Waiting for you" clears when the approved call starts, which needs hooks modules. Without them it clears when the call finishes.
- If one agent has two permission prompts open at once, answering the first can clear the wait while the second is still on screen.
- "Tokens" is the size of the agent's last model call, context included, which is how Claude Code reports a finished agent. It is not a bill.
- Task names and token counts come from files Claude Code keeps beside its transcript. Their layout is not documented. If it changes, those two disappear and the rest still works.
- The list needs a Claude Code version that runs hooks modules. Without that, recording and the board still work.
- Tested on Linux with Claude Code 2.1.358. macOS, Windows and the desktop app have not been tested.

## Developing

```bash
node --test mods/call-sheet-live/tests/*.test.mjs
claude plugin test mods/call-sheet-live
python3 features/eval/tests/test_call_sheet_live.py
claude plugin validate mods/call-sheet-live --strict
```

Besides the fields of the [status contract](../../features/front-door/status-contract.md), lines may carry `title` (what the agent was asked to do) and `seat` with `seat_title` (on a launch, the agent it created). Other readers can ignore them.
