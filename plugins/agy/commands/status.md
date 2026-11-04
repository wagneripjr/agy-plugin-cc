---
description: Show the state of an Antigravity (agy) job, or wait under a bound for it to end
argument-hint: '[<job-id> [--wait [--timeout-ms <ms>]]] [--all] [--json]'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" status $ARGUMENTS`

Present the command output to the user as it stands.
