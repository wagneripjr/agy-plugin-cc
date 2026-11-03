---
id: ADR-003
type: ADR
status: Accepted
title: "ADR-003: The forwarding subagent waits out a job the runtime's bound backgrounded"
description: Supersedes ADR-001 decision 5's one-call rule. The subagent may follow a still-running report with bounded status waits and one result read, so a run outlasting the harness cap still reaches its caller.
date: 2026-11-03
authors:
  - Wagner Ignacio Pinto Junior
tags:
  - delegation
  - runtime
supersedes: ADR-001 decision 5
superseded_by: null
---
# ADR-003: The forwarding subagent waits out a job the runtime's bound backgrounded

## Status

**Accepted**. The operator ruled on 2026-11-03, during FR-004's requirement review, that a new ADR
supersedes ADR-001 decision 5 rather than amending it in place. This ADR supersedes decision 5
only. ADR-001's other decisions stand.

## Context

ADR-001 decision 5 shapes the forwarding subagent like the Codex plugin's: the shell is its only
tool, and it makes exactly one call, to the plugin runtime. That rule was the measured remedy for a
wrapper model that answered a review itself.

Claude Code caps a foreground shell call at 600 s and moves a longer one to the background with a
truncation notice. A single call that blocks until agy exits therefore loses every run longer than
the cap. The subagent replies with the notice, and the job's completion reaches nobody. The codex
plugin showed this on 2026-11-03 (hub `LRN-20261103-004`): a finished review waited 96 minutes for
a reader.

## Decision

1. **The runtime bounds a foreground run.** A foreground `task` or `review` starts its job in a
   detached worker and waits on the job's record for at most a bound, 540 000 ms by default, which
   is below the cap. A caller may pass a longer bound; the subagent never does. If the job is still running at the bound, the runtime prints the running report and a
   stable still-running line that names the job id, then exits 0. The bound never ends the engine.
2. **The subagent may continue a run the bound backgrounded, and in no other way.** Its first call
   is still the one call ADR-001 decision 5 describes. If that call's stdout reports the job
   running and ends with the still-running line for the same job, the subagent runs
   `status <job-id> --wait` with the same bound until the job is terminal. It then runs
   `result <job-id>` once and replies with that call's stdout unchanged.
3. **Every subagent call names its own timeout.** Each Bash call the subagent makes passes an
   explicit timeout of 600 000 ms. The harness's default per-call limit, 120 000 ms, is below the
   bound and would cut the wait short.
4. **Everything else in decision 5 stands.** The shell is the only tool. The subagent does not read
   files, answer, rewrite or summarise. Its routing flags and quoting are unchanged.

## Consequences

### Positive

- **POS-001**: A delegated run of any length reaches its caller as a result, with no one polling by
  hand.
- **POS-002**: The follow-up calls are keyed on one exact line from the runtime, so the subagent
  still interprets nothing.

### Negative

- **NEG-001**: The subagent's transcript is no longer always one call. A check that counts calls
  has to allow the still-running case.
- **NEG-002**: A job whose worker dies without writing a terminal state reads running forever.
  The subagent then waits until its own turn ends. A liveness verdict for orphaned jobs is a
  separate item.

## Alternatives Considered

### Alternative 1: Amend ADR-001 decision 5 in place

Smaller, but it rewrites an Accepted decision and loses the record of what was decided on
2026-10-19. The operator declined it.

### Alternative 2: A Monitor-based wait

The harness's `Monitor` tool could watch the job. It is outside the subagent's shell-only tool set,
and the hub brief places it out of scope.

## References

- ADR-001 decision 5, which this supersedes.
- FR-004, the requirement this decision serves.
- Hub `LRN-20261103-004`.
