# Audit and roadmap: the kit as a Claude Code mod and plugins

Audited at `b1e7be6` plus PRs #53 and #54, on Claude Code 2.1.358, Linux. "Mod" means a plugin that changes Claude Code's own interface, which is what `call-sheet-live` is.

## Where things stand

The hard part already exists. `mods/call-sheet-live` records subagent activity and draws a live deck above the prompt, and `.claude-plugin/marketplace.json` makes this repo a marketplace. What is missing is the crew itself: today the marketplace installs the recorder, not the orchestrator, the seats or the discipline skills.

We prototyped the rest. Marketplace entries that point at a pack folder, with `strict: false` and an explicit `skills` list, install the vendored packs **without editing or copying a single third-party file**:

| Prototype plugin | Installed | Always-on cost (CLI estimate) |
|---|---|---|
| `call-sheet-live` | 2 commands, 4 hooks, the deck | ~74 tokens |
| `call-sheet-rigor` | 17 skills | ~1,574 tokens |
| `call-sheet-seo`, `call-sheet-legal` | installed; components not inspected | not measured |
| `call-sheet-crew` (seats as agents) | 40 agents, **every one listed as `SKILL`** | ~2,687 tokens |

## What blocks a release

| # | Finding | Evidence | Fixed in |
|---|---|---|---|
| 1 | `/call-sheet-board` cannot find the board once installed. A plugin only carries its own folder, and the board lives in `features/live-debugger/`. | Ran the installed copy from another project: "board_server.py not found" | R1 |
| 2 | The recorder is on in every project as soon as it is installed. It writes `crew-run.jsonl` to the project root, including the first 280 characters of each subagent's final message. A secret in that message lands in a file that could be committed. | Fed a fake key through the hook; it was written out | R1 |
| 3 | The Crew Orchestrator is not in any plugin, and its links to the manifest, packs and contract do not resolve outside this repo. | Read `SKILL.md` and the marketplace file | R1 |
| 4 | Seats cannot ship as agents straight from the packs: the agent list names each one after its file, `SKILL`. | Prototype above | R2 |
| 5 | Nine Rigor and two Legal folders carry no license text. The MIT license asks for its notice to travel with copies, and a plugin hands users only that folder. | Folder listing | R2 |
| 6 | Nothing in CI runs `claude plugin validate` or the deck's render test. There is no plugin README, changelog or release. | `ci.yml`, validator output | R1 |
| 7 | Each tool call starts a Node process (about 29 ms median in our container). | 20 timed runs | R3 |

Already fixed alongside this document: parallel agents of one type double-claimed a task on the board; 13 documented commands pointed at files that had moved; the board server returned 404 for its bundled runs; Dependabot's vendored-file exclusions still pointed at the old folder.

**Update, December 2026.** Findings 1 and 2 are fixed: the board ships inside the plugin, and runs are stored outside the project without message text. The plugin has a README. Recording is still on in every project, but it now writes nothing there. A red-team pass after this audit led to the rest of that change: tasks, failures, permission waits, tokens and time in the deck; an access token on the board; and Nudge and Intervene hidden, because nothing delivers them.

## Roadmap

Each release ships only when its exit check passes on a clean machine.

### R1: one plugin that runs a crew

Rename the plugin to `call-sheet` and make it the headline install.

- Move the board, its server and the bundled runs into the plugin, and point the eval harness and tests at the new path.
- Add the Crew Orchestrator skill with links that work from the plugin, plus a `/call-sheet` command that starts a crew on a named task.
- Make recording opt-in per project. Keep message text out of the file unless the user turns it on, and store runs outside the working tree by default.
- Add a README, icon and changelog. Run the validator and the render test in CI.

**Exit check:** on a clean profile, `/plugin install call-sheet --marketplace veeresh-bikkaneti/agent-call-sheet`, then `/call-sheet` on a small task. The deck shows the seats, the board opens, and a project that never opted in has no new files.

### R2: the seats and the packs

- Generate one agent file per seat from the packs, with a stable name such as `reality-checker`, source and license recorded, and a CI check that fails when a generated file drifts from its source.
- Start with the five seats of `review-crew`, then the other three templates. Restrict the Reality Checker to read and run tools, so the gate cannot edit what it judges.
- Publish Rigor, SEO and Legal as separate opt-in plugins. Resolve finding 5 first, entry by entry.
- Generate the marketplace entries from `manifest.csv`, so link-only entries can never ship.

**Exit check:** `review-crew` reviews a pull request with a planted bug, and the gate returns NEEDS WORK.

### R3: the mod gets hands

- Replace the per-call Node hooks with the in-process hooks module the deck already uses, if it sees the same subagent events. Prove that first.
- Add a pane with seats, claims and gate verdict, for the desktop app and web as well as the terminal.
- Add a guard that asks before push, merge or publish while the gate says NEEDS WORK. Today that rule is only prompt text.

**Exit check:** with the gate at NEEDS WORK, a push attempt stops and asks.

### R4: public release

- Run trigger evals: which skills fire when they should, and which fire when they should not.
- Test on macOS and Windows, tag 1.0, then submit to the plugin directory.
- Reduce the repo to `bootstrap.py` for other platforms and plugins for Claude Code, and mark the `~/.claude/skills` copy path as legacy.

**Exit check:** the evals meet thresholds written down before the run.

### Not planned

- **Design / Video / 3D as a plugin.** It is 35 MB, and one entry carries its own plugin manifest and `.mcp.json`. It needs a safety review first.
- **One plugin with everything.** Its skill and agent descriptions would sit in every session.

## Decisions for the owner

1. **Plugin name:** `call-sheet` (recommended) or keep `call-sheet-live`. Renaming is free now and breaks installs later.
2. **Recording default:** opt-in (recommended) or on by default.
3. **Seats:** generated agent files change the packs' distribution, which `AGENTS.md` treats as T1. That needs a council vote before R2 starts.

## Not checked

An interactive terminal session, macOS and Windows, and a full license or safety review of all 142 entries. The independent Reality Checker required by `AGENTS.md` has not run on this work.
