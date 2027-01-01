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

# Task capsule: home page rebuild, 1 January 2027

- **Requested outcome:** rebuild `features/site/index.html` so a first-time visitor learns in about 10 seconds what the repo is for. Show only what this run verified. Layout, copy and motion follow the owner-approved mockup (artifact 0f21d3bb, version 1798821280-a18a).
- **Reading selected:** home page only; other pages unchanged. Nav is the mockup's in-page anchors; links to existing pages (not Walkthrough) go in the footer so they stay reachable.
- **Risk tier:** T1, because third-party font files are added to the repo and deployed site (broader redistribution). Otherwise T2.
- **Done:** `check_site.py`, `build_packs.py --check`, `build_home.py --check`, `test_home.py`, `render-check.mjs` and the CI test list pass; browser check at desktop and phone width; independent Reality Check READY.
- **Files:** `index.html`, `assets/home.css`, `assets/home.js`, `assets/fonts/*` (woff2, OFL texts, SOURCES.md), `content/home.json`, `content/home-crew-capture.txt`, `content/home-outputs/*.log`, `tools/build_home.py`, `tools/test_home.py`, `NOTICE` (font attribution), `.github/workflows/pages.yml` (one drift-check line).
- **Design:** `build_home.py` reads the repo and saved logs, writes `home.json`, and renders static HTML from it (data, component, shell functions). JavaScript only enhances (tabs, replay, board, copy); all content is readable without it. Rejected: client-side JSON fetch (blank without script); a framework (no need).
- **Fonts:** Fraunces, Bricolage Grotesque, JetBrains Mono, latin subsets as served by Google Fonts, unmodified by us, each with its OFL 1.1 text, source URL and SHA-256 in `SOURCES.md`. Rejected: a Google Fonts `<link>` (fails `check_site.py`, outside the CSP); system fonts (owner bans them).
- **Mascot panel:** included. This run installed the plugin (0.6.1) and `/crew`, `/nudge`, `/nudge send` and `/crew-talk` showed output. No mascots on sample-run agents.
- **Owner / authority:** repository owner, by the build prompt pasted in this session. **Chair:** architect seat (delegate named by the owner: "the architect seat makes every decision").
- **Ownership:** coordinator integrates; builder writes the files above; fact-finders, council seats, verifier and checker do not edit the repo.
- **Verification:** each check PASS/FAIL/NOT RUN/UNVERIFIED with a log under the session scratchpad.
- **Runtime instruction loading:** coordinator has AGENTS.md; subagents get constraints in briefs (loading UNVERIFIED).
- **Budget:** cap 600k tokens including subagents (estimate 400k), stated under the owner's prompt ("state a token cap... stop and ask only if you would pass the cap"). This is above the AGENTS.md 15k default and there is no second owner to approve it: recorded as a deviation for the owner.
- **External actions (owner's prompt):** push branch `veer-c/focused-mccarthy-ap8zk8`, one PR, merge it, delete the branch, all only on READY. The merge deploys Pages.
- **Risks:** deploy is automatic on merge; font files are binaries; plugin pane text is from one run on Linux.
- **Status, 1 January 2027: BUDGET EXCEEDED, NOT READY.** T1 plan review did not pass (2 of 4 seats; the Chair approved). The page is not implemented in the repo. Waiting for the owner on a revised cap.

## Home page rebuild: revision 2 (after plan review round 1)

- **Budget:** the owner answered the request for 350k more tokens with "continue and complete". Revised cap: 950k.
- **Round 1:** Chair APPROVE; seats A NO, B NO, C YES (conditions), D YES. 2 of 4, not passed.
- **Changes:** (A) keyboard-reach, focus-visible and reduced-motion checks for the home page in `render-check.mjs`, now part of Done. (B) specific source patterns; each limits row has a sourced claim; the facts table quotes the matched text; `test_home.py` re-runs the installs and runs in `pages.yml`. (C) vote counts distinct files; `SOURCES.md` and the NOTICE paragraph added. (Chair) hero says "for AI agents"; the capture note says the folder path is replaced.
- **Known limit:** a claim's wording against its quoted source is checked by the independent reviewer, not by a script.
- **Round 2 (gate PASSED):** Chair APPROVE. Seat A YES, seat B NO, seat C YES (round 1, conditions met), seat D YES (round 1): 3 of 4. **Recorded dissent, seat B:** claim wording is not machine-checked against its source; the two weak patterns it named were then tightened.
- **Also touched:** `.gitattributes` (fonts `-text`, so the recorded hashes hold on Windows).
- **Reality Check 1 (independent, on efe7494): NEEDS WORK.** Chat autoplay hid messages and could not be paused; two easings were not the required curve; Python 3.11 syntax error. All three fixed in the next commit. Re-check NOT RUN.
- **Reality Check 2 (independent, on 4f3644a): READY.** Limitations: under reduced motion the Replay button is visible but does nothing; render check read from its log, not re-run; Pages workflow not run. The owner approved the re-check and said to merge if READY.
