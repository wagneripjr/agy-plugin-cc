---
id: BUG-004
type: Bug
status: OPEN
title: A succeeded task job stores an empty response even when agy reports thousands of output tokens for the turn
description: A task job whose result carries status SUCCESS and an empty response string succeeds with an empty stored response even when agy reported thousands of output tokens for the turn, while resuming the same job returns the answer.
home: FR-001
requirements: [FR-001, FR-003]
adrs: [ADR-001]
---
# BUG-004: A succeeded task job stores an empty response even when agy reports thousands of output tokens for the turn

**Status**: OPEN
**Severity**: High
**Found**: 2026-12-22
**Version/build**: b0a2f79 (plugin 0.5.0); agy 1.6.2

## Symptoms

A delegated task job ended `succeeded` and recorded thousands of `output_tokens` in its turn usage,
yet its stored `response` was an empty string (`""`), so reading the job's result returned no answer
body. Delegating a follow-up with `--resume` against that same job returned the answer.

## Reproduction

Run the following synthetic reproduction against `plugins/agy/scripts/agy-companion.mjs` at
`b0a2f79`, using an isolated temporary workspace outside the repository, an isolated job-store
directory set via `CLAUDE_PLUGIN_DATA`, and a stand-in `agy` executable placed ahead of the real
binary on `PATH`:

1. Have the stand-in `agy`, on a fresh invocation (no `--conversation` flag), print three NDJSON
   lines on stdout and exit `0`:
   - an `init` event confirming the requested model (`gemini-4-carbon`) and a synthetic conversation
     marker;
   - a `step_update` event with `step_type: "agent_response"`, `state: "DONE"`, a non-empty
     `text_delta`, and `usage` reporting `input_tokens: 12000`, `output_tokens: 4200`,
     `thinking_tokens: 600`, `cache_read_tokens: 0`, `total_tokens: 16200`;
   - a `result` event with `status: "SUCCESS"`, `response: ""`, `num_turns: 1`, and the same
     `usage` object.
2. Have the stand-in `agy`, on a resumed invocation (`--conversation` present), emit `init`, a
   `step_update` for the follow-up call, and a `result` event with `status: "SUCCESS"` and a
   non-empty `response` carrying the answer, then exit `0`.
3. Run `node plugins/agy/scripts/agy-companion.mjs task --json "Perform synthetic task"` in the
   temporary workspace. Observe `state: "succeeded"`, `reason: null`,
   `usage.turn.output_tokens: 4200`, and `response: ""`.
4. Read the plain-text result with `node plugins/agy/scripts/agy-companion.mjs result` (passing
   the job id from step 3). Observe the header printing `succeeded` and `output_tokens 4200`,
   followed only by blank lines and no answer text.
5. Run `node plugins/agy/scripts/agy-companion.mjs task --resume <first-job> --json "Return your answer"`.
   Observe `state: "succeeded"` and `response` carrying the non-empty answer text.

## Expected vs Observed

- **Expected**: a task leg returns the engine's answer (FR-001 contract 3), or does not silently
  report `succeeded` with an empty stored response when the engine reported thousands of output
  tokens for the turn. (The exact remedy — failing on an empty task response, falling back to
  streamed `agent_response` text deltas, or inspecting the conversation record — is to be decided
  before delivery.)
- **Observed**: `observe` in `plugins/agy/scripts/lib/engine.mjs:57-70` inspects only
  `step.usage` on `step_update` events and checks only `run.result.status !== 'SUCCESS'` on
  `result` events; it ignores `text_delta` and never validates `run.result.response`. `finalize` in
  `plugins/agy/scripts/lib/engine.mjs:81` assigns `run.result.response ?? null`, storing `""`
  under `state: "succeeded"`, and `renderJob` in `plugins/agy/scripts/lib/render.mjs:66` appends
  that empty string as a blank body.

## Root Cause

`plugins/agy/scripts/lib/engine.mjs:63-87` treats any `result` event with `status === 'SUCCESS'`
and exit code `0` as a succeeded task and copies `run.result.response` verbatim without checking
whether `response` is empty or recovering streamed `agent_response` text when `agy` emits an empty
`result.response` after a multi-token turn. The upstream condition under which `agy` emits
`result.response: ""` alongside nonzero `output_tokens` is not yet isolated.

## Impact

Callers delegating tasks through plugin `0.5.0` receive a `succeeded` job whose result body is
empty even though the model spent thousands of output tokens producing work. The caller must issue
an extra `--resume` turn to retrieve the answer, wasting tokens and breaking non-interactive
automation that trusts `state: "succeeded"` to carry a response.

## Evidence

Measured on 2026-12-22 from a hub delegation on plugin `0.5.0` (a succeeded task job stored an
empty `response` with thousands of reported `output_tokens`, and resuming the job returned the
answer); reproduced synthetically against `plugins/agy/scripts/agy-companion.mjs` at `b0a2f79` on
2026-12-22 (`state: "succeeded"`, `response: ""`, `usage.turn.output_tokens: 4200` on turn 1;
non-empty `response` returned on `--resume`).
