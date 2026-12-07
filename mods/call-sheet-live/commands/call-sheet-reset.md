---
description: Archive crew-run.jsonl so the next run starts clean
allowed-tools: Bash(node:*)
---
!`node "${CLAUDE_PLUGIN_ROOT}/hooks/reset.mjs"`

Report the line above to the user verbatim.
