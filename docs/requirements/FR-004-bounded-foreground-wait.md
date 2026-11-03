---
id: FR-004
type: Requirement
status: Draft
title: "FR-004: A foreground agy run outlasting its bound hands back its job id, and the subagent waits it out"
description: Foreground task and review start the job in the background and wait on it under a bound below the harness's 600 s cap; status gains a bounded wait, and the subagent keeps waiting until the job is terminal, then replies with its result.
derives-from: [hub:LRN-20261103-004]
adrs: [ADR-001, hub:ADR-014]
specs: [ci/features/FR-004-*.feature, ci/test-fr004-*.mjs]
---
# FR-004: A foreground agy run outlasting its bound hands back its job id, and the subagent waits it out

**Raised**: 2026-11-03

A foreground `task` or `review` runs the engine inside the command and blocks until Antigravity
exits. Claude Code caps a foreground shell call at 600 seconds and then moves it to the background
with a truncation notice. The forwarding subagent may make only one call (FR-001 contract 8), so it
replies with that notice and ends. The job finishes later and nobody is told. `status <job-id>` is
a one-shot read, so even a subagent allowed to wait has nothing to wait on.

## Source

Hub learning `LRN-20261103-004`, measured on the codex plugin on 2026-11-03: a finished review
waited 96 minutes for a reader until the operator asked "done?". Inspection of this repository at
`5efb2b6` (plugin 0.3.1) found the same shape here. `delegate()` in
`plugins/agy/scripts/agy-companion.mjs` calls `runEngine` in-process for every run without
`--background`. `--wait` is parsed only so it can be refused beside `--background`. The hub holds no
requirement for this, so the learning is cited by its id. The hub's dispatch brief
`docs/dispatch/agy-bounded-foreground-wait.md` (hub `7d5316d`) states the change.

This item is an FR, not a bug. FR-001 contract 8 requires the subagent's transcript to hold exactly
one tool call. The defect follows from that contract, so the fix has to change the contract. It
also adds new observable surface: two options and two JSON fields.

## Frozen interfaces

- **Harness cap.** A Claude Code foreground Bash call runs for at most 600 000 ms, then goes to the
  background with a truncation notice. This repository does not measure the cap. It is taken from
  the hub learning above and is not changed here.
- **The still-running line.** One line, written with no leading or trailing space, followed by a
  newline:

  `agy: job <job-id> still running after <n> ms; continue with: status <job-id> --wait --timeout-ms <n>`

  `<job-id>` is the job's id. `<n>` is the bound that elapsed, as a decimal integer with no
  separators. The same text appears in the runtime and in the subagent definition.
- **Default bound.** 540 000 ms, for both `--max-wait-ms` and `--timeout-ms`. It sits below the cap
  with 60 s of margin.
- **Bound values.** A bound is a decimal integer from 1 to 2 147 483 647, written with digits only.
  Any other value is a usage error: the command exits 2, prints usage on stderr, and creates no job.

## Contract

1. **Status can wait, with a bound.** `status <job-id> --wait [--timeout-ms <n>] [--json]` reads
   the job's record until it reads terminal (`succeeded`, `failed` or `cancelled`) or until `n` ms
   have passed since the command started, whichever comes first.
   - When the record reads terminal, the command prints exactly what `status <job-id>` with the
     same `--json` choice would print at that moment, and exits 0. It returns within 1 000 ms of
     the record first reading terminal.
   - When the bound elapses first, the command exits 0. Without `--json`, it prints the report
     `status <job-id>` would print, and then the still-running line with `<n>` equal to the
     timeout. With `--json`, it prints the record `status <job-id> --json` would print, with two
     extra top-level fields: `"stillRunning": true` and `"timeoutMs": <n>`. It returns no
     earlier than `n` ms and no later than `n + 2 000` ms after it started.
   - A job id with no record gives the one-shot answer, immediately: the "no Antigravity job"
     message on stderr and exit 1.
   - `status <job-id>` without `--wait` is unchanged. `--timeout-ms` without `--wait` is a usage
     error.
   - A waiting status is a reader under FR-001 contract 10. It writes nothing to the job store and
     it is not part of the job.
2. **A foreground run is bounded, and the bound never ends the engine.** `task` and `review`
   without `--background` accept `--max-wait-ms <n>`, a routing option that takes a value. They
   start the job the way `--background` does: the engine runs in a detached worker that outlives
   the command. They then wait on the job's record the way contract 1 does, with a bound of `n` ms
   measured from the moment the job's record was created. Running the engine inside the command is
   retired for both commands.
   - **Terminal inside the bound.** The command prints exactly what 0.3.1 prints for the same run
     in the foreground, byte for byte, with or without `--json`, and exits with the status 0.3.1
     exits with.
   - **Still running at the bound.** The command exits 0. Without `--json`, it prints the report a
     `--background` start prints for that job, and then the still-running line, with `<n>` equal
     to the bound. With `--json`, it prints the record a `--background` start prints, with two
     extra top-level fields: `"stillRunning": true` and `"maxWaitMs": <n>`. The engine keeps
     running, and the job ends through its worker as a background job does.
   - A run that fails before a worker is started, such as a follow-up whose job has no recorded
     conversation (FR-001 contract 5), is unchanged.
   - `--max-wait-ms` beside `--background` is a usage error. `--wait` keeps its meaning, a
     foreground run, and is still refused beside `--background`.
   - A job backgrounded by the bound keeps every FR-003 guarantee: once it is terminal, its usage
     reads exactly as it would have if the run had ended inside the bound.
3. **The subagent replies with a result, never with a job id.** This amends FR-001 contract 8. The
   subagent still makes one `task` call (or one `status` call for a whitespace-only request), built
   exactly as before. Its routing flags are unchanged, so `--max-wait-ms` from a caller is task
   text. If the last line of that call's stdout is a still-running line, the subagent:
   1. runs `status <job-id> --wait --timeout-ms 540000`, where `<job-id>` is the id that line names;
   2. repeats step 1 while that call's last line is a still-running line;
   3. runs `result <job-id>` once;
   4. replies with the `result` call's stdout, character for character.

   These `status` and `result` calls are the only ones it may make besides the selected first call.
   They carry no `--json`. In every other case its reply is still the first call's stdout,
   unchanged. A caller's `--wait` now means "reply only once the job is terminal". It is still a
   bare routing flag.

## Acceptance

Each check uses a stand-in engine that emits agy's stream-json events, as FR-001's and FR-003's
suites do, so no check depends on a live model.

- **Foreground outlasting the bound.** A `task` run with `--max-wait-ms 2000`, whose engine finishes
  only after it is released, prints the still-running line naming the job's id and 2000, and exits 0.
  The command returns while the engine is still alive. After the engine is released,
  `status <id> --wait` prints the job terminal, and `result <id>` prints the engine's final
  response.
- **Foreground inside the bound.** For the same engine scripts that FR-001 and FR-003 run in the
  foreground (success, each failure reason, model mismatch), a `task` run under the default bound
  prints what 0.3.1 printed, byte for byte, and exits with the same status. This holds with and
  without `--json`. The comparison uses the job record's own values for fields that differ between
  runs: id, timestamps, process id and conversation id.
- **Review.** `review` passes both of the checks above.
- **JSON at the bound.** The `--json` form of the first check prints the background record with
  `stillRunning: true` and `maxWaitMs: 2000`, and with no other field beyond those the background
  record carries.
- **Status timeout.** `status <id> --wait --timeout-ms 1500` on a job whose engine is held running
  returns between 1 500 and 3 500 ms after it started. It prints the report and the still-running
  line with 1500, and exits 0. Its `--json` form carries `stillRunning: true` and `timeoutMs: 1500`.
  The engine is still alive afterwards.
- **Status terminal.** `status <id> --wait` on a job whose engine is released while it waits
  returns within 1 000 ms of the record reading terminal, and its stdout equals a one-shot
  `status <id>` read immediately after. On an already-terminal job it returns at once with that
  same output. On an unknown id it exits 1 at once.
- **Usage errors.** `--max-wait-ms` beside `--background`, `--timeout-ms` without `--wait`, and a
  bound of `0`, `-1`, `1e3`, `abc` or `2147483648` each exit 2 and create no job record.
- **Usage after the bound.** A job backgrounded by the bound, whose engine reports usage, reads the
  same `usage` object once terminal as the same script run inside the bound (FR-003).
- **Same text in both places.** The still-running line the runtime prints for a given id and
  bound equals the line template in the subagent definition with that id and bound substituted.
- **Subagent waits it out.** Given a runtime whose `task` call ends with a still-running line, and
  whose first `status --wait` ends with one again, the subagent's transcript holds, in order: the
  `task` call, two `status <id> --wait --timeout-ms 540000` calls, and one `result <id>` call. Its
  reply is the `result` call's stdout, unchanged. Given a `task` call that ends terminal, the
  transcript holds that one call, as FR-001 requires.
- **Suites.** FR-001, FR-002 and FR-003 stay green. The plugin still declares no package
  dependency, and every spawn still passes an executable and an argv array (FR-001 contract 10).

## Out of scope

- Changing the harness's 600 s cap, and any wait built on the harness's `Monitor` tool.
- What the subagent forwards and how it quotes it. `--max-wait-ms` is not a subagent routing flag.
- The `agentic-sdlc` deliver skill's return rows on delegated dispatches. That is a bug in
  `agentic-sdlc`.
- A job whose worker dies without writing a terminal state. Such a job reads running under a
  one-shot `status` today, and a waiting status inherits that: each wait returns at its bound, and
  the subagent keeps waiting until its own turn ends. A liveness verdict for orphaned jobs is a
  separate item.
