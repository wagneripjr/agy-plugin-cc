---
id: BUG-003
type: Bug
status: OPEN
title: The acceptance runner cannot run one slice's scenarios, so every slice run executes the whole suite
description: ci/lib/feature-runner.mjs has no sdlc-scenario marker selection, so a slice's RED and GREEN run every scenario of the item and each implementing transition records an implementing:slice-selection finding.
home: FR-001
requirements: [FR-001]
---
# BUG-003: The acceptance runner cannot run one slice's scenarios, so every slice run executes the whole suite

**Status**: OPEN
**Severity**: Low
**Found**: 2026-11-11
**Version/build**: c8c098b (plugin 0.4.0)

## Symptoms

A slice worker is meant to run only its own slice's scenarios for its RED and its GREEN. This
repository's suites run through `ci/lib/feature-runner.mjs`, which expands every scenario and
outline row of a feature and runs them all. No spec file carries an `sdlc-scenario:` marker, and
the runner reads none. The `implementing` transition therefore records
`implementing:slice-selection` on every item. FR-004 merged with it, and FR-005's plan carries it.

## Reproduction

1. Read `ci/lib/feature-runner.mjs` around line 110. It expands every scenario and every example row,
   and no selection input is read.
2. Run `SDLC_TEST_SLICE=1 SDLC_TEST_REQS="FR-005" node ci/test-fr005-acceptance.mjs`. All 17 rows
   run (measured at c8c098b from the run's `=== RESULTS: 10 passed, 7 failed` banner), not the one
   slice 1 names.

## Expected vs Observed

- **Expected**: a slice run executes only the scenarios its plan slice names.
- **Observed**: every run executes the item's whole suite.

## Root Cause

The shared runner has no scenario-selection mechanism. Every suite in `ci/` is built on it.

## Impact

Multi-slice items cannot get a per-slice RED or GREEN. The whole suite stands in for each slice,
so the RED of a slice that has not started yet shows inside an earlier slice's run. Single-slice
items are unaffected in substance. Raised by the FR-005 plan review, round 1.

## Evidence

`.agentic-sdlc/reports/FR-005-plan-verdict.md` (the scope-changing finding); ledger row 240
(FR-004's `implementing:slice-selection` finding).
