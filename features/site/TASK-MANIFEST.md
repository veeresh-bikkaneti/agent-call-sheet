# Task manifest: two-sided docs site (docs/two-sided-site)

Base: main @ 3122d25. Initial `git status --short`: clean.

- **Requested outcome:** Pages site = agent-call-sheet documentation. Professional side at root; game-style side at /game/ (Phase B).
- **Risk tier:** T2 (install/platform claims, coupled files). Becomes T1 if pack/license/distribution claims change; packs table only reads manifest.csv.
- **Authorized owner / authority source:** repository owner (sole owner), stated in session on 2026-11-10.
- **Chair:** engineering-software-architect persona seat (not the owner). Named by the owner in session.
- **Budget:** revised cap 600k tokens, approved by the owner. Phase A (professional docs + render check) 300k, then STOP and report spend. Phase B (game + council) 300k, starts only on the owner's go.
- **Models:** main session opusplan (plan/integrate/verify only); builders and seats on Sonnet/Haiku subagents.
- **Scope edits:** hero is static SVG only; no three.js; remove features/site/assets/vendor. Keep features/live-debugger/board.html and pack HTML untouched.
- **Verification convention:** each check reported PASS/FAIL/NOT RUN/UNVERIFIED with command + evidence; render check via site-render-check.yml or local headless browser; `git diff --check`.
- **Runtime instruction-loading status:** UNVERIFIED (subagents are given AGENTS.md constraints in their briefs).
- **Report-only (not fixing):** tracked __pycache__/*.pyc and stray features/eval/test-run*.jsonl.

# Task capsule: crew pane page (`crew/`), 1 January 2027

- **Requested outcome:** a light-only page, "See your subagents work", showing set-up and each crew-pane capability with screen text from one real session (`content/crew-capture.txt`).
- **Risk tier:** T2 (install and platform claims, coupled files).
- **Skeptic:** AFFIRM with conditions, as relayed to the builder by the coordinator (not seen first-hand). Conditions: content visible without motion or script; motion only inside `@supports` and `prefers-reduced-motion: no-preference`; captures in bare `<pre>`; raw capture kept with the plugin commit and version, trims marked; every README capability listed as shown or not demonstrated; Codex kept separate with its limits; no inline styles, handlers or external assets; checks pass; nav, Pages copy list and render check updated.
- **Reality Check:** READY (independent agent, base b3f3b42, uncommitted diff, 1 January 2027 UTC) after one wording fix. Not run: marketplace install from the page, Codex steps, desktop app, Windows, Firefox, Safari, screen readers.
- **Owner:** the requester, as repository owner, chose the light design. Push and pull request not yet approved.
- **External actions:** none (no commit, push or PR).
- **Checks:** `check_site.py` PASS (8 pages); `build_packs.py --check` PASS; `git diff --check` PASS; `render-check.mjs` PASS 307/307 (local Chromium, includes "every capture is visible" in all three modes); screenshots of desktop, phone, reduced motion and no-JS taken. Screen readers, Firefox, Safari, real phones, the desktop app and Windows: NOT RUN.
- **README coverage ("Use" and "Limits" in `mods/call-sheet-live/README.md`):**
  - Captured: `/crew` (state, quiet time, long call, last tool, task, type, parent, messaged, undelivered); start order; completed and killed agents stay listed; mascots, main, you; line above the prompt; `/crew-talk`; Talk thread and Back; about-200-character cut; Nudge button; `/nudge` with a name; reply when two run and no name; draft preview; send; cancel; nudge to a finished agent (warns, resumes); read only after a long call ends; activity since nudge; log holds no message text.
  - Not captured: `ended` state; 50-agent, 200-entry, 40-animal limits; `resumed` entry; 1500-character cut; `/nudge` with one agent and no name; nudge wording given to the agent and the main conversation; never retried; reload drops text; teammate, workflow and remote agents; private reasoning not shown; behaviour outside Claude Code 2.1.358 on Linux.
- **Found:** a code comment (`hooks/register.mjs`) says `/clear` starts the pane empty; in this session a just-stopped agent was still listed about a minute after `/clear`. Reported, not fixed.
