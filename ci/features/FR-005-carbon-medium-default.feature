#status: Approved
@FR-005
Feature: FR-005 A delegation naming no model runs on Gemini 4 Carbon at medium effort
  A delegation that leaves the engine settings to the plugin should run on gemini-4-carbon at
  medium effort. A caller's own model and effort should reach the engine exactly as given.

  A project is a new git repository with one commit holding math.mjs, whose add(a, b) returns
  a - b on line 2 (the planted defect), a correct strings.mjs, and a README.md, as in FR-001.
  Every delegation is made from a session like FR-001's, in a project of its own.

  Antigravity is a stand-in engine unless a scenario is tagged @installed-engine. The stand-in
  completes its work normally and reports, as the model it ran, the model it was asked for.

  The scenarios tagged @installed-engine check one review on the installed Antigravity, which
  names no model or effort. That review runs once per suite run, and each tagged scenario checks
  one fact of it. It is the only run of this suite on the installed engine.

  Rule: The plugin documents Carbon at medium as its only defaults

    Scenario: The plugin documents gemini-4-carbon at medium as its default engine settings, and no other default
      Then the plugin documents its default model as "gemini-4-carbon" and its default effort as "medium", and no other default model or effort

  Rule: A delegation that names neither setting asks for Carbon at medium

    Scenario Outline: A <leg> naming neither setting is asked for gemini-4-carbon at medium
      Given a project with the planted defect
      When a <leg> naming no model or effort is delegated to Antigravity
      Then the engine was asked for model "gemini-4-carbon" and effort "medium"
      And the result carries model "gemini-4-carbon" and effort "medium"

      Examples:
        | leg    |
        | task   |
        | review |

  Rule: Each setting falls back to its default on its own

    Scenario Outline: A <leg> naming only its <setting> keeps it and takes the default for the other
      Given a project with the planted defect
      When a <leg> naming only its <setting> "<value>" is delegated to Antigravity
      Then the engine was asked for model "<model>" and effort "<effort>"

      Examples:
        | leg    | setting | value          | model           | effort |
        | task   | effort  | low            | gemini-4-carbon | low    |
        | task   | model   | gemini-4-argon | gemini-4-argon  | medium |
        | review | effort  | low            | gemini-4-carbon | low    |
        | review | model   | gemini-4-argon | gemini-4-argon  | medium |

  Rule: A caller's own settings reach the engine unchanged

    Scenario Outline: A <leg> naming model "<model>" and effort "<effort>" is asked for exactly those
      Given a project with the planted defect
      When a <leg> naming model "<model>" and effort "<effort>" is delegated to Antigravity
      Then the engine was asked for model "<model>" and effort "<effort>"

      Examples:
        | leg    | model                | effort            |
        | task   | gemini-4-carbon-high | high              |
        | task   | stand-in-model-x     | stand-in-effort-y |
        | review | gemini-4-carbon-high | high              |
        | review | stand-in-model-x     | stand-in-effort-y |

  Rule: A follow-up takes the default, not the earlier job's settings

    Scenario: A follow-up naming no settings on a job that ran on gemini-4-argon is asked for Carbon at medium in the same conversation
      Given a task job that named only the model "gemini-4-argon" ran in a project with the planted defect
      When a follow-up on that job naming no model or effort is delegated to Antigravity
      Then the engine was asked for model "gemini-4-carbon" and effort "medium"
      And the engine was asked to continue the earlier job's conversation

  Rule: On the installed engine, a review naming no settings runs on Carbon and the engine confirms it

    @installed-engine
    Scenario: The default review on the installed engine succeeds and proves its turn
      Given a review naming no model or effort ran on the installed Antigravity in a project with the planted defect
      Then the job reads succeeded, verified by the turn it ran in a new conversation

    @installed-engine
    Scenario: The default review on the installed engine ran the model the engine confirmed as gemini-4-carbon
      Given a review naming no model or effort ran on the installed Antigravity in a project with the planted defect
      Then the result reads model "gemini-4-carbon", confirmed by the engine

    @installed-engine
    Scenario: The default review on the installed engine records effort medium as asked and unconfirmed
      Given a review naming no model or effort ran on the installed Antigravity in a project with the planted defect
      Then the result reads effort "medium", unconfirmed by the engine

    @installed-engine
    Scenario: The default review on the installed engine returns findings in the shipped shape
      Given a review naming no model or effort ran on the installed Antigravity in a project with the planted defect
      Then the review's findings satisfy the shipped findings schema

    @installed-engine
    Scenario: The default review on the installed engine leaves the project untouched
      Given a review naming no model or effort ran on the installed Antigravity in a project with the planted defect
      Then the project is unchanged
