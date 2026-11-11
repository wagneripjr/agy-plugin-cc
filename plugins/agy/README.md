# agy

A Claude Code plugin that hands a review or a task to Antigravity (`agy`) and tracks it as a job.

## Install

```
/plugin marketplace add wagneripjr/agy-plugin-cc
/plugin install agy@agy-plugin-cc
```

It needs the Antigravity CLI (`agy`) on your `PATH`, signed in. Run `/agy:setup` to check.

## Commands

- `/agy:task [--background|--wait] [--fresh|--resume <job-id>] [--model <m>] [--effort <e>] <task>`
  runs a task in agy's default mode. The task may edit the working tree.
- `/agy:review [same options] [--max-wait-ms <ms>] [focus]` runs a read-only review in plan mode
  and returns schema-checked findings.
- `/agy:status [<job-id> [--wait [--timeout-ms <ms>]]] [--all] [--json]`: given an id, reports that
  job. With `--wait`, it first waits for the job to end, for at most the bound. Without an id, it
  lists this workspace's 10 newest jobs.
- `/agy:result [<job-id>] [--json]` reports a job, or the newest one when no id is given.
- `/agy:cancel <job-id>` ends a running job.
- `/agy:setup` reports agy's version, account, models, plugins and MCP servers. It changes nothing.

The `agy:agy-delegate` subagent forwards a request to the same runtime and returns its report
unchanged. When the bound hands its job back still running, it waits the job out with
`status <job-id> --wait` and replies with the job's `result`.

## Bounded waits

A foreground review or task waits for its job for at most a bound, then hands the job back. The
bound is `--max-wait-ms <ms>` on `review` and on the runtime's `task`, and `--timeout-ms <ms>` on
`status --wait`. It defaults to 540000 ms, below the harness's per-call cap, and takes a decimal
integer from 1 to 2147483647 with no leading zero. `--max-wait-ms` beside `--background` is a usage
error. Each option may be given once.

A job still running at the bound keeps running. The command prints the job's running report and
then one line naming the job, and exits 0:

```
agy: job <job-id> still running after <n> ms; continue with: status <job-id> --wait --timeout-ms <n>
```

Its `--json` form is the job's record with `stillRunning: true` and the bound as `maxWaitMs` (from
`review` or `task`) or `timeoutMs` (from `status --wait`). Read the job later with
`status <job-id> --wait` or `result <job-id>`.

## Engine settings

A delegation that names no model or effort asks the engine for these:

- Default model: `gemini-4-carbon`
- Default effort: `medium`

## What a job proves

Every run is a job with one terminal state: succeeded, failed or cancelled. A succeeded job is
checked against agy's own conversation file, and its report reads verified or unverified.

## Token usage

`/agy:result <job-id> --json` and `/agy:status <job-id> --json` carry one `usage` object for the
job, in every state. The no-id listing of `/agy:status` does not carry usage; read a job's usage by
its id, which every delegation report names.

- `state`: `"pending"` while the job runs, including after agy's result and before agy exits;
  `"reported"` when the job has a turn figure; `"unreported"` when it has none. `reported` and
  `unreported` are set with the job's terminal state and never change after it.
- `reason`: `null` unless `state` is `"unreported"`, else one of:
  - `engine-not-started`: agy never ran.
  - `model-mismatch`: agy ran another model, and the plugin ended the run before its result.
  - `cancelled-before-result`: the job was cancelled before agy's result.
  - `ended-before-result`: the run ended with no result for any other reason.
  - `result-without-usage`: agy's result carried no usage.
  - `turn-not-established`: a resumed run whose result carried usage but whose events reported no
    per-call usage. `conversation` is kept.
  - `recorded-before-usage`: the job was recorded by a version that did not keep usage.
- `turn`: the tokens this job's own turn spent, an object from agy's category names to integers,
  `null` unless `state` is `"reported"`. On a fresh conversation it is agy's result usage. On a
  resumed conversation it is the per-category sum of the per-call usage this run's own events
  reported, so adding `turn` over every job of a conversation counts each turn once.
- `conversation`: agy's result usage exactly as agy printed it, which covers the whole conversation
  up to and including this turn. `null` while `pending`, and when no result carried usage.
- `conversationId`, `model`, `effort`: the conversation id, the model agy confirmed and the effort
  requested, each a string or `null` when unknown.
- `effortConfirmed`: always `false`, since agy does not report the effort it ran.

Categories are agy's own (`input_tokens`, `output_tokens`, `thinking_tokens`, `cache_read_tokens`,
`total_tokens`) with agy's counts, unconverted. A category agy did not report is absent, never `0`.
The plugin computes no total: `total_tokens` appears only as agy reported it. A failed or cancelled
job whose run reached agy's result keeps that usage.

The plain-text `/agy:result <job-id>` prints a `Usage:` line in its header: each category of the
turn with its count, or `pending`, or `unreported` with its reason.

## Security

agy runs as your user. A task is not sandboxed, because agy's sandbox blocks the shell from the
workspace. The plugin starts agy on an allowlisted environment (`PATH`, `HOME`, `USER`, `LOGNAME`,
`SHELL`, `TMPDIR`, `LANG`, `LC_*`) and drops any value that carries the Claude Code or Codex
session's settings. The job store keeps prompt digests, never prompt text.

agy can still read any file your user can read, Claude Code transcripts included. Delegate to it
only work you would let such a process do. `SSH_AUTH_SOCK` and proxy variables are not passed.
