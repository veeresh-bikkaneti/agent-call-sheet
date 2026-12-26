# call-sheet-live

See which Claude Code subagent is doing what, how long it has been quiet, and nudge it yourself.

```
1. ▸ general-purpose-a4363451 “Audit the auth module” · running · under main · last tool Grep · quiet 3m 12s   [ Nudge ]
2. ✓ Explore-ad4c57c0 “Count lines” · completed · under main
```

## Install

```
/plugin install call-sheet-live --marketplace veeresh-bikkaneti/agent-call-sheet
```

It needs a Claude Code version that runs hooks modules. A line above the prompt appears while subagents are active.

## Use

- `/crew` opens the pane: each subagent's type, task, state, parent, the agents it messaged, its last tool, and how long it has been quiet (shown after 2 minutes).
- Press **Nudge** on a row, or type `/nudge 1 your message`. You see the exact text first. **Send nudge**, or `/nudge send`, delivers it; `/nudge cancel` drops it.

A nudge is sent only when you confirm it, goes to one agent, is never retried, and tells that agent it grants no permissions or approvals. The main conversation is told what you sent.

## Limits

- A nudge is read at the agent's next step. An agent stuck inside one long tool call does not see it until that call ends.
- "Activity since nudge" means the agent did something afterwards, not that it did what you asked.
- Nudging a finished agent resumes it.
- Claude Code only. Gemini CLI, Grok Build and Google Antigravity are not supported.
- This is an independent project. It does not provide Paperclip's org chart, tickets, budgets or schedules.
- Tested on Linux with Claude Code 2.1.358, in the terminal. macOS, Windows, the desktop app and clicking a button with a mouse have not been tested.

## What is recorded

One file per session under the plugin's data folder (`~/.claude/plugins/data/`, in `runs/`): agent ids and types, tool names, states, message and nudge events, and times. No prompts, message text, task descriptions, paths or commands. Delete the folder to clear it; old files are not removed automatically.

## Upgrading

`/call-sheet-board`, `/call-sheet-reset`, the deck fed by `crew-run.jsonl`, and the `runFile` option are gone. The kit's [live board](../../features/docs/live-debugger.md) is unchanged and is run by hand.

## Developing

```bash
node --test mods/call-sheet-live/tests/*.test.mjs
claude plugin test mods/call-sheet-live
claude plugin validate mods/call-sheet-live --strict
```
