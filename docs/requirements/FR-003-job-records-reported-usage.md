---
id: FR-003
type: Requirement
status: Done
title: "FR-003: A delegated agy run keeps the token usage its turn reported"
description: Every job records, per category and under agy's own names, the tokens its own turn spent, with the conversation id, model and effort, readable after the run; a run whose result carried no usage reads as unreported, never zero.
derives-from: [hub:R-131]
adrs: [ADR-001]
specs: [ci/features/FR-003-*.feature, ci/test-fr003-*.mjs]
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
  every category. On the resumed turn, its one call's figure equaled the growth of `result.usage`.
  Below, a "per-call event" means such a `step_update`.
  Every model call in the probe emitted such a step. Whether a call can complete without one is
  unverified.
- `total_tokens` equals `input_tokens + output_tokens` in every event observed. It leaves out
  `cache_read_tokens`, and on later calls `cache_read_tokens` exceeds `input_tokens`. Whether
  `thinking_tokens` counts toward `total_tokens` is unverified: every probe call reported 0 thinking
  tokens.
- `init` reports the model. It does not report the effort (FR-001).
- Re-measured on 2026-12-22 against `agy` 1.6.2 (`gemini-4-carbon`, `--effort medium`, one fresh
  turn followed by one turn resumed with `--conversation`): cumulative `result.usage` is confirmed
  across all five categories (input 37 479 + 2 116 = 39 595, output 654 + 25 = 679, thinking
  237 + 16 = 253, cache read 86 347 + 29 577 = 115 924, total 38 133 + 2 141 = 40 274), and
  per-call `agent_response` `DONE` `usage` figures still sum exactly to each turn's growth (4 fresh
  calls and 1 resumed call). The previously unverified thinking-token question is resolved on 1.6.2:
  `total_tokens === input_tokens + output_tokens` holds even when `thinking_tokens > 0` (observed
  with `thinking_tokens` 237, 16, and 3 524, where 64 829 + 3 876 = 68 705). Both `gemini-4-argon`
  and `gemini-3.8-flash` are retired on `agy` 1.6.2; under BUG-005, FR-003's live check moved to
  `gemini-4-hydrogen` at effort `low` and passed on `agy` 1.6.2.

## Contract

1. **A job keeps its own turn's usage.** For each category agy reported, a job records the tokens
   that job's own turn spent, with agy's category name and agy's count, unconverted. A category agy
   did not report is absent from the record, never 0. A turn figure exists only when the run's
   `result` event carried usage. It comes only from agy's own reports about this run:
   - On a fresh conversation, the turn figure is the `result` event's usage, because on a fresh
     conversation that figure covers this turn alone.
   - On a resumed conversation, the turn figure is the sum, per category, of the per-call usage that
     this run's own events reported. A resumed run whose events reported no per-call usage has no
     turn figure.

   No prior job's record enters the turn figure. Summing turn figures over every job of a
   conversation therefore counts each turn once, whichever prior job each follow-up names.
2. **The engine's own figure is kept as reported.** Beside the turn figure, the job keeps the
   `result` event's usage exactly as agy printed it, labelled as covering the whole conversation up
   to and including this turn.
3. **The usage names its context.** The usage record carries the conversation id, the model `init`
   confirmed (`null` when the run never reached `init`), and the effort. The effort is recorded as
   requested and marked unconfirmed, as FR-001 contract 1 already does for the job.
4. **Usage has three states, and only the final state is terminal.**
   - `pending`: the job is running. That includes the interval after `result` and before the process
     exits. It carries no figure: `turn` and `conversation` are both `null` until the terminal
     state is assigned.
   - `reported`: a turn figure exists.
   - `unreported`: no turn figure exists. It carries one reason from this set:
     - `engine-not-started`
     - `model-mismatch` (the plugin ended the run before `result`)
     - `cancelled-before-result`
     - `ended-before-result` (any other run that ended with no `result` event)
     - `result-without-usage` (whether or not the run's events reported per-call usage)
     - `turn-not-established` (a resumed run whose `result` carried usage but whose events reported
       no per-call usage; the conversation figure is kept)
     - `recorded-before-usage` (a job record written before this requirement)

   `reported` or `unreported` is assigned together with the job's terminal state and does not change
   after it. Unreported is never written as zeros.
5. **The plugin computes no total.** No figure the plugin records or prints adds categories
   together, adds counts from different models, or converts tokens to money. agy's own total
   category appears only where agy reported it, under agy's name.
6. **Readable after the run.** The single-job reports, `result <job-id> --json` and
   `status <job-id> --json`, carry the job's usage in every state. The no-id listing of FR-002 is
   unchanged. The plain-text `result` shows the turn figure per category, or the usage state and its
   reason. Reading changes no record, and it needs neither agy nor the engine process. It therefore
   works after the engine has exited, after the session that started the job has ended, and for a
   background job.
7. **A terminal state never discards reported usage.** A failed or cancelled job whose run reached a
   `result` event keeps that event's usage, as a succeeded one does. That covers a non-`SUCCESS`
   status, a schema violation, a nonzero exit after `SUCCESS`, and a cancel that lands after `result`
   and before the process exits.
8. **No prompt text.** The usage record carries no part of the prompt or the response, so FR-001's
   rule that the job store holds no prompt text still stands.
9. **The delegating side gets the job id.** Every report a delegation returns names the job id. That
   holds in the foreground and the background, in plain text and in `--json`, and whether the job
   succeeded, failed or was cancelled. The job id is the only key a reader needs to read this
   job's usage later.
10. **The read surface is the documented `--json` output.** Both single-job `--json` reports carry
    one `usage` object, and its fields are part of their documented shape:
    - `state`: `"pending"`, `"reported"` or `"unreported"`.
    - `reason`: one of contract 4's reasons when `state` is `"unreported"`, else `null`.
    - `turn`: the turn figure, an object from agy's category names to integers. `null` unless
      `state` is `"reported"`.
    - `conversation`: the `result` event's usage as agy printed it. `null` while `state` is
      `"pending"`, and when no `result` carried usage.
    - `conversationId`, `model`, `effort`: strings, or `null` when unknown.
    - `effortConfirmed`: always `false`.

    The job store's location and layout stay private to the plugin and are not part of this contract.

## Acceptance

Checks run against the stand-in engine. A live-engine check uses a Gemini model only, never a Claude
model, and is marked live.

Every check names what its stand-in emits. Unless a check says otherwise, the stand-in emits, for
each model call, a per-call event carrying that call's own usage, then one `result` whose usage is the
conversation's cumulative figure. Every figure is predetermined by the check.

- **Fresh turn.** A task leg and a review leg each succeed. The stand-in emits two calls and a
  `result` with all five categories. Each job's `usage` reads `state` `"reported"` and `reason`
  `null`. Its `turn` and its `conversation` each equal the `result`'s five values under agy's
  names. It also carries the stand-in's conversation id and the `init` model, the requested effort,
  and `effortConfirmed` `false`.
- **Resumed turns, linear and branched, are not double-counted.** One stand-in conversation runs four
  jobs with predetermined per-turn usage. Job 1 is fresh, job 2 follows job 1, job 3 follows job 2,
  and job 4 follows job 1. Each job's `result` usage is the cumulative figure over every turn of the
  conversation up to and including that job's own, in run order. A follow-up resumes the same
  conversation and does not rewind it to the job it names. Each job's `turn` equals its own predetermined per-turn usage, category
  by category. The sum of the four `turn` figures equals job 4's `conversation`, per category.
- **Resumed run without per-call usage.** A resumed stand-in emits a `result` carrying usage and no
  per-call event. The job reads `unreported`, reason `turn-not-established`, `turn` `null`, and
  `conversation` equal to the `result`'s usage.
- **Absent category.** A stand-in that omits the thinking category from every event yields `turn`
  and `conversation` objects with no thinking key, not one set to 0.
- **Unreported.** Each of these yields `state` `"unreported"`, the named reason, `turn` `null`, and
  no zero anywhere:
  - a run whose engine never started: `engine-not-started`
  - a model-mismatch run ended before `result`: `model-mismatch`
  - a run cancelled before `result`: `cancelled-before-result`
  - a stand-in that exits without `result`: `ended-before-result`
  - a `result` without `usage`, on a fresh run, and on a resumed run whose per-call events did
    report usage: `result-without-usage`, with `conversation` `null`
  - a job record written by the previous released version, read through both single-job `--json`
    reports: `recorded-before-usage`
- **Running.** A background job is read twice while running: once after its first per-call event
  reports usage, and once after it emits `result` while the stand-in is held before exiting. Both
  reads give `state` `"pending"`, with `turn` and `conversation` `null`.
- **Failed or cancelled after `result`.** Each case runs once fresh and once resumed. Every run
  reads `"reported"`. Its `conversation` equals the `result`'s usage. Its `turn` equals the
  `result`'s usage on the fresh run, and the per-category sum of that run's per-call usage on the
  resumed run. The cases:
  - a `result` with a non-`SUCCESS` status and `usage`
  - a review whose output violates the schema
  - a `SUCCESS` `result` with `usage`, followed by a nonzero exit
  - a cancel issued after the stand-in has emitted `result` and before it exits
- **No total.** Across every check above, `conversation` has exactly the category keys the
  `result` usage carried, each with agy's value. `turn` has exactly the category keys the run
  reported, each with the reported value or the per-category sum of the run's per-call values. No
  other numeric field appears in the `usage` object, and the plain-text report prints no figure
  outside these.
- **Plain text.** The plain-text `result` of a reported job prints each category name of `turn`
  with its count. That of an unreported job prints `unreported` and its reason, and that of a
  running job prints `pending`. None of them prints a number that the job's `usage` object doesn't
  hold.
- **Readable later.** A background job and a foreground job run the same stand-in, which emits the
  same conversation id. The background job finishes after the command that started it has returned.
  Its `usage` is then read by a new process, with the stand-in gone, and equals the foreground job's
  `usage` field for field. The job store is byte-identical before and after the read.
- **No prompt text.** The prompt carries a unique random marker, and the marker appears in no usage
  field.
- **Job id at delegation.** A foreground task, a foreground review and a background task each return
  a report that names the job id, in plain text and in `--json`. That holds for a succeeded run, a
  failed run and a cancelled one. Reading `result <that id> --json` afterwards returns that job's
  usage record.
- **Live (gemini).** One fresh turn and one resumed turn run against real agy. The first job's
  `turn` equals its `conversation`. The two jobs' `turn` figures sum to the second job's
  `conversation`, per category.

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
- Usage in the no-id listing of FR-002. A reader holds the job id (contract 9) and reads the
  single-job report.
