# Codex recorder: plan record (2026-12-30)

## Approach

Chosen: a shared recorder (`features/live-debugger/recorder.py`: cleaning,
private run file, lock) + one pure mapping and hook config per tool
(`codex_recorder.py` first) + the existing web board. A later assistant
(Copilot, Antigravity, Mistral, Muse) adds only its mapping and config.

Rejected:
- A native view per tool: one UI to build and keep per assistant.
- A self-reporting tool the agent calls: depends on the model remembering, and
  an agent would certify its own status (`status-contract.md` writer model).

Risk tier: T2 (executable behavior, platform claims). The Chair/Skeptic gate
and an independent Reality Check are not recorded here.

## Acceptance

1. The recorder appends to the run file; the server streams externally appended
   lines, without duplicating POSTed ones. Existing checks unchanged.
2. Subagent text goes in `say`, at most 2000 characters, truncation marked,
   control characters cleaned; required fields non-empty.
3. One stable, unique agent name per `agent_id`; no guessed brief; a stop means
   "turn ended", not success. Only the spawn brief is saved from prompts: the
   first one in the `SubagentStart` turn, claimed through a one-time marker.
4. Run file in a user directory (0700/0600), symlinks refused, concurrent
   appends safe, works on Windows.
5. Bad, huge or null payloads and unwritable paths: exit 0, empty stdout, fast,
   failures logged privately.
6. Hook config and docs. The user's Codex config is never edited.

## Evidence about Codex 0.180.0

- Event names and input fields: JSON schemas embedded in the binary.
- Live on Linux with a mock Responses provider: `SubagentStart`,
  `UserPromptSubmit` (with `agent_id`; its `prompt` is the spawn message) and
  `SubagentStop` (`last_assistant_message`) fired; untrusted hooks did not run.
- `agent_id` marks the thread, not the author: typed input in a subagent thread
  fires `UserPromptSubmit` too. In the source, `SubagentStart` runs only for
  new or forked threads, and before the first prompt.
- Windows shell and `commandWindows`: read in the `rust-v0.180.0` source
  (`hooks/src/engine/command_runner.rs`, `core/src/session/mod.rs`). Not run.

## Unknowns

- Behavior on real Windows with Codex (the CI job runs the command in
  PowerShell, not through Codex).
- Whether `multi_agent_v2` delivers the brief through `UserPromptSubmit`; if it
  does not, the board keeps "brief not captured".
- Two early mock runs recorded no `SubagentStart`; cause not found. Ten later
  runs all recorded the three events.
- A rewrite that keeps the same last 256 published bytes in place is not seen.
- Nudge delivery is not built.
