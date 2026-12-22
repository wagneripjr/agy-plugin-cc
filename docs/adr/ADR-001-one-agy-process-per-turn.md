---
id: ADR-001
type: ADR
status: Accepted
title: "ADR-001: One agy process per turn, two legs chosen by mode, never under --sandbox"
description: The plugin spawns one print-mode agy process per turn with no broker, picks the review or task leg by --mode, never runs a task leg under --sandbox, adopts ADR-014's runtime rule and ships a thin forwarding subagent.
date: 2026-10-19
authors:
  - Wagner Ignacio Pinto Junior
tags:
  - runtime
  - delegation
supersedes: null
superseded_by: ADR-003 (decision 5 only)
---
# ADR-001: One agy process per turn, two legs chosen by mode, never under --sandbox

## Status

**Accepted**. These are the hub's shape rulings for hub R-121, recorded at the hub on 2026-10-19,
taken over here so they survive the deletion of the dispatch brief that carried them.

## Context

The plugin makes Antigravity (`agy`) a delegation target beside Codex. The `codex` plugin is the
model and never the base: nothing is forked or copied from it. The operator also ruled that an
agy-native route is preferred where one is better. The hub measured none better than print mode.

The probes were re-measured against `agy` 1.6.2 on 2026-12-22 (originally measured against `agy`
1.4.2 with model family `gemini-4-argon` alongside `codex-plugin-cc` at `0630113`, plugin `codex`
1.0.7, both read 2026-10-19):

- `agy -p <prompt> --output-format stream-json` completes a coding task headless. It emits `init`
  (model, cwd, tools, `permission_mode`), then `step_update` per step, then `result`
  (`conversation_id`, `status`, `response`, `duration_seconds`, `num_turns`, `usage`). Confirmed on
  `agy` 1.6.2; `gemini-4-argon` and `gemini-3.8-flash` are now retired from `agy models` and
  rejected when paired with `--effort`.
- `--conversation <id>` resumes with memory of prior turns, and the same conversation file gains
  steps while `history.jsonl` stays untouched by print-mode runs. Confirmed on `agy` 1.6.2.
- Originally on `agy` 1.4.2, `--mode plan` refused edits; with no `--mode`, or with `accept-edits`
  or `auto`, `init.permission_mode` read `request-review`, and edits, shell commands and an
  outbound `curl` all ran without a prompt. On `agy` 1.6.2, default, `accept-edits`, and `auto`
  still report `init.permission_mode` as `request-review` and default mode still runs edits, shell
  writes, and outbound `curl` without prompting; however `--mode plan` diverged to prompt-level
  `/plan` expansion via `init.expanded_commands` and no longer blocks `edit_file` at the tool or
  harness layer when edits are explicitly requested (tracked under BUG-006).
- Originally on `agy` 1.4.2, `--sandbox` let the agent's edit tool write workspace files, while
  every shell write inside the workspace failed with "operation not permitted", `git` could not
  read `~/.gitconfig`, `npm` could not exec `node`, `/tmp` stayed writable and the network stayed
  open. On `agy` 1.6.2, `--sandbox` reversed: the edit tool and `/tmp` still write, workspace shell
  writes now succeed, `npm` and `node` now execute, reading `~/.gitconfig` directly now succeeds,
  and outbound network is now blocked (`curl` exits `6`); however `git` commands (`git config --global --list`,
  `git add`, `git commit`) still fail with exit `128` (`Operation not permitted`) when
  `~/.gitconfig` includes a file under `~/.config/`.
- Originally on `agy` 1.4.2, the only daemon was Remote Control, a browser-facing session relay,
  with no advertised JSON-RPC app-server and no ACP flag. On `agy` 1.6.2, daemons and protocols
  diverged: `agy acp` (a stdio JSON-RPC server) and `agy server` (a shared local CLI server) now
  exist, while print-mode runs leave `agy server status` reporting `Status: inactive`.
- In `codex-plugin-cc`, the app-server client, the broker and `codex.mjs` make up 1 825 of the 5 341
  lines under `plugins/codex/scripts`, and all of them are Codex-specific.

Decisions 1, 2 and 3 remain in force after the `agy` 1.6.2 re-measurement until an operator ADR
supersedes them.

## Decision

1. **One process per turn, no broker.** agy's primitive is a print-mode process. It ends with a
   `result` event and a conversation id that the next process can resume. Nothing needs to stay
   alive between turns, and there is no protocol to speak to.
2. **Two legs, chosen by mode.** The review leg runs `--mode plan` with a findings schema the plugin
   ships, passed through `--json-schema`. The task leg runs in the default mode. The prompt text
   never decides which leg runs.
3. **A task leg never runs under `--sandbox`.** The measured sandbox blocks the shell from the
   workspace and leaves the network open, which is the inverse of what a build-and-test leg needs.
   A task leg is contained by the working tree it is pointed at and by the task text.
4. **Hub ADR-014's runtime rule is adopted.** Its mandatory scope is the four SDLC repositories.
   This plugin takes on the same rule by this decision: zero-dependency Node, every process started
   as an executable plus an argv array, and never a shell.
5. **A thin forwarding subagent, shaped like the Codex plugin's.** In the 2026-09-29 incident, a
   wrapper model answered a review itself because its forwarding rules were loose. The Codex
   subagent's rules are the measured remedy. The subagent's tool set is the shell alone, and it
   makes exactly one call, to the plugin runtime. *Superseded on 2026-11-03 by ADR-003, which lets
   the subagent wait out a run the runtime's bound backgrounded.*

## Consequences

### Positive

- **POS-001**: No long-lived process to supervise, restart or leak. A job is one child process plus
  its record.
- **POS-002**: Originally measured on `agy` 1.4.2, read-only review was enforced by the engine's
  mode, not by asking nicely in a prompt. Re-measurement on `agy` 1.6.2 (2026-12-22) showed
  `--mode plan` now expands `/plan` as prompt-level guidance and no longer blocks `edit_file` at
  the tool or harness layer when edits are requested (tracked under BUG-006; Decision 2 remains in
  force until an operator ADR supersedes it).
- **POS-003**: Proof of a run lives in agy's own conversation file, which the plugin can check
  against the turn it reports.

### Negative

- **NEG-001**: A task leg has no process-level containment. Pointing it at the wrong tree, or giving
  it a careless task text, can edit, execute and reach the network.
- **NEG-002**: Each turn pays agy's startup cost, because nothing is kept warm.
- **NEG-003**: The plan-mode guarantee held only for as long as agy kept refusing edits in plan
  mode. That was measured on `agy` 1.4.2 (2026-10-19) and was never a contract agy published; on
  `agy` 1.6.2 (2026-12-22) this risk materialized, as `--mode plan` no longer blocks `edit_file` at
  the tool or harness layer when edits are requested (BUG-006).

## Alternatives Considered

### Alternative 1: Port the Codex app-server client and broker

**Description**: Keep a long-lived agy process behind a broker, the way the `codex` plugin keeps
`codex app-server`.

**Rejected because**: at the 2026-10-19 `agy` 1.4.2 measurement, agy advertised no app-server
protocol and the only daemon was Remote Control, a browser relay, so a broker would have been
machinery with nothing to drive. (On `agy` 1.6.2, `agy acp` and `agy server` now exist, while
Decision 1 remains in force until an operator ADR supersedes it.)

### Alternative 2: Bidirectional stream-json (`--print= --input-format stream-json`)

**Description**: Hold one agy process open per conversation and feed it turns on stdin.

**Rejected because**: the input schema was not derived, and `--conversation` already covers
multi-turn work through separate processes.

### Alternative 3: Run every leg under `--sandbox`

**Description**: Use agy's sandbox as the containment for both legs.

**Rejected because**: at the 2026-10-19 `agy` 1.4.2 measurement, it blocked every shell write in
the workspace, so builds, tests and git failed, and it still left the network open, containing the
wrong things. (On `agy` 1.6.2, workspace shell writes now succeed and outbound network is blocked,
while `git` still fails exit `128` on `~/.config/` gitconfig includes; Decision 3 remains in force
until an operator ADR supersedes it.)

### Alternative 4: Fork the `codex` plugin

**Description**: Copy `codex-plugin-cc` and swap the engine.

**Rejected because**: the operator ruled that the Codex plugin is a model, never a base. The
engine-specific core (2 075 lines with the broker lifecycle) has no agy counterpart.

## Implementation Notes

The engine-neutral shapes in the model repository are job control, tracked jobs, state, render and
git review-target selection. They are worth re-deriving, but not copying.

## References

- hub R-121 (roadmap item), hub ADR-014 (runtime rule), hub ADR-011 (tools are not SDLC machinery)
- FR-001
