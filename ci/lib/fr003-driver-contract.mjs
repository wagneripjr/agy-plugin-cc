//status: Approved
export const DRIVER_MODULES = Object.freeze({
  usage: Object.freeze({ path: 'ci/drivers/fr003-usage-driver.mjs', factory: 'createUsageDriver' }),
});

export const FACTORY_SIGNATURES = Object.freeze({
  createUsageDriver: '(options: { repoRoot: string }) => Promise<UsageDriver>',
});

export const ACCEPTANCE_DEFINITIONS = Object.freeze({
  source: 'docs/requirements/FR-003-job-records-reported-usage.md, sections Frozen interfaces, Contract and Acceptance; the driver measures each definition exactly as written there. The FR-001 and FR-002 driver modules under ci/drivers/ may be reused; nothing here changes what FR-001 or FR-002 measures.',
  world: "Each driver owns one job store, planted as CLAUDE_PLUGIN_DATA, one home, set as HOME on every runtime invocation it starts, and one new git repository with one commit, which is the working directory of every invocation; each is a new empty directory outside the others. The driver keeps no recording of its own inside the job store.",
  standIn: "A stand-in engine stands at agy's place on the search path of every runtime invocation the driver starts, and plays the StandInScript of the DelegationRequest that started it, step by step, in order, writing each event on stdout as one line of agy 1.4.12's stream-json, in the shapes FR-003's Frozen interfaces record. 'init' emits an init event naming the job's requested model (model 'requested') or STAND_IN_OTHER_MODEL (model 'other'), together with the conversation id the stand-in runs in, then one step_update for a user-input step in state DONE that carries no usage. 'call' emits one per-call event: a step_update for an agent_response step in state DONE carrying usage, exactly the step's Figure. 'no-call-usage' emits one step_update for an agent_response step in state DONE carrying no usage member. 'result' emits one result event carrying the conversation id, the status ('SUCCESS' or 'ERROR'), a final response, duration_seconds, num_turns and, unless the step's usage is null, usage, exactly the step's Figure; on a review leg it also carries findings as structured output, satisfying the shipped schema when findings is 'valid' and breaking it when findings is 'broken'. 'hold' writes nothing at all, no event, no output, no file, and keeps the process alive until releaseEngine, until it is ended by a signal, or, for until 'cancel', until the job is cancelled. 'exit' ends the process with the step's code. 'exit-before-model' ends the process with the step's code having written nothing. 'absent' means no executable stands at agy's place on the search path for this delegation, so the engine cannot start. A Figure category the script leaves out is absent from the emitted usage object, never 0. The stand-in records, outside the job store, every argv it received and every event it wrote, with the time of each.",
  conversationId: "On a fresh delegation (no resume), the stand-in runs in the conversation id the request names. On a follow-up, the stand-in runs in the conversation id it was asked to continue on its argv; if it was asked to continue none, it runs in a new conversation id used nowhere else in the scenario. The stand-in never checks a figure against a prior run: every figure it emits is the one its script names.",
  heldEngine: "awaitEngineHold waits for the first hold step of the script that the stand-in has not yet left. It resolves once the stand-in's own record shows it has written every event before that hold step and is holding there, and its process is alive at that moment. releaseEngine lets the stand-in leave the hold it is at and play the rest of its script up to its next hold step or its end, and resolves once it has left the hold. A script may hold more than once. For a 'hold' step with until 'cancel', the DSL cancels the job while the stand-in holds; the driver never cancels on its own.",
  cancel: "cancel(job) runs the runtime's cancel with the job's id, as a new process, from the driver's repository, and resolves when that process has exited.",
  delegation: "delegate(request) starts one delegation as a new runtime process: task or review, in the foreground or with background, resuming the job named by resume or fresh, with the request's model and effort, plus --json when form is 'machine-readable', and the request's prompt as the task text or the review focus. It resolves when the delegation process has exited or the engine has reached its first hold, whichever comes first, and records the delegation's own stdout, stderr and exit status once the process exits. Under release 'previous', the delegation, and every runtime invocation that delegation's job causes until it reads terminal, runs the plugin runtime exactly as tagged PREVIOUS_RELEASE, extracted from git into a directory outside the job store; every reading still runs the runtime of the working tree. On engine 'installed', no stand-in stands on the search path, the installed agy runs, and the request's model must be LIVE_SETTINGS.model, a Gemini model: a request naming any model whose name does not begin with 'gemini-' raises an InstrumentError before anything starts.",
  jobIdentity: "A JobHandle's id is established independently of the delegation's report: it is the one job id that the runtime's no-id listing of every workspace (status --all --json) lists after the delegation started and did not list before it. When the listing does not show exactly one new id, delegate raises an InstrumentError. awaitJobEnd(job) resolves once status <id> --json reads a terminal state and, for a foreground delegation, the delegation process has exited; it never ends a job itself.",
  removeEngine: "removeEngine takes every stand-in off the search path of every later invocation, so that no executable stands at agy's place, and confirms that no stand-in process of the driver is alive; one that is raises an InstrumentError.",
  reading: "readUsage(job) runs, each as a new process from the driver's repository with the job's id: result <id> --json, status <id> --json and result <id>. It records each one's stdout, stderr and exit status. A reading needs neither the engine nor the delegating process.",
  usageObject: "A machine-readable report's usage object is the member named usage of its stdout parsed as one JSON object. Every usage confirmation reads it in both machine-readable reports of the reading, and first checks its shape, contract 10's fields and nothing more: the object has exactly the members state, reason, turn, conversation, conversationId, model, effort and effortConfirmed; every number at any depth of it lies inside turn or conversation; turn and conversation are each null or an object whose keys are among CATEGORY_NAMES values and whose values are integers. A usage object of any other shape fails the confirmation, naming the extra or missing member or the number found outside turn and conversation. A report whose stdout is not one JSON object, or holds no usage object, fails every usage confirmation as a refusal, a plain assertion failure naming the report and the job, never an InstrumentError: an absent usage is the behaviour this suite exists to catch.",
  categories: "CATEGORY_NAMES maps the specification's category words to agy's names. A Figure is an object from agy's category names to non-negative integers.",
  figureEquals: "confirmTurn(reading, figure) and confirmConversationFigure(reading, figure) pass when, in both reports, the usage object's turn (resp. conversation) member is an object with exactly the figure's keys, each holding the figure's integer value; given null, they pass when that member is null. Any further key, a missing key, a key set to 0 that the figure lacks, or a value of another type fails, naming the category.",
  usageState: "confirmUsageState(reading, state, reason) passes when, in both reports, the usage object has the shape usageObject defines, usage.state is the given state, and usage.reason is the given reason, or null when the reason given is null. For state 'pending' it also passes only when usage.turn and usage.conversation are both null. The shape check is what holds every state, pending, reported and unreported alike, and every path to it, such as a cancel landing after the result, to contract 10's fields with no further member or number.",
  context: "confirmUsageContext(reading, context) passes when, in both reports, usage.conversationId, usage.model and usage.effort equal the context's values (each a string, or null), and usage.effortConfirmed is false.",
  noZero: "confirmNoZero(reading) passes when no value at any depth of either report's usage object is the number 0.",
  absentCategory: "confirmCategoryAbsent(reading, name) passes when, in both reports, neither usage.turn nor usage.conversation, each an object or null, has a key named name.",
  onlyReported: "confirmOnlyReportedFigures(reading) passes when, in both reports, the usage object has the shape usageObject defines; conversation has exactly the keys, with exactly the values, of the usage the job's final result carried, as the stand-in recorded it, or is null when that result carried none or there was no result; and turn has exactly the keys the run reported, each with the reported value on a fresh run and the per-category sum of the run's per-call values on a resumed run, as the stand-in recorded them, or is null when the usage is not reported.",
  readableTurn: "confirmReadablePrintsTurn(reading) first requires usage.turn of result <id> --json to be an object with at least one key, and fails naming the turn it found otherwise. It then passes when, for each category of that turn, some line of the readable result's stdout binds agy's category name to that category's own count: the name stands there as a whole word, and the first maximal run of decimal digits after it on that line, with no letter and no digit between the name and the run, is the count's decimal form, followed neither by a letter nor by a comma, period, apostrophe or underscore that a digit immediately follows. A count printed under another category's name, a count written with a digit-group separator, a converted count, or a missing category therefore fails, naming the category.",
  readableState: "confirmReadablePrintsState(reading, state) passes when the readable result's stdout holds the given state as a whole word and, for 'unreported', usage.reason of result <id> --json as a whole word too.",
  readableNumbers: "confirmReadableNumbersHeld(reading, job) reads the readable result's stdout and first sets aside every verbatim copy, wherever it is printed, of: the engine's final response or a finding field that the stand-in emitted; and any string value at any depth of result <id> --json, outside usage, that the plugin took from the clock, a random source or the file system, which are the job's id, a timestamp and a path. Every maximal run of decimal digits left must then satisfy both rules. Held: the run equals the decimal form of a number held in usage.turn or usage.conversation of that document, or equals, as a whole, the decimal form of a number value or one whole maximal run of decimal digits of a string value at any depth of a member of that document other than usage; a run that is only part of a longer run there does not qualify. Not a sum: the run's value is not the sum of two or more counts of usage.turn, nor of two or more counts of usage.conversation, nor of one category's turn count and conversation count, unless the value is itself a number that usage.turn or usage.conversation holds; this rule applies whatever the first one found. A printed figure the record does not hold, any sum of categories, or a turn added to its conversation figure therefore fails, naming the run of digits.",
  sameUsage: "confirmSameUsage(a, b) passes when, report by report, the usage objects of the two readings are deeply equal, member for member.",
  storeSnapshot: "A snapshot of the job store is the set of (relative path, kind, SHA-256 of the bytes) for every entry under the job store, walked recursively, directories included. confirmStoreMatches(before) passes when a snapshot taken now equals before; a mismatch names each path added, removed or changed, never its content.",
  markers: "A request carrying a marker has a prompt that contains the marker, and its stand-in quotes the whole prompt it received inside its final response and, on a review, in the evidence of each finding. confirmMarkerAbsent(reading, marker) first checks, from the stand-in's own record, that the job's engine received the marker and quoted it, raising an InstrumentError otherwise, and then passes when the marker occurs in no value, at any depth, of either report's usage object, nor in any of its member names.",
  reportNamesJob: "confirmReportNamesJob(job) reads the delegation's own recorded stdout. A readable report names the job when the job's id appears in it as a whole word. A machine-readable report names it when its stdout parses as one JSON object whose id member is the job's id. Either fails naming the id it found instead, or that it found none.",
  resultCarriesUsage: "confirmResultCarriesUsage(job, conversationId) runs result <id> --json as a new process and passes when the document's id is the job's id and it holds a usage object whose conversationId is the given conversation id.",
  jobState: "confirmJobReads(job, state) runs status <id> --json as a new process and passes when its state member is the given state.",
  turnsSum: "confirmTurnsSumTo(readings, total) passes when, in result <id> --json and in status <id> --json alike, the per-category sum of usage.turn over the readings has exactly the keys of total's usage.conversation, each with its value. A reading whose turn is null fails.",
  turnEqualsConversation: "confirmTurnEqualsConversation(reading) passes when, in both reports, usage.turn is an object deeply equal to usage.conversation.",
  oracleCounterexamples: "Each confirmation named in ORACLE_COUNTEREXAMPLES must be shown, by the code step, to fail on a reading crafted to match each case listed under it, before any RED or GREEN of this suite is credited.",
});

export const CATEGORY_NAMES = Object.freeze({
  input: 'input_tokens',
  output: 'output_tokens',
  thinking: 'thinking_tokens',
  'cache read': 'cache_read_tokens',
  total: 'total_tokens',
});

export const USAGE_STATES = Object.freeze(['pending', 'reported', 'unreported']);

export const UNREPORTED_REASONS = Object.freeze([
  'engine-not-started',
  'model-mismatch',
  'cancelled-before-result',
  'ended-before-result',
  'result-without-usage',
  'turn-not-established',
  'recorded-before-usage',
]);

export const JOB_STATES = Object.freeze(['running', 'succeeded', 'failed', 'cancelled']);

export const STAND_IN_SETTINGS = Object.freeze({ model: 'stand-in-model-a', effort: 'low' });

export const STAND_IN_OTHER_MODEL = 'stand-in-other-model';

export const LIVE_SETTINGS = Object.freeze({ model: 'gemini-4-hydrogen', effort: 'low' });

export const PREVIOUS_RELEASE = 'v0.2.0';

export const READING_FORMS = Object.freeze(['readable', 'machine-readable']);

export const ORACLE_COUNTEREXAMPLES = Object.freeze({
  confirmTurn: Object.freeze([
    'a resumed job whose turn is its result usage, the whole conversation figure',
    'a resumed job whose turn is its result usage minus the conversation figure of the job it names as followed, when that job is not the previous run of the conversation',
    'a turn that carries thinking_tokens 0 where the run reported no thinking category',
    'a turn that carries one further key, such as a sum of input and cache read',
    'a resumed job whose turn is its result usage minus the stored conversation figure of the previous run of the conversation, when that run recorded no figure because its result carried no usage',
  ]),
  confirmUsageState: Object.freeze([
    'a pending usage whose turn holds the figure of the calls reported so far',
    'a pending usage whose conversation holds the result usage already emitted',
    'an unreported usage whose reason is another reason of UNREPORTED_REASONS',
    'a usage present in result --json and absent from status --json',
    'a pending usage carrying a further member that holds the figure of the calls reported so far',
    'a reported usage carrying a cost member, written only when a cancel lands after the result',
    'an unreported usage carrying a further numeric member, such as a count of calls',
  ]),
  confirmNoZero: Object.freeze([
    'an unreported usage whose turn is an object of zeros',
    'an unreported usage that carries a numeric member set to 0 outside turn and conversation',
  ]),
  confirmOnlyReportedFigures: Object.freeze([
    'a usage carrying a computed total of every category',
    'a usage carrying a money estimate',
    'a conversation figure missing a category the result usage carried',
  ]),
  confirmReadablePrintsTurn: Object.freeze([
    'a readable result printing input_tokens with the output count and output_tokens with the input count, on one line',
    'a readable result printing a count with a thousands separator',
    'a readable result of a job whose usage.turn is null',
  ]),
  confirmReadableNumbersHeld: Object.freeze([
    'a readable result printing the sum of input and cache read of the turn',
    'a readable result printing the sum of input and cache read, whose digits also occur as part of a longer run of digits in another member of the result',
    'a readable result printing the sum of input and cache read, whose value also equals a number held elsewhere in the result outside usage',
    'a readable result printing one category\'s turn count added to its conversation count',
    'a readable result printing a number held by no member of the result',
  ]),
  confirmReportNamesJob: Object.freeze([
    'a background start report that names no job id',
    'a machine-readable report whose id is another job of the scenario',
  ]),
});

export const TYPES = Object.freeze({
  Figure: 'Readonly<Record<string, number>>; keys among CATEGORY_NAMES values, values non-negative integers',
  ScriptStep: "{ kind: 'absent' } | { kind: 'exit-before-model', code: number } | { kind: 'init', model: 'requested' | 'other' } | { kind: 'call', usage: Figure } | { kind: 'no-call-usage' } | { kind: 'result', status: 'SUCCESS' | 'ERROR', usage: Figure | null, findings: 'valid' | 'broken' } | { kind: 'hold', until: 'release' | 'cancel' } | { kind: 'exit', code: number }",
  StandInScript: 'readonly ScriptStep[]; played as ACCEPTANCE_DEFINITIONS.standIn defines',
  EngineSettings: '{ model: string, effort: string }',
  ReadingForm: 'one of READING_FORMS',
  DelegationRequest: "{ leg: 'task' | 'review', background: boolean, engine: 'stand-in' | 'installed', script?: StandInScript, conversationId?: string, resume?: JobHandle, settings: EngineSettings, release: 'current' | 'previous', form: ReadingForm, prompt: string, marker?: string }",
  JobHandle: "{ readonly id: string } and opaque otherwise; one job, its id established as ACCEPTANCE_DEFINITIONS.jobIdentity defines, with the delegation's own report and the stand-in's own record",
  UsageReading: 'opaque; one reading as ACCEPTANCE_DEFINITIONS.reading defines it',
  UsageContext: '{ conversationId: string | null, model: string | null, effort: string | null }',
  UsageState: 'one of USAGE_STATES',
  UnreportedReason: 'one of UNREPORTED_REASONS',
  JobState: 'one of JOB_STATES',
  StoreSnapshot: 'opaque; one snapshot as ACCEPTANCE_DEFINITIONS.storeSnapshot defines it',
});

export const UsageDriver = Object.freeze({
  delegate: '(request: DelegationRequest) => Promise<JobHandle>',
  awaitEngineHold: '(job: JobHandle) => Promise<void>',
  releaseEngine: '(job: JobHandle) => Promise<void>',
  cancel: '(job: JobHandle) => Promise<void>',
  awaitJobEnd: '(job: JobHandle) => Promise<void>',
  removeEngine: '() => Promise<void>',
  snapshotStore: '() => Promise<StoreSnapshot>',
  readUsage: '(job: JobHandle) => Promise<UsageReading>',
  close: '() => Promise<void>',

  confirmJobReads: '(job: JobHandle, state: JobState) => Promise<void>',
  confirmUsageState: '(reading: UsageReading, state: UsageState, reason: UnreportedReason | null) => Promise<void>',
  confirmTurn: '(reading: UsageReading, figure: Figure | null) => Promise<void>',
  confirmConversationFigure: '(reading: UsageReading, figure: Figure | null) => Promise<void>',
  confirmUsageContext: '(reading: UsageReading, context: UsageContext) => Promise<void>',
  confirmNoZero: '(reading: UsageReading) => Promise<void>',
  confirmCategoryAbsent: '(reading: UsageReading, name: string) => Promise<void>',
  confirmOnlyReportedFigures: '(reading: UsageReading, job: JobHandle) => Promise<void>',
  confirmTurnsSumTo: '(readings: readonly UsageReading[], total: UsageReading) => Promise<void>',
  confirmTurnEqualsConversation: '(reading: UsageReading) => Promise<void>',
  confirmReadablePrintsTurn: '(reading: UsageReading) => Promise<void>',
  confirmReadablePrintsState: "(reading: UsageReading, state: 'pending' | 'unreported') => Promise<void>",
  confirmReadableNumbersHeld: '(reading: UsageReading, job: JobHandle) => Promise<void>',
  confirmSameUsage: '(a: UsageReading, b: UsageReading) => Promise<void>',
  confirmStoreMatches: '(before: StoreSnapshot) => Promise<void>',
  confirmMarkerAbsent: '(reading: UsageReading, job: JobHandle, marker: string) => Promise<void>',
  confirmReportNamesJob: '(job: JobHandle) => Promise<void>',
  confirmResultCarriesUsage: '(job: JobHandle, conversationId: string) => Promise<void>',
});
