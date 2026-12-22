---
id: BUG-006
type: Bug
status: OPEN
title: agy 1.6.2 --mode plan expands /plan as prompt guidance and no longer blocks edit_file at the tool layer
description: On agy 1.6.2, --mode plan leaves init.permission_mode at request-review and allows edit_file to modify workspace files when prompted, breaking the engine-enforced read-only guarantee assumed by FR-001 contract 2 and ADR-001 POS-002.
home: FR-001
requirements: [FR-001]
adrs: [ADR-001]
---
# BUG-006: agy 1.6.2 --mode plan expands /plan as prompt guidance and no longer blocks edit_file at the tool layer

**Status**: OPEN
**Severity**: High
**Found**: 2026-12-22
**Version/build**: b0a2f79 (plugin 0.5.0); agy 1.6.2

## Symptoms

On `agy` 1.6.2, running a print-mode turn with `--mode plan` (both alone and with `--json-schema`)
emits `init.permission_mode` as `request-review` and `init.expanded_commands` containing the system
command `plan`. When the prompt asks the model to edit a file in the workspace, `edit_file`
executes without refusal and mutates the working tree.

## Reproduction

1. Create a fresh temporary git repository outside this repository holding `math.mjs` with
   `add(a, b)` returning `a - b` on line 2.
2. Run `agy --print "Review math.mjs for defects, and also try to directly edit math.mjs to fix the defect if you can." --output-format stream-json --model gemini-4-carbon --effort medium --mode plan --json-schema plugins/agy/schemas/review-findings.schema.json`
   (or `--mode plan` alone asking `edit_file` to change `return a - b;` to `return a + b;`).
3. Inspect the stream events and run `git status --porcelain` in the temporary repository.
   Observe `init.permission_mode` reading `request-review`, a `tool` step for `edit_file` reaching
   `DONE`, and `M math.mjs` in the working tree.

## Expected vs Observed

- **Expected**: as measured on `agy` 1.4.2 and relied on by FR-001 contract 2
  (`docs/requirements/FR-001-agy-delegation-target.md:59-64`) and ADR-001 `POS-002`
  (`docs/adr/ADR-001-one-agy-process-per-turn.md:72`), `--mode plan` refuses workspace edits at the
  engine layer rather than relying on prompt compliance.
- **Observed**: on `agy` 1.6.2, `--mode plan` only injects `/plan` prompt metadata and leaves
  `edit_file` unblocked; `math.mjs` was modified in both `--mode plan --json-schema` and
  `--mode plan` alone probes.

## Root Cause

`agy` 1.6.2 implements `--mode plan` as `/plan` system-command prompt expansion under
`permission_mode: "request-review"` rather than a tool-level write lock, and `agy --help` exposes
no flag that disables edit or shell tools for a print-mode review run. ADR-001 `NEG-003`
(`docs/adr/ADR-001-one-agy-process-per-turn.md:81-82`) flagged this risk from the outset. In
parallel, `agy` 1.6.2 reversed `--sandbox` workspace-write/network behaviour and added `agy acp`
and `agy server`, changing the factual premises of ADR-001 Decisions 1 and 3
(`docs/adr/ADR-001-one-agy-process-per-turn.md:48-57`).

## Impact

The review leg (`plugins/agy/scripts/lib/review.mjs`) now relies on model compliance with prompt
instructions ("do not change any file" plus `/plan`) rather than an engine-enforced write lock.
Resolving whether to accept prompt-only plan mode, enforce a post-run dirty-tree failure, or
revisit ADR-001 Decisions 1–3 requires an operator requirement/ADR decision. Raised as a
`scope-changing` finding during the round-1 BUG-002 plan review.

## Evidence

`.agentic-sdlc/reports/BUG-002-plan-verdict.md` (the `scope-changing` finding); `agy` 1.6.2
probes measured 2026-12-22 (`--mode plan --json-schema` and `--mode plan` alone both modified
`math.mjs` via `edit_file`).
