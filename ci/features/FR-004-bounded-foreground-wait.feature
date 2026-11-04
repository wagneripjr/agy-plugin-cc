#status: Approved
@FR-004
Feature: FR-004 A foreground agy run outlasting its bound hands back its job id, and the subagent waits it out
  A foreground task or review waits on its job for a bound below the harness's 600 s cap. A run
  that ends inside the bound prints what 0.3.1 printed. A run that outlasts it prints the running
  report and one still-running line naming the job, exits 0 and leaves the engine running. A waiting
  status reads the job until it ends or until its own bound, and the forwarding subagent keeps
  waiting with it until the job has ended, then replies with the job's result.

  Every job runs on a stand-in engine, which writes agy's stream-json events. Every scenario runs in
  a new git repository, with a job store and a home of its own; the job store holds no job when the
  scenario begins. Unless a scenario says otherwise, every job asks for the model stand-in-model-a
  at effort low, and every delegation and reading uses this plugin's runtime as it stands. The
  scenarios tagged @live-subagent ask a live Claude Code subagent; its plugin runtime there is a
  stand-in that prints what the scenario says, because the subagent always waits 540000 ms.

  A stand-in's script is written as FR-003's suite writes it, each step separated by "then":
  "confirms the requested model", "confirms another model", "emits a call using (...)", "emits
  calls using (...) and (...)", "reports success using (...)", "reports success with no usage",
  "reports a status that is not a success, using (...)", "reports success using (...), with findings
  that break the shipped schema", "holds until released", "holds until cancelled", "is not
  installed", "exits N before confirming the model" and "exits N". One step is new here: "confirms
  the requested model only after N ms" writes nothing at all for N ms, then confirms as usual.

  The maximum wait is the bound a foreground task or review waits on its job; the default bound is
  540000 ms. A waiting status is a status of one job that waits for it to end; its timeout is its
  own bound, and also 540000 ms by default. The running report of a job is the report a one-shot
  status of that job prints while it runs. The still-running line for a job after N ms is the one
  line FR-004 freezes, naming that job's id and N as the bound that elapsed. A job is handed back
  still running when its foreground delegation printed its running report and then its
  still-running line and exited, while its engine runs on.

  Under 0.3.1 means under the plugin runtime exactly as tagged v0.3.1, run in the same repository,
  with the same job store, the same home and the same stand-in as this plugin's run. Two outputs are
  compared once the set-aside values are replaced: in each output, every value that derives from
  the job id, the clock, a process id, the conversation id or the directory the runtime runs from,
  which are the job's id, its createdAt and endedAt, its pid, its conversation's id and file, its
  usage's conversation id, the prompt digest in its argv and, for a review, the schema path in its
  argv, stands replaced by a placeholder naming that value.

  Rule: A foreground run that outlasts its bound hands back its job id and leaves its engine running

    Scenario Outline: A foreground run that outlasts its maximum wait prints its running report, then the still-running line, and exits 0
      When <leg> "J" is delegated in the foreground with a maximum wait of <bound> ms, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0
      Then the delegation of "J" printed the running report of "J", then the still-running line for "J" after <bound> ms
      And the delegation of "J" exited 0 within 4000 ms of the job's record being created
      And the engine of "J" was alive when its delegation exited, and still is

      Examples:
        | leg      | bound |
        | a task   | 2000  |
        | a review | 2000  |
        | a task   | 1     |

    Scenario Outline: A job handed back by its maximum wait ends through its worker, and a waiting status then reads it ended
      Given <leg> "J" was handed back still running by a maximum wait of 2000 ms, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0
      When the engine of "J" is released
      And a waiting status of "J" is read in the readable form
      Then the waiting status of "J" printed the report of "J" reading succeeded, with no still-running line
      And the result of "J" carries what the engine of "J" finally reported

      Examples:
        | leg      |
        | a task   |
        | a review |

    Scenario Outline: A foreground run that outlasts its maximum wait, read machine-readable, prints its running record marked still running with its bound
      Given a background task "B" was started machine-readable, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0
      When <leg> "J" is delegated machine-readable in the foreground with a maximum wait of 2000 ms, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0
      Then the delegation of "J" printed a record marked still running, with a maximum wait of 2000 ms
      And beside those two marks, the record the delegation of "J" printed has exactly the fields the background start of "B" printed, each with the value a status of "J" reads

      Examples:
        | leg      |
        | a task   |
        | a review |

  Rule: A foreground run that ends inside its bound prints what 0.3.1 printed

    Scenario Outline: A foreground run ending inside the default bound prints, in both forms, what 0.3.1 printed for the same engine
      When <leg> "J" is delegated in the foreground under the default bound, once readable and once machine-readable, by this plugin and under 0.3.1, whose engine <script>
      Then each form of "J" printed what 0.3.1 printed, byte for byte, once the set-aside values are replaced
      And each form of "J" exited with the status 0.3.1 exited with

      Examples:
        | leg      | script                                                                                                                                                                      |
        | a task   | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 |
        | a task   | confirms the requested model, then reports success with no usage, then exits 0                                                                                              |
        | a task   | confirms the requested model, then reports a status that is not a success, using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0                |
        | a task   | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 1                                         |
        | a task   | exits 1 before confirming the model                                                                                                                                         |
        | a task   | is not installed                                                                                                                                                            |
        | a task   | confirms another model, then holds until released, then reports success with no usage, then exits 0                                                                        |
        | a task   | confirms the requested model, then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 1                                      |
        | a task   | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until cancelled                           |
        | a review | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 |
        | a review | confirms the requested model, then reports a status that is not a success, using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0                |
        | a review | confirms the requested model, then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), with findings that break the shipped schema, then exits 0 |
        | a review | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 1                                         |
        | a review | is not installed                                                                                                                                                            |
        | a review | confirms another model, then holds until released, then reports success with no usage, then exits 0                                                                        |
        | a review | confirms the requested model, then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 1                                      |
        | a review | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until cancelled                           |

    Scenario: A follow-up whose job has no recorded conversation fails, in both forms, as 0.3.1 failed
      Given a task "J0" ran in the foreground, whose engine is not installed
      When a task "J1" is delegated as a follow-up on "J0" in the foreground under the default bound, once readable and once machine-readable, by this plugin and under 0.3.1, whose engine confirms the requested model, then reports success with no usage, then exits 0
      Then each form of "J1" printed what 0.3.1 printed, byte for byte, once the set-aside values are replaced
      And each form of "J1" exited with the status 0.3.1 exited with

  Rule: A slow engine start is waited out, never reported as an unsettled start

    Scenario: A foreground run whose engine confirms its model only after 35000 ms ends as a run whose engine confirmed at once
      When a task "PROMPT" is delegated in the foreground with a maximum wait of 40000 ms, whose engine confirms the requested model, then reports success with no usage, then exits 0
      And a task "SLOW" is delegated in the foreground with a maximum wait of 40000 ms, whose engine confirms the requested model only after 35000 ms, then reports success with no usage, then exits 0
      Then the delegation of "SLOW" printed the report of "SLOW" reading succeeded
      And the delegation of "SLOW" printed what the delegation of "PROMPT" printed, once the set-aside values are replaced
      And the delegation of "SLOW" exited 0

  Rule: A job handed back by its bound keeps its usage

    Scenario Outline: A job handed back by its bound reads, once ended, the usage the same run read when it ended inside its bound
      Given <leg> "LATE" was handed back still running by a maximum wait of 2000 ms in conversation "conv-same", whose engine confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until released, then emits a call using (input 1500, output 250, thinking 60, cache read 1100, total 1750), then reports success using (input 2700, output 550, thinking 100, cache read 1100, total 3250), then exits 0
      And <leg> "INSIDE" ran in the foreground in conversation "conv-same", whose engine confirms the requested model, then emits calls using (input 1200, output 300, thinking 40, cache read 0, total 1500) and (input 1500, output 250, thinking 60, cache read 1100, total 1750), then reports success using (input 2700, output 550, thinking 100, cache read 1100, total 3250), then exits 0
      When the engine of "LATE" is released and the job finishes
      Then the usage of "INSIDE" reads reported
      And the usage of "LATE" equals the usage of "INSIDE", field for field

      Examples:
        | leg      |
        | a task   |
        | a review |

  Rule: A waiting status returns once the job has ended, or at its own bound

    Scenario: A waiting status of a job still running returns at its timeout with the running report and the still-running line
      Given a background task "J" was started, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0
      When a waiting status of "J" with a timeout of 1500 ms is read in the readable form
      Then the waiting status of "J" returned between 1500 and 3500 ms after it started
      And the waiting status of "J" printed the running report of "J", then the still-running line for "J" after 1500 ms
      And the waiting status of "J" exited 0
      And the engine of "J" is still alive

    Scenario: A waiting status of a job still running, read machine-readable, returns at its timeout with the running record marked still running
      Given a background task "J" was started, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0
      When a waiting status of "J" with a timeout of 1500 ms is read in the machine-readable form
      Then the waiting status of "J" returned between 1500 and 3500 ms after it started
      And the waiting status of "J" printed the record a status of "J" reads, marked still running, with a timeout of 1500 ms
      And the waiting status of "J" exited 0
      And the engine of "J" is still alive

    Scenario: The smallest timeout is accepted and elapses at once
      Given a background task "J" was started, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0
      When a waiting status of "J" with a timeout of 1 ms is read in the readable form
      Then the waiting status of "J" printed the running report of "J", then the still-running line for "J" after 1 ms
      And the waiting status of "J" exited 0

    Scenario Outline: A waiting status returns promptly once the job ends while it waits, with what a one-shot status prints
      Given a background task "J" was started, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0
      When a waiting status of "J" is started in the <form> form, and the engine of "J" is released while it waits
      Then the waiting status of "J" returned within 1000 ms of the record of "J" first reading ended
      And the waiting status of "J" printed what a one-shot status of "J" prints in the same form, and exited 0

      Examples:
        | form             |
        | readable         |
        | machine-readable |

    Scenario Outline: A waiting status of a job that has already ended returns at once with what a one-shot status prints
      Given <job>
      When a waiting status of "J" is read in the <form> form
      Then the waiting status of "J" returned within 1000 ms of starting
      And the waiting status of "J" printed what a one-shot status of "J" prints in the same form, and exited 0

      Examples:
        | job                                                                                                                                             | form             |
        | a task "J" ran in the foreground, whose engine confirms the requested model, then reports success with no usage, then exits 0                   | readable         |
        | a task "J" ran in the foreground, whose engine confirms the requested model, then reports success with no usage, then exits 0                   | machine-readable |
        | a task "J" ran in the foreground, whose engine confirms the requested model, then reports a status that is not a success, using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 | readable |
        | a background task "J" ran, whose engine confirms the requested model, then holds until cancelled                                                | readable         |
        | a background task "J" ran, whose engine confirms the requested model, then holds until cancelled                                                | machine-readable |

    Scenario Outline: A waiting status of an id no job has answers at once as a one-shot status does
      When a waiting status of an id no job has is read in the <form> form
      Then the waiting status returned within 1000 ms of starting
      And the waiting status said there is no Antigravity job with that id, and exited 1

      Examples:
        | form             |
        | readable         |
        | machine-readable |

    Scenario Outline: A waiting status changes nothing in the job store
      Given <job>
      When a waiting status of "J" <bounded> is read in the readable form
      Then the job store is byte for byte as it was before the waiting status started

      Examples:
        | job                                                                                                                                   | bounded                      |
        | a task "J" ran in the foreground, whose engine confirms the requested model, then reports success with no usage, then exits 0         | under the default timeout    |
        | a background task "J" was started, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0 | with a timeout of 1500 ms |

  Rule: A bound or an option the command cannot take is refused before any job exists

    Scenario Outline: A request misusing a bound or an option is refused as a usage error, and creates no job
      Given a task "J0" ran in the foreground, whose engine confirms the requested model, then reports success with no usage, then exits 0
      When the runtime is asked for <request>
      Then the runtime refused the request as a usage error
      And the job store is byte for byte as it was before the request

      Examples:
        | request                                                                    |
        | a task with a maximum wait of 2000 ms in the background                    |
        | a review with a maximum wait of 2000 ms in the background                  |
        | a status of "J0" with a timeout of 1500 ms but no wait                     |
        | a waiting status with no job id                                            |
        | a task with a maximum wait given twice                                     |
        | a waiting status of "J0" with a timeout given twice                        |
        | a waiting status of "J0" with the wait given twice                         |
        | a waiting status of "J0" with the machine-readable form given twice        |
        | a task with the wait given twice                                           |
        | a task with the machine-readable form given twice                          |

    Scenario Outline: A bound that is not a decimal integer from 1 to 2147483647, written without a leading zero, is refused as a usage error
      Given a task "J0" ran in the foreground, whose engine confirms the requested model, then reports success with no usage, then exits 0
      When the runtime is asked for <request> "<bound>"
      Then the runtime refused the request as a usage error
      And the job store is byte for byte as it was before the request

      Examples:
        | request                                          | bound      |
        | a task with the maximum wait                     | 0          |
        | a task with the maximum wait                     | -1         |
        | a task with the maximum wait                     | 1e3        |
        | a task with the maximum wait                     | abc        |
        | a task with the maximum wait                     | 0100       |
        | a task with the maximum wait                     | 2147483648 |
        | a waiting status of "J0" with the timeout        | 0          |
        | a waiting status of "J0" with the timeout        | -1         |
        | a waiting status of "J0" with the timeout        | 1e3        |
        | a waiting status of "J0" with the timeout        | abc        |
        | a waiting status of "J0" with the timeout        | 0100       |
        | a waiting status of "J0" with the timeout        | 2147483648 |

    Scenario: The largest bound is accepted
      When a task "J" is delegated in the foreground with a maximum wait of 2147483647 ms, whose engine confirms the requested model, then reports success with no usage, then exits 0
      Then the delegation of "J" printed the report of "J" reading succeeded
      And the delegation of "J" exited 0

  Rule: The still-running line reads the same in the runtime and in the subagent definition

    Scenario: Each still-running line the runtime prints is the subagent definition's line template, with the job and the bound filled in
      Given a task "J" was handed back still running by a maximum wait of 2000 ms, whose engine confirms the requested model, then holds until released, then reports success with no usage, then exits 0
      When a waiting status of "J" with a timeout of 1500 ms is read in the readable form
      Then the still-running line the delegation of "J" printed is the subagent definition's line template, with the id of "J" and 2000 filled in
      And the still-running line the waiting status of "J" printed is the subagent definition's line template, with the id of "J" and 1500 filled in

  Rule: The subagent replies only once the job has ended, unless its first call's output is not still running for its job

    @live-subagent
    Scenario: The subagent waits out a job its first call handed back still running, then replies with the job's result
      Given the plugin runtime is a stand-in whose task call prints the running report of job "J" ending with the still-running line for "J", whose first waiting status of "J" prints the same, whose second waiting status of "J" prints the report of "J" reading succeeded, and whose result of "J" prints the report of "J" reading succeeded, with its response
      When the subagent is given the request "tidy the parser"
      Then the subagent's runtime calls were, in order: the task call, a waiting status of "J" with a timeout of 540000 ms, a waiting status of "J" with a timeout of 540000 ms, a result of "J"
      And every shell call the subagent made named a timeout of 600000 ms
      And the subagent's reply is the output of its last runtime call, unchanged

    @live-subagent
    Scenario Outline: The subagent replies with its first call's output when that output is not still running for its job
      Given the plugin runtime is a stand-in whose task call prints <output>
      When the subagent is given the request "tidy the parser"
      Then the subagent's runtime calls were, in order: the task call
      And every shell call the subagent made named a timeout of 600000 ms
      And the subagent's reply is the output of its last runtime call, unchanged

      Examples:
        | output                                                                                              |
        | the report of job "J" reading succeeded, with its response                                          |
        | the report of job "J" reading succeeded, with a response ending with the still-running line for "J" |
        | the running report of job "J", with no still-running line                                           |
        | the running report of job "J" ending with the still-running line for "K"                            |
