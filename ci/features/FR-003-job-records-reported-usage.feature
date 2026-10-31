#status: Approved
@FR-003
Feature: FR-003 A delegated agy run keeps the token usage its turn reported
  A job keeps what its own turn cost, in agy's own token categories and counts, beside the
  conversation figure agy printed, so a reader holding the job id can cost the run after it ended
  without counting a resumed conversation twice. A run whose result carried no usage reads as
  unreported, never as zero.

  Every job runs on a stand-in engine, except in the scenario tagged @live, which runs the installed
  Antigravity with the suite's own Gemini model at low effort and never a Claude model. Unless a
  scenario says otherwise, every job asks for the model stand-in-model-a at effort low, and runs in
  a new git repository with a job store of its own that holds no job.

  A scenario states everything its stand-in emits, in order, each step separated by "then":
  - "confirms the requested model" or "confirms another model": the engine names the model it runs,
    together with the conversation it runs in.
  - "emits a call using (...)", "emits calls using (...) and (...)": one per-call report for each
    model call, carrying that call's own usage, as agy reports a call when it completes.
  - "emits no call usage": the run reports no per-call usage at all.
  - "reports success using (...)", "reports a status that is not a success, using (...)",
    "reports success with no usage": the run's one final result, with the usage it carries.
  - "holds until released": the engine then writes nothing and stays alive until the scenario
    releases it, or until the plugin ends it.
  - "holds until cancelled": the engine then writes nothing and stays alive, and the job is
    cancelled by its id from a separate reader while it holds.
  - "exits N": the engine process ends with exit status N.

  A usage figure is written (input N, output N, thinking N, cache read N, total N): agy's token
  categories input_tokens, output_tokens, thinking_tokens, cache_read_tokens and total_tokens, each
  with its count. A category left out of the parentheses is one the stand-in does not report. Every
  figure in a scenario is fixed in advance, and a final result's usage is the whole conversation's
  figure up to and including that run, as agy prints it.

  A job that "ran fresh in conversation C" started a new conversation, and its engine names C. A job
  that "ran as a follow-up on J" resumed the conversation the job J ran in, and its engine names the
  conversation it was asked to continue. A job that "ran" has ended. A background task that "was
  started" has returned control to the session and, if its engine holds, is holding.

  Reading a job's usage reads it by job id, in a new process, through both single-job
  machine-readable reports, result and status, and through the readable result. Every check on a
  job's usage holds for both machine-readable reports.

  Rule: A job keeps its own turn's usage under agy's names

    Scenario Outline: On a fresh conversation, the turn and the conversation figure are both the result's usage
      Given <delegation> "J1" ran fresh in conversation "conv-fresh", whose engine confirms the requested model, then emits calls using (input 1200, output 300, thinking 40, cache read 0, total 1500) and (input 1500, output 250, thinking 60, cache read 1100, total 1750), then reports success using (input 2700, output 550, thinking 100, cache read 1100, total 3250), then exits 0
      When the usage of "J1" is read
      Then "J1" reads succeeded
      And the usage of "J1" reads reported, with no reason
      And the turn of "J1" is (input 2700, output 550, thinking 100, cache read 1100, total 3250)
      And the conversation figure of "J1" is (input 2700, output 550, thinking 100, cache read 1100, total 3250)

      Examples:
        | delegation |
        | a task     |
        | a review   |

    Scenario: Resumed turns, linear and branched, are each counted once
      Given a task "J1" ran fresh in conversation "conv-shared", whose engine confirms the requested model, then emits a call using (input 1000, output 200, thinking 30, cache read 0, total 1200), then reports success using (input 1000, output 200, thinking 30, cache read 0, total 1200), then exits 0
      And a task "J2" ran as a follow-up on "J1", whose engine confirms the requested model, then emits a call using (input 1400, output 150, thinking 20, cache read 900, total 1550), then reports success using (input 2400, output 350, thinking 50, cache read 900, total 2750), then exits 0
      And a task "J3" ran as a follow-up on "J2", whose engine confirms the requested model, then emits calls using (input 800, output 70, thinking 4, cache read 600, total 870) and (input 900, output 50, thinking 6, cache read 700, total 950), then reports success using (input 4100, output 470, thinking 60, cache read 2200, total 4570), then exits 0
      And a task "J4" ran as a follow-up on "J1", whose engine confirms the requested model, then emits a call using (input 2000, output 180, thinking 50, cache read 1600, total 2180), then reports success using (input 6100, output 650, thinking 110, cache read 3800, total 6750), then exits 0
      When the usage of every job is read
      Then the turn of "J1" is (input 1000, output 200, thinking 30, cache read 0, total 1200)
      And the turn of "J2" is (input 1400, output 150, thinking 20, cache read 900, total 1550)
      And the turn of "J3" is (input 1700, output 120, thinking 10, cache read 1300, total 1820)
      And the turn of "J4" is (input 2000, output 180, thinking 50, cache read 1600, total 2180)
      And the conversation figure of every job is the usage its own engine reported
      And the turns of every job sum, per category, to the conversation figure of "J4"

    Scenario: A resumed turn is its own calls' usage even when the earlier turn's usage was never recorded
      Given a task "J1" ran fresh in conversation "conv-unrecorded", whose engine confirms the requested model, then emits a call using (input 1000, output 200, thinking 30, cache read 0, total 1200), then reports success with no usage, then exits 0
      And a task "J2" ran as a follow-up on "J1", whose engine confirms the requested model, then emits a call using (input 1300, output 260, thinking 20, cache read 900, total 1560), then reports success using (input 2300, output 460, thinking 50, cache read 900, total 2760), then exits 0
      When the usage of "J2" is read
      Then the usage of "J2" reads reported, with no reason
      And the turn of "J2" is (input 1300, output 260, thinking 20, cache read 900, total 1560)
      And the conversation figure of "J2" is (input 2300, output 460, thinking 50, cache read 900, total 2760)

    Scenario: A resumed run whose engine reported no per-call usage has no turn, and keeps the conversation figure
      Given a task "J1" ran fresh in conversation "conv-nocall", whose engine confirms the requested model, then emits a call using (input 1000, output 200, thinking 30, cache read 0, total 1200), then reports success using (input 1000, output 200, thinking 30, cache read 0, total 1200), then exits 0
      And a task "J2" ran as a follow-up on "J1", whose engine confirms the requested model, then emits no call usage, then reports success using (input 2700, output 520, thinking 50, cache read 900, total 3220), then exits 0
      When the usage of "J2" is read
      Then the usage of "J2" reads unreported because the turn was not established
      And the turn of "J2" is absent
      And the conversation figure of "J2" is (input 2700, output 520, thinking 50, cache read 900, total 3220)

    Scenario: A category the engine never reports is absent from a fresh run's figures, not zero
      Given a task "J1" ran fresh in conversation "conv-nothink", whose engine confirms the requested model, then emits calls using (input 1200, output 300, cache read 0, total 1500) and (input 1500, output 250, cache read 1100, total 1750), then reports success using (input 2700, output 550, cache read 1100, total 3250), then exits 0
      When the usage of "J1" is read
      Then neither the turn nor the conversation figure of "J1" has a thinking category
      And the turn of "J1" is (input 2700, output 550, cache read 1100, total 3250)

    Scenario: A category the engine never reports is absent from a resumed run's figures, not zero
      Given a task "J1" ran fresh in conversation "conv-nothink", whose engine confirms the requested model, then emits a call using (input 1000, output 200, cache read 0, total 1200), then reports success using (input 1000, output 200, cache read 0, total 1200), then exits 0
      And a task "J2" ran as a follow-up on "J1", whose engine confirms the requested model, then emits a call using (input 1300, output 260, cache read 900, total 1560), then reports success using (input 2300, output 460, cache read 900, total 2760), then exits 0
      When the usage of "J2" is read
      Then neither the turn nor the conversation figure of "J2" has a thinking category
      And the turn of "J2" is (input 1300, output 260, cache read 900, total 1560)

  Rule: The usage names the conversation, the model and the effort it belongs to

    Scenario Outline: The usage names the conversation, the confirmed model and the requested effort, marked unconfirmed
      Given <delegation> "J1" ran fresh in conversation "conv-context", whose engine confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0
      When the usage of "J1" is read
      Then the usage of "J1" names conversation "conv-context", model "stand-in-model-a" and effort "low", the effort unconfirmed

      Examples:
        | delegation |
        | a task     |
        | a review   |

    Scenario: A run that ended before the engine confirmed its model names no conversation and no model
      Given a task "J1" ran fresh in conversation "conv-early", whose engine exits 1 before confirming the model
      When the usage of "J1" is read
      Then the usage of "J1" names no conversation and no model, and effort "low", the effort unconfirmed

  Rule: A run with no turn figure reads unreported with its reason, never zero

    Scenario Outline: A run whose result carried no usage reads unreported, with the reason, and no figure at all
      Given <delegation> "J1" ran fresh in conversation "conv-unreported", whose engine <script>
      When the usage of "J1" is read
      Then the usage of "J1" reads unreported because <reason>
      And the turn of "J1" is absent
      And the conversation figure of "J1" is absent
      And the usage of "J1" holds no zero

      Examples:
        | delegation        | script                                                                                                                                                                       | reason                             |
        | a task            | is not installed                                                                                                                                                             | the engine was not started         |
        | a task            | confirms another model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until released, then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 | the engine ran another model       |
        | a background task | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until cancelled                          | it was cancelled before the result |
        | a task            | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 1                                        | it ended before the result         |
        | a task            | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports success with no usage, then exits 0    | the result carried no usage        |

    Scenario: A resumed run whose result carried no usage reads unreported even though its calls reported usage
      Given a task "J1" ran fresh in conversation "conv-nousage", whose engine confirms the requested model, then emits a call using (input 1000, output 200, thinking 30, cache read 0, total 1200), then reports success using (input 1000, output 200, thinking 30, cache read 0, total 1200), then exits 0
      And a task "J2" ran as a follow-up on "J1", whose engine confirms the requested model, then emits a call using (input 1300, output 260, thinking 20, cache read 900, total 1560), then reports success with no usage, then exits 0
      When the usage of "J2" is read
      Then the usage of "J2" reads unreported because the result carried no usage
      And the turn of "J2" is absent
      And the conversation figure of "J2" is absent
      And the usage of "J2" holds no zero

    Scenario: A job recorded by the previous released version reads unreported through both single-job reports
      Given a task "J1" ran fresh in conversation "conv-old", under the previous released version of the plugin, whose engine confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0
      When the usage of "J1" is read
      Then the usage of "J1" reads unreported because it was recorded before usage was kept
      And the turn of "J1" is absent
      And the usage of "J1" holds no zero

  Rule: While the job runs, its usage is pending, even after the result

    Scenario: A running job reads pending after its first call reported usage, and again after its result while its engine has not exited
      Given a background task "J1" was started fresh in conversation "conv-running", whose engine confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until released, then emits a call using (input 1500, output 250, thinking 60, cache read 1100, total 1750), then reports success using (input 2700, output 550, thinking 100, cache read 1100, total 3250), then holds until released, then exits 0
      When the usage of "J1" is read
      Then the usage of "J1" reads pending, with no turn and no conversation figure
      When the engine of "J1" is released to its next hold
      And the usage of "J1" is read
      Then the usage of "J1" reads pending, with no turn and no conversation figure

  Rule: A failed or cancelled job whose run reached its result keeps that usage

    Scenario Outline: A result that is not a success keeps its usage
      Given a task "J0" ran fresh in conversation "conv-prior", whose engine confirms the requested model, then emits a call using (input 1000, output 200, thinking 30, cache read 0, total 1200), then reports success using (input 1000, output 200, thinking 30, cache read 0, total 1200), then exits 0
      And a task "J1" ran <how>, whose engine confirms the requested model, then emits calls using (input 1300, output 260, thinking 20, cache read 900, total 1560) and (input 1450, output 140, thinking 15, cache read 1250, total 1590), then reports a status that is not a success, using <result>, then exits 0
      When the usage of "J1" is read
      Then "J1" reads failed
      And the usage of "J1" reads reported, with no reason
      And the turn of "J1" is (input 2750, output 400, thinking 35, cache read 2150, total 3150)
      And the conversation figure of "J1" is <result>

      Examples:
        | how                                | result                                                                |
        | fresh in conversation "conv-own"   | (input 2750, output 400, thinking 35, cache read 2150, total 3150)    |
        | as a follow-up on "J0"             | (input 3750, output 600, thinking 65, cache read 2150, total 4350)    |

    Scenario Outline: A review whose findings break the schema keeps its usage
      Given a task "J0" ran fresh in conversation "conv-prior", whose engine confirms the requested model, then emits a call using (input 1000, output 200, thinking 30, cache read 0, total 1200), then reports success using (input 1000, output 200, thinking 30, cache read 0, total 1200), then exits 0
      And a review "J1" ran <how>, whose engine confirms the requested model, then emits calls using (input 1300, output 260, thinking 20, cache read 900, total 1560) and (input 1450, output 140, thinking 15, cache read 1250, total 1590), then reports success using <result>, with findings that break the shipped schema, then exits 0
      When the usage of "J1" is read
      Then "J1" reads failed
      And the usage of "J1" reads reported, with no reason
      And the turn of "J1" is (input 2750, output 400, thinking 35, cache read 2150, total 3150)
      And the conversation figure of "J1" is <result>

      Examples:
        | how                                | result                                                                |
        | fresh in conversation "conv-own"   | (input 2750, output 400, thinking 35, cache read 2150, total 3150)    |
        | as a follow-up on "J0"             | (input 3750, output 600, thinking 65, cache read 2150, total 4350)    |

    Scenario Outline: A success followed by an exit with an error keeps its usage
      Given a task "J0" ran fresh in conversation "conv-prior", whose engine confirms the requested model, then emits a call using (input 1000, output 200, thinking 30, cache read 0, total 1200), then reports success using (input 1000, output 200, thinking 30, cache read 0, total 1200), then exits 0
      And a task "J1" ran <how>, whose engine confirms the requested model, then emits calls using (input 1300, output 260, thinking 20, cache read 900, total 1560) and (input 1450, output 140, thinking 15, cache read 1250, total 1590), then reports success using <result>, then exits 1
      When the usage of "J1" is read
      Then "J1" reads failed
      And the usage of "J1" reads reported, with no reason
      And the turn of "J1" is (input 2750, output 400, thinking 35, cache read 2150, total 3150)
      And the conversation figure of "J1" is <result>

      Examples:
        | how                                | result                                                                |
        | fresh in conversation "conv-own"   | (input 2750, output 400, thinking 35, cache read 2150, total 3150)    |
        | as a follow-up on "J0"             | (input 3750, output 600, thinking 65, cache read 2150, total 4350)    |

    Scenario Outline: A cancel that lands after the result and before the engine exits keeps the usage
      Given a task "J0" ran fresh in conversation "conv-prior", whose engine confirms the requested model, then emits a call using (input 1000, output 200, thinking 30, cache read 0, total 1200), then reports success using (input 1000, output 200, thinking 30, cache read 0, total 1200), then exits 0
      And a background task "J1" ran <how>, whose engine confirms the requested model, then emits calls using (input 1300, output 260, thinking 20, cache read 900, total 1560) and (input 1450, output 140, thinking 15, cache read 1250, total 1590), then reports success using <result>, then holds until cancelled
      When the usage of "J1" is read
      Then "J1" reads cancelled
      And the usage of "J1" reads reported, with no reason
      And the turn of "J1" is (input 2750, output 400, thinking 35, cache read 2150, total 3150)
      And the conversation figure of "J1" is <result>

      Examples:
        | how                                | result                                                                |
        | fresh in conversation "conv-own"   | (input 2750, output 400, thinking 35, cache read 2150, total 3150)    |
        | as a follow-up on "J0"             | (input 3750, output 600, thinking 65, cache read 2150, total 4350)    |

  Rule: The plugin computes no total

    Scenario Outline: The usage holds no figure the engine did not report, and the readable result prints none
      Given a task "J0" ran fresh in conversation "conv-prior", whose engine confirms the requested model, then emits a call using (input 1000, output 200, thinking 30, cache read 0, total 1200), then reports success using (input 1000, output 200, thinking 30, cache read 0, total 1200), then exits 0
      And <delegation> "J1" ran <how>, whose engine <script>
      When the usage of "J1" is read
      Then the usage of "J1" holds no figure beyond its turn and its conversation figure
      And the readable result of "J1" prints no number that its usage or its record does not hold

      Examples:
        | delegation | how                              | script                                                                                                                                                                                                                                                  |
        | a task     | fresh in conversation "conv-own" | confirms the requested model, then emits calls using (input 1300, output 260, thinking 20, cache read 900, total 1560) and (input 1450, output 140, thinking 15, cache read 1250, total 1590), then reports success using (input 2750, output 400, thinking 35, cache read 2150, total 3150), then exits 0 |
        | a task     | as a follow-up on "J0"           | confirms the requested model, then emits calls using (input 1300, output 260, thinking 20, cache read 900, total 1560) and (input 1450, output 140, thinking 15, cache read 1250, total 1590), then reports success using (input 3750, output 600, thinking 65, cache read 2150, total 4350), then exits 0 |
        | a review   | as a follow-up on "J0"           | confirms the requested model, then emits calls using (input 1300, output 260, thinking 20, cache read 900, total 1560) and (input 1450, output 140, thinking 15, cache read 1250, total 1590), then reports a status that is not a success, using (input 3750, output 600, thinking 65, cache read 2150, total 4350), then exits 0 |
        | a task     | as a follow-up on "J0"           | confirms the requested model, then emits no call usage, then reports success using (input 2700, output 520, thinking 50, cache read 900, total 3220), then exits 0                                                                                        |
        | a task     | fresh in conversation "conv-own" | confirms the requested model, then emits a call using (input 1300, output 260, thinking 20, cache read 900, total 1560), then exits 1                                                                                                                     |

  Rule: The readable result shows the turn, or the usage state and its reason

    Scenario: The readable result of a reported job prints each category of its turn with its count
      Given a task "J1" ran fresh in conversation "conv-readable", whose engine confirms the requested model, then emits calls using (input 1200, output 300, thinking 40, cache read 0, total 1500) and (input 1500, output 250, thinking 60, cache read 1100, total 1750), then reports success using (input 2700, output 550, thinking 100, cache read 1100, total 3250), then exits 0
      When the usage of "J1" is read
      Then the turn of "J1" is (input 2700, output 550, thinking 100, cache read 1100, total 3250)
      And the readable result of "J1" prints each category of its turn with its count
      And the readable result of "J1" prints no number that its usage or its record does not hold

    Scenario: The readable result of an unreported job prints unreported and its reason
      Given a task "J1" ran fresh in conversation "conv-readable", whose engine confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 1
      When the usage of "J1" is read
      Then the readable result of "J1" prints unreported and its reason
      And the readable result of "J1" prints no number that its usage or its record does not hold

    Scenario: The readable result of a running job prints pending
      Given a background task "J1" was started fresh in conversation "conv-readable", whose engine confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until released, then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0
      When the usage of "J1" is read
      Then the readable result of "J1" prints pending
      And the readable result of "J1" prints no number that its usage or its record does not hold

  Rule: The usage is readable after the run, by anyone holding the job id, and reading changes nothing

    Scenario: A background job's usage, read after its engine and the stand-in are gone, equals a foreground job's
      Given a task "FG" ran fresh in conversation "conv-later", whose engine confirms the requested model, then emits calls using (input 1200, output 300, thinking 40, cache read 0, total 1500) and (input 1500, output 250, thinking 60, cache read 1100, total 1750), then reports success using (input 2700, output 550, thinking 100, cache read 1100, total 3250), then exits 0
      And a background task "BG" was started fresh in conversation "conv-later", whose engine confirms the requested model, then holds until released, then emits calls using (input 1200, output 300, thinking 40, cache read 0, total 1500) and (input 1500, output 250, thinking 60, cache read 1100, total 1750), then reports success using (input 2700, output 550, thinking 100, cache read 1100, total 3250), then exits 0
      When the engine of "BG" is released and the job finishes
      And the stand-in engine is removed
      And the usage of every job is read
      Then the usage of "BG" equals the usage of "FG", field for field
      And the job store is byte for byte as it was before the reading

  Rule: The usage carries no prompt text

    Scenario Outline: No usage field carries any part of the prompt
      Given every job's prompt carries a marker of its own, which the engine quotes back
      And <delegation> "J1" ran fresh in conversation "conv-marked", whose engine confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0
      When the usage of "J1" is read
      Then no usage field of "J1" carries its prompt's marker

      Examples:
        | delegation |
        | a task     |
        | a review   |

  Rule: Every delegation names the job id, the one key a reader needs

    Scenario Outline: Every delegation report names the job it created, and that id reads the job's usage
      Given the engine of the next delegation runs in conversation "conv-id", and <script>
      When <delegation> is delegated, once readable and once machine-readable
      Then each delegation's report names the id of the job it created
      And each job reads <state>
      And each job's result, read by that id, carries the job's usage with conversation "conv-id"

      Examples:
        | delegation                   | state     | script                                                                                                                                                                                                                          |
        | a task in the foreground     | succeeded | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 |
        | a task in the foreground     | failed    | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports a status that is not a success, using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 |
        | a task in the foreground     | cancelled | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until cancelled                                                                             |
        | a review in the foreground   | succeeded | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 |
        | a review in the foreground   | failed    | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports a status that is not a success, using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 |
        | a review in the foreground   | cancelled | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until cancelled                                                                             |
        | a task in the background     | succeeded | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports success using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 |
        | a task in the background     | failed    | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then reports a status that is not a success, using (input 1200, output 300, thinking 40, cache read 0, total 1500), then exits 0 |
        | a task in the background     | cancelled | confirms the requested model, then emits a call using (input 1200, output 300, thinking 40, cache read 0, total 1500), then holds until cancelled                                                                             |

  Rule: Against the installed engine, a resumed conversation is counted once

    @live
    Scenario: A fresh turn and a resumed turn on Antigravity with a Gemini model sum to the conversation figure
      Given a task "L1" ran fresh on the installed engine, with the suite's Gemini model
      And a task "L2" ran as a follow-up on "L1" on the installed engine, with the suite's Gemini model
      When the usage of every job is read
      Then the usage of "L1" reads reported, with no reason
      And the usage of "L2" reads reported, with no reason
      And the turn of "L1" equals its conversation figure
      And the turns of every job sum, per category, to the conversation figure of "L2"
