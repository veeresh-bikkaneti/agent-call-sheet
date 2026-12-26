---
description: Open a live board of this session's subagents in your browser
allowed-tools: Bash(node:*)
disable-model-invocation: true
---
!`node "${CLAUDE_PLUGIN_ROOT}/hooks/board.mjs" "${CLAUDE_PLUGIN_DATA}" "${CLAUDE_SESSION_ID}"`

Repeat the lines above to the user exactly, link included, and do nothing else.
