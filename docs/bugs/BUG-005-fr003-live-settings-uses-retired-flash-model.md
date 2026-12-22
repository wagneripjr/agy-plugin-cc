---
id: BUG-005
type: Bug
status: FIXED
title: FR-003's live acceptance check pins retired gemini-3.8-flash, which agy 1.6.2 rejects with --effort
description: ci/lib/fr003-driver-contract.mjs pins LIVE_SETTINGS to gemini-3.8-flash at effort low, which agy 1.6.2 no longer lists and rejects with exit 1, breaking FR-003's @live scenario and the aggregate suite.
home: FR-003
requirements: [FR-003]
specs: [ci/test-fr003-acceptance.mjs]
adrs: [ADR-001]
---
# BUG-005: FR-003's live acceptance check pins retired gemini-3.8-flash, which agy 1.6.2 rejects with --effort

**Status**: FIXED
**Severity**: Medium
**Found**: 2026-12-22
**Version/build**: b0a2f79 (plugin 0.5.0); agy 1.6.2

## Symptoms

`ci/lib/fr003-driver-contract.mjs:69` sets `LIVE_SETTINGS` to `{ model: 'gemini-3.8-flash', effort: 'low' }`.
On `agy` 1.6.2, `agy models` no longer lists `gemini-3.8-flash`, and invoking `agy` with
`--model gemini-3.8-flash --effort low` exits `1` immediately with an invalid-model error, so
FR-003's `@live` scenario and `ci/run-all.mjs` cannot pass on the installed engine.

## Reproduction

1. Run `agy --version` and `agy models`. Observe `1.6.2` and that `gemini-3.8-flash` is absent from
   the model listing.
2. Run `agy --print "Reply OK only." --output-format stream-json --model gemini-3.8-flash --effort low --mode plan`.
   Observe exit `1` and `error: invalid model selection (--model "gemini-3.8-flash" --effort "low"): --effort is not supported for model "gemini-3.8-flash"`.
3. Inspect `LIVE_SETTINGS` in `ci/lib/fr003-driver-contract.mjs:69`. It still names
   `gemini-3.8-flash` and `low`.

## Expected vs Observed

- **Expected**: `LIVE_SETTINGS` in `ci/lib/fr003-driver-contract.mjs:69` names a current Gemini
  model that the installed `agy` accepts with `--effort low` (for example `gemini-4-hydrogen`), so
  `ci/test-fr003-acceptance.mjs` passes on `agy` 1.6.2.
- **Observed**: `LIVE_SETTINGS` still names `gemini-3.8-flash`, which `agy` 1.6.2 rejects before
  reaching `init`.

## Root Cause

`agy` 1.6.2 retired `gemini-3.8-flash` from the supported `--effort` models while FR-003's driver
contract kept the `1.4.12`-era model id hard-coded in `LIVE_SETTINGS`.

## Impact

FR-003's `@live` acceptance scenario and the aggregate runner `ci/run-all.mjs` fail on `agy` 1.6.2.
Raised as a `scope-changing` finding during the round-1 BUG-002 spec review.

## Evidence

`.agentic-sdlc/reports/BUG-002-review-verdict.md` (the `scope-changing` finding); `agy --version`
→ `1.6.2` and `agy --model gemini-3.8-flash --effort low` exit `1`, measured 2026-12-22.

Resolution (2026-12-22, 4a commit 9def671, approved at 90c010c): `ci/lib/fr003-driver-contract.mjs:69`
now sets LIVE_SETTINGS to { model: 'gemini-4-hydrogen', effort: 'low' }. Separately,
`ci/test-fr003-acceptance.mjs:3` now carries // sdlc-proves: BUG-005. On 90c010c, the recorded 4b
scoped run (`SDLC_TEST_REQS="BUG-005" node ci/test-fr003-acceptance.mjs`, 2026-12-22) returned
`=== RESULTS: 47 passed, 0 failed, 0 errored ===` in 36s, including the `@live` scenario passing on
installed `agy` 1.6.2 with `gemini-4-hydrogen` at effort `low`.
