---
id: BUG-002
type: Bug
status: FIXED
title: FR-001's and ADR-001's agy probes were not re-run after agy moved from 1.4.2 to 1.5.6
description: FR-001 and ADR-001 require their probes to be re-run when agy --version moves, but the installed engine reached 1.5.6 with the anchors still at 1.4.2, so the frozen interfaces are unverified on the engine every run uses.
home: FR-001
requirements: [FR-001]
specs: [ci/features/FR-001-agy-delegation.feature, ci/test-fr001-acceptance.mjs, ci/test-fr001-static.mjs]
adrs: [ADR-001]
---
# BUG-002: FR-001's and ADR-001's agy probes were not re-run after agy moved from 1.4.2 to 1.5.6

**Status**: FIXED
**Severity**: Low
**Found**: 2026-11-11
**Version/build**: af7139b (plugin 0.4.0); agy 1.5.6

## Symptoms

FR-001 ("Frozen at two anchors") and ADR-001 record their probes against `agy` 1.4.2. They say
that if `agy --version` has moved, the probes must be re-run before anyone builds on them. The
installed engine reads 1.5.6. FR-003 measured its own interfaces on 1.4.12, but nobody has re-run
FR-001's frozen-interface probes or ADR-001's probes since 1.4.2.

## Reproduction

1. Run `agy --version`. It reports `1.5.6`.
2. Read `docs/requirements/FR-001-agy-delegation-target.md` under "Frozen at two anchors" and
   "Frozen interfaces", and the probe list in `docs/adr/ADR-001-one-agy-process-per-turn.md`.
   Both are anchored at 1.4.2, and no later re-measurement is recorded.

## Expected vs Observed

- **Expected**: when the engine moves, its probes are re-run and the anchors are updated, or each
  divergence is recorded.
- **Observed**: the anchors still read 1.4.2 while every run uses 1.5.6.

## Root Cause

The obligation fires on an engine upgrade, outside any delivery, and nothing checks the anchor
against `agy --version`.

## Impact

The frozen interfaces (the plan-mode write refusal, the conversation file layout, the user-input
step type, the sandbox's behaviour, `init` not reporting the effort) are unverified on 1.5.6. The
FR-001 to FR-004 acceptance suites exercise most of them on the installed engine. The ADR-001
sandbox probe is not exercised. Raised by the FR-005 requirement review (round 1), which found
the anchor stale while FR-005 re-measured only its own interfaces on 1.5.6.

## Evidence

`.agentic-sdlc/reports/FR-005-requirement-verdict.md` (the scope-changing finding);
`agy --version` → `1.5.6`, measured 2026-11-11.

Re-measured on 2026-12-22 against `agy` 1.6.2 (`agy --version` → `1.6.2`):

- **Confirmed**: print-mode task execution (`--output-format stream-json` emitting `init`,
  `step_update`, and `result` with `result.status` reading `SUCCESS`), `--conversation <id>` resume
  appending to SQLite `~/.gemini/antigravity-cli/conversations/<conversation_id>.db` (`steps` keyed
  by `idx`, user-input `step_type` 14 with readable prompt text in `step_payload`, `history.jsonl`
  untouched), `init` omitting effort, `agy models` / `agy plugin list` / `agy mcp list`, default /
  `accept-edits` / `auto` reporting `init.permission_mode` as `request-review` and running edits,
  shell writes, and outbound `curl` without prompting, FR-003 cumulative `result.usage` and per-call
  `agent_response` `DONE` sums (with `total_tokens === input_tokens + output_tokens` confirmed even
  when `thinking_tokens > 0`), and `gemini-4-carbon` at `medium` and `low` effort.
- **Divergences**:
  - `--mode plan` now expands `/plan` via `init.expanded_commands` (`[{ name: "plan", type: "system" }]`)
    as prompt-level guidance and no longer blocks `edit_file` at the tool or harness layer when
    edits are explicitly requested, both with and without `--json-schema` (normal read-only review
    prompts still leave the tree unchanged; tracked under BUG-006).
  - Schema-constrained invocations emit `init.json_schema` and `result.json_schema`, end with a
    `finish` tool step, report `result.num_turns` as `1` (originally `2` on 1.4.2), and write one
    user-input step (`idx` 0) instead of two.
  - `--sandbox` reversed on workspace shell writes, `npm`/`node` execution, direct `~/.gitconfig`
    reads, and outbound network blocking (`curl` exits `6`), while `git` commands (`git config --global --list`,
    `git add`, `git commit`) still fail exit `128` (`Operation not permitted`) when `~/.gitconfig`
    includes a file under `~/.config/`.
  - `agy acp` (stdio JSON-RPC server), `agy server` (shared local CLI server; print-mode runs leave
    `agy server status` reporting `Status: inactive`), and account subcommands (`login`, `logout`,
    `usage`) were added.
  - `gemini-4-argon` and `gemini-3.8-flash` were removed from `agy models` and exit `1` when paired
    with `--effort` (FR-003's live check is tracked under BUG-005); `agy models` currently lists
    `gemini-4-neon`, `gemini-4-carbon`, `gemini-helium`, `gemini-4-hydrogen`, and
    `gemini-pro-orchestrator` / `gemini-pro-orchestrator-neon`.
