---
id: FR-003
type: Requirement
status: Draft
title: "FR-003: A delegated agy run keeps the token usage its turn reported"
description: Every job records, per category and under agy's own names, the tokens its own turn spent, with the conversation id, turn, model and effort, readable after the run; a run whose result carried no usage reads as unreported, never zero.
derives-from: [hub:R-131]
adrs: [ADR-001]
specs: []
---
# FR-003: A delegated agy run keeps the token usage its turn reported

**Raised**: 2026-10-31

A job records how it ran and what it answered, but not what it cost. agy reports token usage in
every run's `result` event, and the plugin drops it. The hub can't record an item's effort beside
its defects (hub R-131) while the cost of a delegated agy run is lost when its process ends.

## Source

Hub R-131, at hub commit `d8234c9`, graduates one requirement to this repository. A delegated `agy`
run leaves its reported usage where the engine can read it: every category the run's result
reported, with its conversation id, model and effort, kept with the job record and readable after
the run. A run whose result carried no usage is recorded as such. The operator's ruling in R-131 is
that effort is read in tokens, as exact counts. A category a harness does not report is absent,
never zero. Counts from different models are never summed.

ADR-001 frames it: one print-mode process per turn, and multi-turn work resumes with
`--conversation <id>`. A conversation therefore spans several jobs. That is why the scope of agy's
figures decides what one job may record.

The engine-side reader is `agentic-sdlc` FR-163, R-131's second leg, Draft at `b457cca9`. It
keys a delegated run on the job id it receives when it delegates, and it records the tie to its
item itself. It reads only the runtime's documented `--json` output, never the job store's files.
It requires the run's own usage apart from any running total, the confirmed model, and an explicit
unreported marker. It accepts effort as requested, and it keeps agy's category names and meanings,
never mapping them onto another harness's.

## Frozen interfaces

These are agy's interfaces, measured here on 2026-10-31 against `agy` 1.4.12 (`gemini-4-argon`,
`--effort low`, `--mode plan`, `--output-format stream-json`). The run was one fresh turn of three
model calls, followed by one turn resumed with `--conversation`. An implementation re-checks them if
the engine moves.

- `result.usage` carries `input_tokens`, `output_tokens`, `thinking_tokens`, `cache_read_tokens`
  and `total_tokens`.
- **`result.usage` is cumulative over the conversation, not per turn.** Every category of the
  resumed turn's `result.usage` equals the first turn's figure plus the resumed turn's own call:
  input 21 770 + 2 341 = 24 111, cache read 30 651 + 16 327 = 46 978. `result.num_turns` (1, then 2)
  and `result.duration_seconds` (16.7, then 48.1) are conversation-scoped too.
- A `step_update` carries `usage` only on an `agent_response` step whose state is `DONE`, and that
  figure is the one model call's own. On the fresh turn, the three calls summed to `result.usage` in
  every category.
- `total_tokens` equals `input_tokens + output_tokens` in every event observed. It leaves out
  `cache_read_tokens`, and on later calls `cache_read_tokens` exceeds `input_tokens`. Whether
  `thinking_tokens` counts toward `total_tokens` is unverified: every probe call reported 0 thinking
  tokens.
- `init` reports the model. It does not report the effort (FR-001).

## Contract

1. **A job keeps its own turn's usage.** A job whose run reached a `result` event that carried
   `usage` records, for each category agy reported, the tokens that job's own turn spent. Each
   category keeps agy's name and agy's count, unconverted. Summing this figure over every job of one
   conversation never counts a turn twice. A category agy did not report is absent from the record,
   never 0.
2. **The engine's own figure is kept as reported.** Beside the turn's figure, the job keeps
   `result.usage` exactly as agy printed it, labelled as covering the whole conversation up to and
   including this turn.
3. **The usage names its context.** The usage record carries the conversation id, the job's turn
   within that conversation, the model `init` confirmed, and the effort. The effort is recorded as
   requested and is marked unconfirmed, as FR-001 contract 1 already does for the job.
4. **No usage is recorded as unreported.** A job carries usage `unreported` when its run reached no
   `result` event, when the `result` carried no `usage`, or when the turn's own figure cannot be
   established from what agy reported. A reason accompanies each case. Unreported is never written
   as zeros. A job recorded before this requirement reads as unreported. When the turn's own figure
   is unreported but the conversation's figure arrived, the conversation's figure is still kept.
5. **The plugin computes no total.** No figure the plugin records or prints adds categories
   together, adds counts from different models, or converts tokens to money. agy's own total
   category appears only where agy reported it, under agy's name.
6. **Readable after the run.** `result <job-id> --json` and `status --json` carry the job's usage
   record whatever the job's state. The plain-text `result` shows the turn's usage per category, or
   says unreported. Reading changes no record. Reading needs neither agy nor the engine process, so
   it works after the engine has exited, after the session that started the job has ended, and for a
   background job.
7. **Failed and cancelled runs keep what they reported.** A job that failed after a `result` event
   carrying `usage` keeps that usage, as it would on success. That covers a non-`SUCCESS` status, a
   schema violation, and a nonzero exit after `SUCCESS`. A cancelled job, or a failed one that ended
   before its `result` event, is unreported.
8. **No prompt text.** The usage record carries no part of the prompt or the response, so FR-001's
   rule that the job store holds no prompt text still stands.
9. **The delegating side gets the job id.** Every report a delegation returns names the job id. That
   holds in the foreground and the background, in plain text and in `--json`, and whether the job
   succeeded, failed or was cancelled. The job id is the only key a reader needs to read this
   job's usage later.
10. **The read surface is the documented `--json` output.** Contract 6's usage fields are documented
    as part of the `result --json` and `status --json` shape. The job store's location and layout
    stay private to the plugin and are not part of this contract.

## Acceptance

Checks run against the stand-in engine. A live-engine check uses a Gemini model only, never a Claude
model, and is marked live.

- **Fresh turn.** A task leg and a review leg each succeed, and each stand-in emits a `result` with
  all five categories. Each job's `--json` usage holds those five values under agy's names as its
  turn figure, the same values as its conversation figure, the conversation id, turn 1, the
  confirmed model, and the requested effort marked unconfirmed.
- **Resumed turn is not double-counted.** A stand-in conversation runs three turns as three jobs, and
  its `result.usage` grows cumulatively. The sum of the three jobs' turn figures, per category,
  equals the third job's conversation figure. The second and third jobs' turn figures differ from
  their conversation figures.
- **Absent category.** A stand-in `result` that omits the thinking category yields a record with no
  thinking category, not one set to 0.
- **Unreported.** Each of these yields usage `unreported` with a distinct reason and no zeros: a run
  whose engine never started, a run that exited without `result`, a `result` without `usage`, a
  cancelled run, and a model-mismatch run ended before `result`. A job record written by the
  previous released version, which has no usage field, reads as unreported through both
  `result --json` and `status --json`.
- **Failed with usage.** A `result` with a non-`SUCCESS` status and `usage`, and a review whose output
  violates the schema, each keep their usage.
- **No total.** Across every check above, no printed or recorded figure differs from a value the
  stand-in emitted, except a turn figure derived for a resumed turn.
- **Readable later.** A background job finishes after the command that started it has returned. Its
  usage is then read by a new process, with the stand-in gone, and equals what a foreground run of
  the same stand-in records. The job store is byte-identical before and after the read.
- **No prompt text.** The prompt carries a unique random marker, and the marker appears in no usage
  field.
- **Job id at delegation.** A foreground task, a foreground review and a background task each return
  a report that names the job id, in plain text and in `--json`. That holds for a succeeded run, a
  failed run and a cancelled one. Reading `result <that id> --json` afterwards returns that job's
  usage record.
- **Live (gemini).** One fresh turn and one resumed turn against real agy. The first job's turn
  figure equals its conversation figure. The second job's turn figure plus the first job's turn
  figure equals the second job's conversation figure, per category.

## Out of scope

- Tying a job to an SDLC item. The engine owns that; this plugin keeps no item ids.
- Partial usage from a run that ended before its `result` event. agy prints each call's usage as
  that call completes, but a job without a `result` is recorded as unreported, not as a partial sum.
- Dollar estimates, totals across jobs, and per-item or per-model reports. These belong to the
  engine.
- Usage reported to an interactive session's status line. This plugin runs only headless print-mode
  turns.
- Duration and turn count as a cost measure. agy reports both per conversation, and FR-001 already
  records the job's own timing.
