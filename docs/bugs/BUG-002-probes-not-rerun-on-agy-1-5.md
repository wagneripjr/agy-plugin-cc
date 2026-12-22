---
id: BUG-002
type: Bug
status: OPEN
title: FR-001's and ADR-001's agy probes were not re-run after agy moved from 1.4.2 to 1.5.6
description: FR-001 and ADR-001 require their probes to be re-run when agy --version moves, but the installed engine reached 1.5.6 with the anchors still at 1.4.2, so the frozen interfaces are unverified on the engine every run uses.
home: FR-001
requirements: [FR-001]
specs: [ci/features/FR-001-agy-delegation.feature, ci/test-fr001-acceptance.mjs, ci/test-fr001-static.mjs]
adrs: [ADR-001]
---
# BUG-002: FR-001's and ADR-001's agy probes were not re-run after agy moved from 1.4.2 to 1.5.6

**Status**: OPEN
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
