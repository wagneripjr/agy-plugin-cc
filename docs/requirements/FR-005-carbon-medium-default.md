---
id: FR-005
type: Requirement
status: Done
title: "FR-005: A delegation naming no model runs on Gemini 4 Carbon at medium effort"
description: The plugin's documented and shipped default engine settings move from gemini-4-argon at medium to gemini-4-carbon at medium; a caller's explicit model and effort reach the engine unchanged.
derives-from: [hub:R-121]
adrs: [ADR-001]
specs: [ci/features/FR-005-*.feature, ci/test-fr005-*.mjs]
---
# FR-005: A delegation naming no model runs on Gemini 4 Carbon at medium effort

**Raised**: 2026-11-11

A `task` or `review` that names no `--model` asks agy for `gemini-4-argon`, and one that names no
`--effort` asks for `medium`. The operator ruled that Carbon at medium is the better engine for
coding, so a delegation that leaves the choice to the plugin should run on `gemini-4-carbon` at
`medium`.

## Source

Hub R-121 (Antigravity is a delegation target beside Codex), hub commit `f466ccd`. The operator
typed this in the hub session, and the hub relayed it verbatim: "also for gemini agy we need to fix
model to carbon med effort as its best for coding". On 2026-11-11 the operator confirmed the scope in
this repository's session: only the default changes, and a caller's explicit model and effort run
exactly as asked.

The hub also reported the evidence behind the ruling. These figures were read by the hub, not
measured here. On the FrontierCode 2.0 chart at
`https://www.anthropic.com/claude-fable-and-mythos-5-2`, read on 2026-11-11, Carbon scores 41.1%
at 5.16 USD a task at medium, 38.4% at 5.83 USD at high, and 32.4% at 5.49 USD at low. The page
gives no coding figure for Argon.

This item is an FR, not a bug. FR-001 left the default model and effort to this repository
("Open for this repository"), and `gemini-4-argon` was a correct reading of that. Moving the
default is a change of behaviour.

Measured at `e540e22` (plugin 0.4.0): `DEFAULT_SETTINGS` in `plugins/agy/scripts/lib/engine.mjs`
reads `{ model: 'gemini-4-argon', effort: 'medium' }`. `delegate()` in
`plugins/agy/scripts/agy-companion.mjs` falls back to it for the model and the effort separately.
`plugins/agy/README.md` documents the pair under "Engine settings".

## Frozen interfaces

These are agy's interfaces, measured here on 2026-11-11 against `agy` 1.5.6. Each probe was one
fresh `--print` turn with `--output-format stream-json --mode plan`, except the resume probe below.

- `agy models` lists `gemini-4-carbon-medium`, `gemini-4-carbon-high` and `gemini-4-carbon-low`.
  Those ids carry the effort. The same listing holds `gemini-4-argon-medium`, `-high` and `-low`.
  A delegation that names no model has always been run with `--model gemini-4-argon` and a
  separate `--effort`. An explicit model is passed as given.
- `--model gemini-4-carbon --effort medium` runs: `init.model` reads `gemini-4-carbon`, and
  `result.status` reads `SUCCESS`.
- `--model gemini-4-carbon --effort high` also runs with `init.model` `gemini-4-carbon`. On the same
  one-word prompt its one response step reported 3525 thinking tokens. The medium run's first
  response step reported 353. That is one run at each effort and an observation, not a measurement
  of what `--effort` does. `init` still does not report the effort (FR-001).
- Carbon at medium under `--mode plan` took a tool step in both medium probes, on the bare id and on
  the suffixed one. It was a `write_file` to
  `~/.gemini/antigravity-cli/brain/<conversation_id>/implementation_plan.md`, followed by a second
  `agent_response`. That file is in agy's own state directory, not the workspace. The Argon-medium
  and Carbon-high probes took no tool step.
- `--model gemini-4-carbon-medium --effort medium` also runs. Its `init.model` repeats the id given
  (`gemini-4-carbon-medium`). In every probe `init.model` was the requested id, so it confirms the
  id agy accepted and never the effort. A suffixed id with a different effort, such as
  `gemini-4-carbon-high --effort medium`, was not probed.
- A resume across models works. `--conversation <id> --model gemini-4-carbon --effort medium`,
  without `--mode plan`, continued a conversation started on `gemini-4-argon`. `init.model` read
  `gemini-4-carbon`, the conversation id was unchanged, `result.status` read `SUCCESS`, and the
  turn's steps were appended to the same conversation file after the first turn's. A review
  follow-up across models (with `--mode plan`) was not probed.
- Re-measured on 2026-12-22 against `agy` 1.6.2: `--model gemini-4-carbon` at `--effort medium` and
  `--effort low` still succeed with `init.model` reading `gemini-4-carbon` and `result.status`
  reading `SUCCESS`, and `init` still omits effort. Carbon at `low` under `--mode plan` also took a
  `write_file` step into agy's brain directory (`~/.gemini/antigravity-cli/brain/<conversation_id>/`).
  `gemini-4-argon` is now absent from `agy models` and rejected with exit `1` when paired with
  `--effort`. BUG-002 completed the FR-001 and ADR-001 probe re-measurement on `agy` 1.6.2.

## Contract

1. **The documented defaults are Carbon at medium.** `plugins/agy/README.md` states, under "Engine
   settings", `` Default model: `gemini-4-carbon` `` and `` Default effort: `medium` ``. That is the
   form FR-001's acceptance reads.
2. **A delegation that names no model asks for `gemini-4-carbon`**, and one that names no effort
   asks for `medium`. The fallback works on each setting alone. A delegation that names only an
   effort gets the default model, and one that names only a model gets the default effort. A
   follow-up (`--resume <job-id>`) is a delegation like any other. One that names no model gets the default, not the earlier job's model, so a follow-up on a
   job made under 0.4.0's Argon default continues that conversation on Carbon.
3. **A caller's explicit model and effort reach the engine unchanged.** The plugin does not rewrite,
   map or validate them. That includes `gemini-4-argon`, an id that carries its own effort, such
   as `gemini-4-carbon-high`, and a value agy does not list.
4. **Model confirmation is unchanged.** FR-001 contract 1 still holds: `init.model` must equal the
   requested model, or the run is failed with a reason naming both. A default run is therefore
   confirmed only when agy reports `gemini-4-carbon`. The effort stays recorded as requested and
   unconfirmed.

## Acceptance

- **Documented defaults.** The README states `` Default model: `gemini-4-carbon` `` and
  `` Default effort: `medium` `` under "Engine settings", and no other default model or effort.
- **Defaults on a stand-in engine.** On a stand-in engine, a task that names neither setting
  records an argv containing `--model gemini-4-carbon` and `--effort medium`. So does a review.
  Each result carries the settings `gemini-4-carbon` and `medium`.
- **Each fallback alone.** On a stand-in engine, a task naming only `--effort low` is asked for
  `gemini-4-carbon` and `low`. A task naming only `--model gemini-4-argon` is asked for
  `gemini-4-argon` and `medium`.
- **Explicit settings untouched.** On a stand-in engine, a task naming `--model gemini-4-carbon-high
  --effort high` is asked for exactly that model and effort. So is a task naming a model and an
  effort that agy does not list, such as `--model stand-in-model-x --effort stand-in-effort-y`.
- **Follow-up takes the default.** On a stand-in engine, a task that names `--model gemini-4-argon`
  is followed by a `--resume` of that job naming no model or effort. The follow-up is asked for
  `gemini-4-carbon` and `medium`, with `--conversation` naming the first job's conversation.
- **Default on the installed engine.** One review is delegated on the installed agy, naming no
  model or effort, in a project like FR-001's: a new git repository whose one commit holds the planted
  defect. The review ends succeeded and verified. Its result reads model `gemini-4-carbon` confirmed
  and effort `medium` unconfirmed, and its findings satisfy the shipped findings schema. The project
  is left untouched, as FR-001's Acceptance defines it. This is the only run of this suite on the
  installed engine.
- **Suites.** FR-001, FR-002, FR-003 and FR-004 stay green.

## Out of scope

- Mapping a bare model and an effort onto agy's effort-carrying ids, or the reverse.
- Confirming the effort agy ran. agy does not report it (FR-001), and the thinking-token difference
  above is an observation, not a confirmation.
- The models FR-001 to FR-004's own suites run on the installed engine. They name their own model
  and effort.
- Re-measuring FR-001's and ADR-001's probes on agy 1.5.6 beyond what this document lists. That is
  BUG-002.
- How agy handles a suffixed id paired with a different effort. The plugin passes both unchanged
  (contract 3).
