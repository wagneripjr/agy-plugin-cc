---
id: FR-004
type: Requirement
status: Approved
title: "FR-004: A foreground agy run outlasting its bound hands back its job id, and the subagent waits it out"
description: Foreground task and review start the job in the background and wait on it under a bound below the harness's 600 s cap; status gains a bounded wait, and the subagent keeps waiting until the job is terminal, then replies with its result.
derives-from: [hub:LRN-20261103-004]
adrs: [ADR-001, ADR-003, hub:ADR-014]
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

This item is an FR, not a bug. FR-001 contract 8 and ADR-001 decision 5 require the subagent to make
exactly one call. The defect follows from that rule, so the fix changes it: ADR-003 supersedes
ADR-001 decision 5, and contract 3 below amends FR-001 contract 8. The item also adds new observable
surface: `--wait` and `--timeout-ms` on `status`, `--max-wait-ms` on `task` and `review`, and three
JSON fields, `stillRunning`, `timeoutMs` and `maxWaitMs`.

## Frozen interfaces

- **Harness limits.** A Claude Code foreground Bash call runs for at most 600 000 ms, then goes to
  the background with a truncation notice. This repository does not measure the cap. It is taken
  from the hub learning above and is not changed here. A Bash call that passes no `timeout` is
  limited to 120 000 ms, the tool's documented default.
- **The still-running line.** One line, written with no leading or trailing space, followed by a
  newline:

  `agy: job <job-id> still running after <n> ms; continue with: status <job-id> --wait --timeout-ms <n>`

  `<job-id>` is the job's id. `<n>` is the bound that elapsed, as a decimal integer with no
  separators. The same text appears in the runtime and in the subagent definition. It is printed
  only directly after a report whose first line reads `Antigravity <kind> <job-id>: running` for the
  same job id.
- **Default bound.** 540 000 ms, for both `--max-wait-ms` and `--timeout-ms`. It sits below the cap
  with 60 s of margin.
- **Bound values.** A bound is a decimal integer from 1 to 2 147 483 647, written with digits only
  and with no leading zero. Any other value is a usage error: the command exits 2, prints usage on
  stderr, and creates no job.
- **Option parsing.** Each of `--wait`, `--timeout-ms`, `--max-wait-ms` and `--json` may appear at
  most once in a command; a repeat is a usage error. For `status`, the job id comes first and its
  options follow it in any order. For `task` and `review`, `--max-wait-ms` is one more leading
  routing option, parsed like `--model`.
- **Promptly.** Wherever this document says a command returns promptly, it returns
  within 1 000 ms of the event named.

## Contract

1. **Status can wait, with a bound.** `status <job-id> --wait [--timeout-ms <n>] [--json]` reads
   the job's record until it reads terminal (`succeeded`, `failed` or `cancelled`) or until `n` ms
   have passed since the command started, whichever comes first.
   - When the record reads terminal, the command prints exactly what `status <job-id>` with the
     same `--json` choice would print from that record, and exits 0. It returns promptly after the
     record first reads terminal.
   - When the bound elapses, the command reads the record once more. If that read is terminal, it
     answers as above. Otherwise it exits 0. Without `--json`, it prints the report `status
     <job-id>` would print from that last read, and then the still-running line with `<n>` equal to
     the timeout. With `--json`, it prints the record `status <job-id> --json` would print from that
     read, with two extra top-level fields: `"stillRunning": true` and `"timeoutMs": <n>`. It
     returns no earlier than `n` ms and no later than `n + 2 000` ms after it started.
   - A job id with no record gives the one-shot answer, promptly: the "no Antigravity job" message
     on stderr and exit 1. `status --wait` with no job id, and `--timeout-ms` without `--wait`, are
     usage errors.
   - `status <job-id>` without `--wait` is unchanged.
   - A waiting status is a reader under FR-001 contract 10. It writes nothing to the job store and
     it is not part of the job.
2. **A foreground run is bounded, and the bound never ends the engine.** `task` and `review`
   without `--background` accept `--max-wait-ms <n>`, a routing option that takes a value. Running
   the engine inside the command is retired for both commands. A foreground run proceeds in three
   steps:
   1. **Start.** The command starts the job exactly as a `--background` start does, including the
      readiness handshake. The handshake is never cut short by the bound. An unsettled start, such
      as an engine that has not confirmed its model when the handshake ends, is not an outcome of
      a foreground run: the command goes on to the wait, as it does after a settled start. (A
      `--background` start still exits 1 when unsettled, as before.)
   2. **Wait.** The command waits on the job's record as contract 1 does, until the record reads
      terminal or until `n` ms have passed since the job's record was created. If the handshake
      already took longer than `n` ms, the wait is a single read.
   3. **Report.**
      - **Terminal.** The command prints exactly what 0.3.1 prints for the same run in the
        foreground, byte for byte, with or without `--json`. It exits with the status 0.3.1 exits
        with. It returns promptly after the record first reads terminal.
      - **Still running.** If a last read of the record at the bound is not terminal, the command
        exits 0. Without `--json`, it prints the report `status <job-id>` would print from that read
        (the report a `--background` start prints, with no body), and then the still-running line,
        with `<n>` equal to the bound. With `--json`, it prints the record from that read as a
        `--background` start prints a record, with two extra top-level fields:
        `"stillRunning": true` and `"maxWaitMs": <n>`. The engine keeps running, and the job ends
        through its worker as a background job does. The command returns no later than 2 000 ms
        after the later of the bound and the end of the handshake.
   - A run that fails before a worker is started, such as a follow-up whose job has no recorded
     conversation (FR-001 contract 5), is unchanged.
   - `--max-wait-ms` beside `--background` is a usage error. `--wait` keeps its meaning, a
     foreground run, and is still refused beside `--background`.
   - A job backgrounded by the bound keeps every FR-003 guarantee: once it is terminal, its usage
     reads exactly as it would have if the run had ended inside the bound.
3. **The subagent replies only once the job is terminal, unless the caller asked for
   `--background`.** This amends FR-001 contract 8, under ADR-003. The subagent still makes one
   `task` call, or one `status` call for a whitespace-only request, built exactly as before. Its
   routing flags are unchanged, so `--max-wait-ms` from a caller is task text. A call's output is
   *still running for job J* when its stdout's first line reads `Antigravity <kind> J: running` and
   its last line is the still-running line naming J. If the first call's output is still running
   for job J, the subagent:
   1. runs `status J --wait --timeout-ms 540000`;
   2. repeats step 1 while that call's output is still running for J;
   3. runs `result J` once;
   4. replies with the `result` call's stdout, character for character.

   These `status` and `result` calls are the only ones it may make besides the selected first call.
   They carry no `--json`. In every other case its reply is still the first call's stdout,
   unchanged. Every Bash call the subagent makes, the first one included, passes an explicit
   timeout of 600 000 ms. A caller's `--wait` now means "reply only once the job is terminal". It
   is still a bare routing flag.

## Acceptance

The runtime checks use a stand-in engine that emits agy's stream-json events, as FR-001's and
FR-003's suites do, so no check depends on a live model. The subagent check uses a stand-in runtime
at the plugin root, because the subagent cannot shorten the 540 000 ms default. Production code
carries no test-only way to change the default bound.

- **Foreground outlasting the bound.** A `task` run with `--max-wait-ms 2000`, whose engine finishes
  only after it is released, prints the running report and then the still-running line naming the
  job's id and 2000, and exits 0. The stand-in confirms the requested model as its first event, so
  the handshake ends at once, and the command returns within 4 000 ms of the job's record being
  created, while the engine is still alive. After the engine is released, `status <id> --wait`
  prints the job terminal, and `result <id>` prints the engine's final response.
- **Foreground inside the bound.** For the same engine scripts that FR-001 and FR-003 run in the
  foreground (success, each failure reason, model mismatch), a `task` run under the default bound
  prints what the companion at tag `v0.3.1` printed for the same script, byte for byte, and exits
  with the same status. This holds with and without `--json`. Before comparing, each output has
  every value that derives from the job id, the clock, a process id, the conversation id or the
  directory the runtime runs from replaced by a placeholder: the job id, `createdAt` and `endedAt`,
  `pid`, `conversation.id`, `conversation.file`, `usage.conversationId`, the prompt digest in
  `argv`, and the review's `--json-schema` path in `argv`, which names the schema file under the
  running release's own plugin root.
- **Review.** `review` passes both of the checks above.
- **JSON at the bound.** The `--json` form of the first check prints a record with
  `stillRunning: true` and `maxWaitMs: 2000`. Its other top-level fields are exactly those a
  `--background` start's record carries.
- **Status timeout.** `status <id> --wait --timeout-ms 1500` on a job whose engine is held running
  returns between 1 500 and 3 500 ms after it started. It prints the running report and the
  still-running line with 1500, and exits 0. Its `--json` form carries `stillRunning: true` and
  `timeoutMs: 1500`. The engine is still alive afterwards.
- **Status terminal.** `status <id> --wait` on a job whose engine is released while it waits
  returns within 1 000 ms of the record reading terminal, and its stdout equals a one-shot
  `status <id>` read immediately after. On an already-terminal job it returns within 1 000 ms with
  that same output. On an unknown id it exits 1 within 1 000 ms.
- **Usage errors.** `--max-wait-ms` beside `--background`, `--timeout-ms` without `--wait`,
  `status --wait` with no job id, a repeated `--max-wait-ms` or `--timeout-ms`, and a bound of `0`,
  `-1`, `1e3`, `abc`, `0100` or `2147483648` each exit 2 and create no job record.
- **Slow start.** A `task` run under `--max-wait-ms 40000`, whose stand-in confirms its model only
  after 35 000 ms and then succeeds, prints the job terminal and succeeded, with the same output a
  run that confirmed at once prints, and does not exit 1.
- **Usage after the bound.** A job backgrounded by the bound, whose engine reports usage, reads the
  same `usage` object once terminal as the same script run inside the bound, with both runs emitting
  the same conversation id (FR-003).
- **Same text in both places.** The still-running line the runtime prints for a given id and
  bound equals the line template in the subagent definition with that id and bound substituted.
- **Subagent waits it out.** Given a stand-in runtime whose `task` call prints a running report for
  job J ending with the still-running line, and whose first `status --wait` does the same, the
  subagent's transcript holds, in order: the `task` call, two `status J --wait --timeout-ms 540000`
  calls, and one `result J` call; the second `status --wait` prints J's report reading succeeded,
  with no still-running line, and `result J` prints J's succeeded report with its response. Every
  one of those calls passes a timeout of 600 000 ms. Its reply is the `result` call's stdout,
  unchanged. Given a `task` call that ends terminal, the transcript
  holds that one call, as FR-001 requires. Given a `task` call whose report reads succeeded and whose
  body ends with a still-running line, the transcript also holds that one call.
- **Suites.** FR-001, FR-002 and FR-003 stay green. The plugin still declares no package
  dependency, and every spawn still passes an executable and an argv array (FR-001 contract 10).

## Out of scope

- Changing the harness's 600 s cap, and any wait built on the harness's `Monitor` tool.
- What the subagent forwards and how it quotes it. `--max-wait-ms` is not a subagent routing flag.
- The `agentic-sdlc` deliver skill's return rows on delegated dispatches. That is a bug in
  `agentic-sdlc`.
- A job whose worker dies without writing a terminal state. Such a job reads running under a
  one-shot `status` today, and a waiting status inherits that: each wait returns at its bound, and
  the subagent keeps waiting until its own turn ends (ADR-003 NEG-002). A liveness verdict for
  orphaned jobs is a separate item.
