//status: Approved
export const DRIVER_MODULES = Object.freeze({
  defaultSettings: Object.freeze({ path: 'ci/drivers/fr005-default-settings-driver.mjs', factory: 'createDefaultSettingsDriver' }),
});

export const FACTORY_SIGNATURES = Object.freeze({
  createDefaultSettingsDriver: '(options: { repoRoot: string }) => Promise<DefaultSettingsDriver>',
});

export const ACCEPTANCE_DEFINITIONS = Object.freeze({
  source: 'docs/requirements/FR-005-carbon-medium-default.md, sections Contract and Acceptance; the driver measures each definition exactly as written there. The FR-001 driver modules under ci/drivers/ may be reused; nothing here changes what FR-001 measures.',
  fixture: "createProject makes one project as FR-001's ACCEPTANCE_DEFINITIONS.fixture defines it: a new git repository with one commit holding math.mjs with the planted defect, strings.mjs and README.md. Each call makes a new one.",
  session: "Every runtime invocation the driver starts is made from a session like FR-001's: the session environment FR-001's ACCEPTANCE_DEFINITIONS.sessionEnvironment defines, from the project's directory, with a job store and home of the driver's own.",
  runtime: 'The runtime is the working tree\'s plugins/agy/scripts/agy-companion.mjs, started as node with an argument list, never through a shell.',
  standIn: "A request whose engine is 'stand-in' runs with FR-001's stand-in engine at agy's place on the search path, behaving as FR-001's 'completes-normally': its init event reports, as its model, exactly the model its own argv asked for; it runs in a new conversation id, or in the one its argv asked it to continue; it ends with a SUCCESS result; on a review it returns findings that satisfy the shipped findings schema. It records the argv it received, as it received it.",
  installed: "A request whose engine is 'installed' runs with the agy found on the search path of the operator's session, unchanged. The driver observes that engine's argv and event stream as FR-001's driver does for the installed engine.",
  delegation: "delegate(request) starts one delegation as a new runtime process: the request's leg (task or review); --resume with the id of request.resume when present; --model with request.settings.model only when that member is present, and --effort with request.settings.effort only when that member is present, each decided on its own; --json; and, for a task, FR-001's task text after --. The driver never supplies a model or effort the request does not hold. It resolves once the job reads terminal. Before resolving it checks, from the runtime invocation it started, that the runtime was given a model option exactly when the request names a model and an effort option exactly when the request names an effort; any other argument list raises an InstrumentError, because the scenario would then not be testing the fallback it names.",
  engineAskedFor: "confirmEngineAskedFor(job, settings) reads the argv the job's one engine process received, as the engine itself recorded it, never the plugin's record of it. It passes when the model option appears exactly once with exactly settings.model as its value and the effort option appears exactly once with exactly settings.effort as its value, compared as whole strings, case included. It fails naming the model and effort the engine was asked for, or 'none' for an absent option. A job that started no engine fails it as a refusal, a plain assertion failure naming the job.",
  resultCarries: "confirmResultCarriesSettings(job, settings) runs result <id> --json as a new process and passes when the settings it reports as the job's requested model and effort equal settings.model and settings.effort exactly. It fails naming the settings it found.",
  continued: "confirmEngineAskedToContinue(job, earlier) passes when the job's engine argv holds the conversation option exactly once and its value is the conversation id the earlier job's engine itself reported on its own event stream. It fails naming the conversation asked for, or 'none'.",
  verified: "confirmSucceededAndVerified(job) passes when everything FR-001's DelegationDriver confirms for 'the job reads succeeded, verified by the turn it ran in a new conversation' holds, as FR-001's ACCEPTANCE_DEFINITIONS define it: the status reads succeeded, the record reads verified, the engine's prompt carries the job marker, the proof matches the conversation file, and that conversation held no step before the run began.",
  modelConfirmed: "confirmModelConfirmedAs(job, model) runs result <id> --json as a new process once the job reads terminal and passes when all three hold: the model it reports the engine ran is exactly model; it marks that model confirmed by the engine; and the init event on the engine's own event stream reported exactly model. It fails naming what each of the three read.",
  effortUnconfirmed: "confirmEffortUnconfirmedAs(job, effort) runs result <id> --json as a new process once the job reads terminal and passes when the requested effort it reports is exactly effort and it marks the effort unconfirmed by the engine. It fails naming the effort and the confirmation it found.",
  findingsSchema: "confirmFindingsSatisfySchema(job) is FR-001's confirmation of the same name, against plugins/agy/schemas/review-findings.schema.json as shipped.",
  unchangedTree: "confirmProjectUnchanged(project) is FR-001's ACCEPTANCE_DEFINITIONS.unchangedTree, comparing the project before its first delegation with the project now.",
  documentedDefaults: "confirmDocumentedDefaults(settings) reads plugins/agy/README.md as shipped in the working tree. It passes when all hold: the README has a section headed 'Engine settings'; inside that section exactly one line states 'Default model: `X`' and exactly one states 'Default effort: `Y`', where X is exactly settings.model and Y exactly settings.effort; and no other line of the README, in any section, matches 'default model' or 'default effort' in any case, or holds the word 'default' in any case together with a gemini model id. It fails naming each offending line by its number and the value it states. A missing README fails it as a refusal.",
  oracleCounterexamples: 'Each confirmation named in ORACLE_COUNTEREXAMPLES must be shown, by the code step, to fail on an input crafted to match each case listed under it, before any RED or GREEN of this suite is credited.',
});

export const LEGS = Object.freeze(['task', 'review']);

export const ENGINES = Object.freeze(['stand-in', 'installed']);

export const ORACLE_COUNTEREXAMPLES = Object.freeze({
  confirmDocumentedDefaults: Object.freeze([
    'a README whose Engine settings section states Default model: `gemini-4-argon` and Default effort: `medium`',
    'a README whose Engine settings section states Default model: `gemini-4-carbon-medium`',
    'a README stating Carbon at medium under Engine settings and Default model: `gemini-4-argon` in another section',
    'a README stating Default effort: `medium` twice under Engine settings',
    'a README stating the two defaults in a section other than Engine settings',
    'a README stating Carbon at medium under Engine settings and, elsewhere, that the default is gemini-4-argon in prose',
  ]),
  confirmEngineAskedFor: Object.freeze([
    'an argv naming the model gemini-4-carbon-medium where gemini-4-carbon is expected',
    'an argv naming the model twice, gemini-4-carbon then gemini-4-argon',
    'an argv with no effort option',
    'an argv naming the effort Medium where medium is expected',
    "the plugin's own record of the argv naming the expected settings while the engine's own argv names others",
  ]),
  confirmResultCarriesSettings: Object.freeze([
    'a result reporting the model gemini-4-carbon and no effort',
    'a result reporting the effort the engine ran in place of the requested one, where they differ',
  ]),
  confirmEngineAskedToContinue: Object.freeze([
    'an argv with no conversation option',
    "an argv continuing a conversation other than the one the earlier job's engine reported",
  ]),
  confirmModelConfirmedAs: Object.freeze([
    'a result naming gemini-4-carbon as the engine model and marking it mismatched',
    'a result naming gemini-4-carbon as confirmed while the engine itself reported gemini-4-argon',
    'a result naming no engine model',
  ]),
  confirmEffortUnconfirmedAs: Object.freeze([
    'a result reporting the effort medium and marking it confirmed',
    'a result reporting the effort high and marking it unconfirmed',
  ]),
});

export const TYPES = Object.freeze({
  ProjectHandle: 'opaque; one project as ACCEPTANCE_DEFINITIONS.fixture defines it, with its tree as it stood before its first delegation',
  JobHandle: "opaque; one job the runtime created, with the engine's own argv and event stream as the engine received and emitted them",
  Leg: 'one of LEGS',
  Engine: 'one of ENGINES',
  EngineSettings: '{ model: string, effort: string }',
  NamedSettings: '{ model?: string, effort?: string }; a member is present only when the delegation names that setting',
  DelegationRequest: '{ project: ProjectHandle, leg: Leg, engine: Engine, settings: NamedSettings, resume?: JobHandle }',
});

export const DefaultSettingsDriver = Object.freeze({
  createProject: '() => Promise<ProjectHandle>',
  delegate: '(request: DelegationRequest) => Promise<JobHandle>',
  close: '() => Promise<void>',

  confirmDocumentedDefaults: '(settings: EngineSettings) => Promise<void>',
  confirmEngineAskedFor: '(job: JobHandle, settings: EngineSettings) => Promise<void>',
  confirmResultCarriesSettings: '(job: JobHandle, settings: EngineSettings) => Promise<void>',
  confirmEngineAskedToContinue: '(job: JobHandle, earlier: JobHandle) => Promise<void>',
  confirmSucceededAndVerified: '(job: JobHandle) => Promise<void>',
  confirmModelConfirmedAs: '(job: JobHandle, model: string) => Promise<void>',
  confirmEffortUnconfirmedAs: '(job: JobHandle, effort: string) => Promise<void>',
  confirmFindingsSatisfySchema: '(job: JobHandle) => Promise<void>',
  confirmProjectUnchanged: '(project: ProjectHandle) => Promise<void>',
});
