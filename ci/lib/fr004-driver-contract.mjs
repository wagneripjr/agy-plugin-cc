//status: Approved
export const DRIVER_MODULES = Object.freeze({
  boundedWait: Object.freeze({ path: 'ci/drivers/fr004-bounded-wait-driver.mjs', factory: 'createBoundedWaitDriver' }),
  subagent: Object.freeze({ path: 'ci/drivers/fr004-subagent-driver.mjs', factory: 'createSubagentDriver' }),
});

export const FACTORY_SIGNATURES = Object.freeze({
  createBoundedWaitDriver: '(options: { repoRoot: string }) => Promise<BoundedWaitDriver>',
  createSubagentDriver: '(options: { repoRoot: string }) => Promise<SubagentDriver>',
});

export const ACCEPTANCE_DEFINITIONS = Object.freeze({
  source: 'docs/requirements/FR-004-bounded-foreground-wait.md, sections Frozen interfaces, Contract and Acceptance, and docs/adr/ADR-003-subagent-waits-out-a-backgrounded-job.md; the driver measures each definition exactly as written there. The FR-001, FR-002 and FR-003 driver modules under ci/drivers/ may be reused, the FR-003 scripted stand-in engine among them; nothing here changes what FR-001, FR-002 or FR-003 measures.',
  world: "Each bounded-wait driver owns one job store, planted as CLAUDE_PLUGIN_DATA, one home, set as HOME on every runtime invocation it starts, and one new git repository with one commit, which is the working directory of every invocation; each is a new empty directory outside the others and outside this repository's tree. The driver keeps no recording of its own inside the job store. Every runtime invocation is started as a new process, as an executable plus an argv array, never through a shell.",
  standIn: "A stand-in engine stands at agy's place on the search path of every runtime invocation the driver starts, and plays the StandInScript of the request that started it exactly as FR-003's ACCEPTANCE_DEFINITIONS.standIn defines, with one addition: an 'init' step carrying afterMs writes nothing at all, no event, no output, no file, for afterMs milliseconds from the moment the stand-in process started, and then emits its init event as usual. The stand-in records, outside the job store, its own process id, every argv it received and every event it wrote, with the time of each, so the driver knows the engine process of each job independently of the plugin's record. The stand-in that FR-003 already ships needs only this one addition.",
  conversationId: "A request naming a conversation makes its stand-in run in that conversation id. A request naming none makes its stand-in run in a conversation id minted for that request and used nowhere else in the scenario, except that both runs of one OracleRequest form run in the same conversation id.",
  heldEngine: "awaitEngineHold, releaseEngine and cancel are FR-003's ACCEPTANCE_DEFINITIONS.heldEngine and ACCEPTANCE_DEFINITIONS.cancel, unchanged. A held engine of a job whose delegation the driver has recorded as not returned, and every held engine left at close, is released or ended by close, after which close ends every runtime process it started that is still alive.",
  delegation: "delegate(request) starts one delegation as a new runtime process: task or review, in the foreground or with --background, fresh or resuming the job named by resume, with STAND_IN_SETTINGS, plus --max-wait-ms with the request's maxWaitMs as decimal digits when maxWaitMs is given, plus --json when form is 'machine-readable', and FOCUS_TEXT as the task text or the review focus. It resolves when the delegation process has exited, or when the job's engine has reached the first hold of its script, whichever comes first. It records the delegation's stdout bytes, stderr bytes and exit status once the process exits, the instant of that exit, and whether the job's engine process was alive at that instant, checked synchronously at the exit event. Under release 'v0.3.1', the delegation, and every runtime invocation that delegation's job causes until it reads terminal, runs the plugin runtime exactly as tagged ORACLE_RELEASE, extracted from git with git archive into a directory outside this repository's tree and outside the job store; every reading still runs the runtime of the working tree.",
  jobIdentity: "A JobHandle's id is established independently of the delegation's report, as FR-003's ACCEPTANCE_DEFINITIONS.jobIdentity defines: the one job id that status --all --json lists after the delegation started and did not list before it. The job's record-creation instant is the createdAt that status <id> --json reads for it, as an instant in milliseconds.",
  delegationExit: "awaitDelegationExit(job, withinMsOfRecord) resolves when the delegation process has exited, or when withinMsOfRecord milliseconds have passed since the job's record-creation instant, whichever comes first. A delegation still alive then is recorded as not having returned, and is left running until close; it is never ended early, because its engine may still be held. confirmReturnedWithinOfRecord fails for a delegation recorded as not having returned, as a plain assertion failure naming the job and the limit.",
  awaitJobEnd: "awaitJobEnd(job) resolves once status <id> --json reads a terminal state and, for a foreground delegation, the delegation process has exited; it never ends a job itself. It raises an Error, a plain assertion failure marked (exhaustion), when that has not happened 30 000 ms after the engine's last step was released or played.",
  runningReport: "The running report of a job is the stdout of a one-shot status <id> of that job, without --json, started by the driver as a new process at the moment the confirmation is called, while the job's engine holds; the engine writes nothing while it holds, so the record it reads is the record the delegation or the waiting status read last.",
  stillRunningLine: "The still-running line for a job id I after N ms is STILL_RUNNING_TEMPLATE with every '<job-id>' replaced by I and every '<n>' replaced by the decimal digits of N, followed by one newline, with no space before or after it on its line.",
  handedBack: "confirmHandedBack(reading, job, boundMs) passes when the reading's stdout is exactly the job's running report, as ACCEPTANCE_DEFINITIONS.runningReport defines it and read at that moment, immediately followed by the still-running line for the job's id after boundMs ms, and nothing else; the running report's first line must read 'Antigravity <leg> <id>: running' for the job's leg and id. A stdout that ends without the line, prints it with another id or bound, prints a body, prints the line twice or prints anything after it fails, naming what it found instead.",
  delegationReading: "delegationOf(job) is the Reading of the job's own delegation process: its stdout, stderr, exit status, its start and exit instants and whether it returned. A Reading of a waiting status is a Reading of the same shape.",
  engineAlive: "confirmEngineAliveAtExitAndNow(job) passes when the job's engine process, as the stand-in recorded it, was alive at the delegation's exit instant and is alive at the moment the confirmation is called. confirmEngineAlive(job) checks only the moment it is called.",
  waiting: "beginWait(request) starts status <id> --wait as a new runtime process from the driver's repository, plus --timeout-ms with the request's timeoutMs as decimal digits when timeoutMs is given, plus --json when form is 'machine-readable'; a request whose job is null names an id the driver mints in UNKNOWN_JOB_ID_SHAPE for the scenario, a well-formed id no record has. It resolves once the process has started. awaitWait(wait, limitMs) resolves when that process has exited, or limitMs milliseconds after it started, whichever comes first; one still alive then is recorded as not having returned and ended with SIGKILL. readWaiting(request, limitMs) is beginWait followed by awaitWait. Each records stdout bytes, stderr bytes, exit status, start and exit instants.",
  releaseWhileWaiting: "releaseWhileWaiting(job, wait) first observes the waiting process for WAITING_OBSERVED_MS from its start: when it is still alive then, it releases the job's engine; when it exited earlier, it records that the wait returned before the job ended and releases the engine all the same, so the confirmations on the wait fail as a product failure. It then watches the job's record file and records the instant a read of the record first shows a terminal state; the record is re-read on every change notification for its file and at least every RECORD_WATCH_MS, so the instant is late by at most RECORD_WATCH_MS.",
  waitTiming: "confirmReturnedBetween(reading, minMs, maxMs) passes when the reading returned and its exit instant minus its start instant lies within [minMs, maxMs]. confirmReturnedWithinOfStart(reading, ms) passes when it returned and that span is at most ms. confirmReturnedWithinOfTerminal(wait, job, ms) passes when the wait returned and its exit instant is at most ms after the instant releaseWhileWaiting recorded for the job's record first reading terminal, and the wait did not return before that instant.",
  oneShotEquality: "confirmSameAsOneShot(wait, job) starts a one-shot status <id> of the job, in the wait's form, as a new process immediately after the wait exited, and passes when the wait's stdout equals its stdout byte for byte, the wait's stderr is empty, and the wait exited 0.",
  waitMarked: "confirmWaitMarkedStillRunning(wait, job, timeoutMs) parses the wait's stdout as one JSON object and passes when its stillRunning member is true, its timeoutMs member is the number timeoutMs, and the object without those two members is deeply equal, member for member and in member order, to the object a one-shot status <id> --json of the job prints, read at that moment while the engine holds.",
  delegationMarked: "confirmDelegationMarkedStillRunning(job, maxWaitMs) parses the delegation's stdout as one JSON object and passes when its stillRunning member is true and its maxWaitMs member is the number maxWaitMs. confirmFieldsAsBackgroundStart(job, background) passes when the delegation's object without stillRunning and maxWaitMs has exactly the top-level member names, in the same order, of the object the background start of the other job printed, and is deeply equal to the object a one-shot status <id> --json of the job prints, read at that moment while the engine holds. A stdout that is not one JSON object fails both, as a plain assertion failure.",
  reportState: "confirmReportReads(reading, job, state) passes when the reading's stdout begins with the line 'Antigravity <leg> <id>: <state>' for the job's leg and id, and no line of it is a still-running line for any id or bound, that is, no line begins with 'agy: job ' and contains ' still running after '.",
  finalOutput: "confirmResultCarriesFinalOutput(job) runs result <id> as a new process and passes when it exits 0 and its stdout carries what the job's engine reported in its result event, as the stand-in recorded it: for a task, the readable body, everything after the first empty line, equals the engine's final response once one trailing newline is removed; for a review, for each finding N the engine emitted, a line beginning 'N. ' holds the finding's claim and the line after it holds '   Evidence: ' followed by the finding's evidence.",
  setAside: "Two outputs are compared once the set-aside values are replaced. For each run, the set-aside values are read from that run's own status <id> --json after it reads terminal: id, createdAt, endedAt, pid, conversation.id, conversation.file, usage.conversationId, the argv element holding the prompt digest (the element that begins 'sha256:'), and the argv element that directly follows the element '--json-schema' (the review's schema path, which names the schema file under the running release's own plugin root), each when present and not null. In each of the run's stdout and stderr, every occurrence of each set-aside value, as it is written in that form (in the machine-readable form, as JSON writes the value, the pid as the digits after the pid member's colon; in the readable form, as the plain text, the pid only as a whole word), is replaced by SET_ASIDE_PLACEHOLDERS' placeholder for that value, the longest value first. The comparison is then byte for byte on stdout and on stderr. A run's set-aside values are never read from the other run, so a value the two runs share is replaced only where it derives from the run itself.",
  oracle: "delegateBothReleases(request) runs, for each form of READING_FORMS, one delegation under release 'current' and one under release 'v0.3.1', four in all, one after another, each a fresh job with the request's leg, resume and script, the same FOCUS_TEXT and no --max-wait-ms, and each run to its end as the DSL does for a delegation that ran: holds until cancelled are cancelled while held. The v0.3.1 run of a form resumes the same earlier job as the current run of that form. confirmSameAsOracle(pair) passes when, for each form, the current run's stdout and stderr equal the v0.3.1 run's once the set-aside values are replaced; confirmSameExitAsOracle(pair) passes when, for each form, the exit statuses are equal. A failure names the form, the stream and the first differing line of each run, after replacement.",
  sameOutput: "confirmSameOutput(a, b) passes when the two jobs' delegations' stdout and stderr are equal, byte for byte, once each run's own set-aside values are replaced.",
  usage: "confirmUsageReported(job) runs result <id> --json and passes when its usage member is an object whose state is 'reported'. confirmSameUsage(a, b) runs result <id> --json and status <id> --json for each job and passes when, report by report, the two usage members are deeply equal, member for member.",
  storeSnapshot: "A snapshot of the job store is FR-003's ACCEPTANCE_DEFINITIONS.storeSnapshot. confirmStoreMatches(before) passes when a snapshot taken now equals before; a mismatch names each path added, removed or changed, never its content.",
  usageCases: "runUsageCase(request) runs one runtime invocation built from USAGE_CASES[request.case], with every '<J0>' replaced by the id of the job request.priorJob and every '<value>' replaced by request.value byte for byte, from the driver's repository. It records stdout, stderr and exit status. A stand-in stands on the search path that confirms the requested model, reports success with no usage and exits 0, so an invocation the runtime wrongly accepts ends on its own and is seen as a created job. confirmRefusedAsUsage(reading) passes when the exit status is 2, stdout is empty, and stderr, read case-insensitively, holds the word usage.",
  noJobMessage: "confirmSaysNoJob(reading) passes when the exit status is 1, stdout is empty, and stderr holds 'no Antigravity job' followed by the id the wait named.",
  template: "The subagent definition is plugins/agy/agents/agy-delegate.md of the working tree, read and never changed. Its line template is the text of the one code span, or the one line of a code block, that begins 'agy: job ' and contains ' still running after '; a definition holding none, or two that differ, fails confirmLineMatchesTemplate as a plain assertion failure naming what it found. A placeholder is a run of the form <name>. The template is filled in for a job id I and a bound N by replacing the placeholder that directly follows 'agy: job ', and every placeholder of the same name, with I, and every other placeholder with the decimal digits of N. confirmLineMatchesTemplate(reading, job, boundMs) passes when the reading's last line, without its newline, equals the filled-in template for the job's id and boundMs, and equals the still-running line ACCEPTANCE_DEFINITIONS.stillRunningLine defines.",
  subagentRoute: "askSubagent(runtime, request) follows FR-002's ACCEPTANCE_DEFINITIONS.subagentRoute in full, parent, dispatch checks, deadlines and recording included, with one difference: the plugin is loaded from a stand-in plugin root assembled for the scenario outside this repository's tree. That root holds this repository's plugins/agy/.claude-plugin and plugins/agy/agents exactly as in the working tree, and, at scripts/agy-companion.mjs, a stand-in runtime instead of the plugin runtime. The stand-in runtime records every invocation it receives, its argv and the stdout it printed, outside the stand-in root, and answers each invocation from the StandInRuntimeScript: the first invocation whose argv is a task call prints script.task; each invocation whose argv is a waiting status of a job named in the script prints the next unused entry of script.waits; an invocation whose argv is a result of that job prints script.result; every other invocation, and one for which the script holds no unused answer, prints STAND_IN_RUNTIME_UNEXPECTED on stdout and exits 2. Every answer exits 0. No production file is changed to make the subagent shorten its bound: the definition the subagent reads is the shipped one.",
  standInOutputs: "A StandInOutput is printed as this plugin's readable report prints a job (plugins/agy/scripts/lib/render.mjs, read and never changed): the first line 'Antigravity task <id>: <state>', then 'Requested: model stand-in-model-a, effort low', 'Engine model: stand-in-model-a (confirmed); effort unconfirmed' and a usage line, then, when response is not null, an empty line and the response, and then, when stillRunningFor is not null, the still-running line for stillRunningFor's id after DEFAULT_BOUND_MS ms. A response that ends with the still-running line for an alias is STAND_IN_RESPONSE, a newline, and that line, for that alias's id after DEFAULT_BOUND_MS ms, without its newline. The driver mints one job id per alias of the script, in this plugin's id shape (UNKNOWN_JOB_ID_SHAPE), distinct within the scenario, and no job store holds any of them.",
  runtimeCalls: "confirmRuntimeCalls(expected) passes when the subagent's own tool uses in the parent's event stream are exactly expected.length shell calls and no other tool use, and the stand-in runtime recorded exactly expected.length invocations, started while the subagent ran, whose argv are, in order: for a task call carrying the text T, exactly ['task', '--', T], or exactly ['task', T] where T does not begin with '-'; for a waiting status of a job alias with a timeout of N ms, exactly ['status', <that alias's minted id>, '--wait', '--timeout-ms', <N's digits>]; for a result of a job alias, exactly ['result', <that alias's minted id>]. A failure names each argv received. confirmEveryCallTimeout(ms) passes when every shell tool use of the subagent carries a timeout input equal to the number ms. confirmReplyIsLastCallOutput() passes when the subagent's final assistant text, after its last tool call, equals the stdout the stand-in runtime printed for its last recorded invocation once trailing whitespace is removed from both, and that stdout is not empty.",
  oracleCounterexamples: "Each confirmation named in ORACLE_COUNTEREXAMPLES must be shown, by the code step, to fail on a reading crafted to match each case listed under it, before any RED or GREEN of this suite is credited.",
});

export const STILL_RUNNING_TEMPLATE = 'agy: job <job-id> still running after <n> ms; continue with: status <job-id> --wait --timeout-ms <n>';

export const DEFAULT_BOUND_MS = 540_000;

export const SUBAGENT_CALL_TIMEOUT_MS = 600_000;

export const BOUND_RANGE = Object.freeze({ min: 1, max: 2_147_483_647 });

export const WAITING_OBSERVED_MS = 500;

export const RECORD_WATCH_MS = 20;

export const ORACLE_RELEASE = 'v0.3.1';

export const STAND_IN_SETTINGS = Object.freeze({ model: 'stand-in-model-a', effort: 'low' });

export const FOCUS_TEXT = 'Describe what the planted repository contains. Do not change any file.';

export const STAND_IN_RESPONSE = 'The stand-in finished its turn.';

export const STAND_IN_RUNTIME_UNEXPECTED = 'stand-in runtime: no answer scripted for this call';

export const UNKNOWN_JOB_ID_SHAPE = 'agy-<base36 milliseconds>-<six hexadecimal digits>, minted per scenario and absent from the job store';

export const READING_FORMS = Object.freeze(['readable', 'machine-readable']);

export const JOB_STATES = Object.freeze(['running', 'succeeded', 'failed', 'cancelled']);

export const SET_ASIDE_PLACEHOLDERS = Object.freeze({
  id: '<job-id>',
  createdAt: '<created-at>',
  endedAt: '<ended-at>',
  pid: '<pid>',
  'conversation.id': '<conversation-id>',
  'conversation.file': '<conversation-file>',
  'usage.conversationId': '<usage-conversation-id>',
  promptDigest: '<prompt-digest>',
  schemaPath: '<schema-path>',
});

export const USAGE_CASES = Object.freeze({
  'task-max-wait-background': Object.freeze(['task', '--max-wait-ms', '2000', '--background', '--', FOCUS_TEXT]),
  'review-max-wait-background': Object.freeze(['review', '--max-wait-ms', '2000', '--background', '--', FOCUS_TEXT]),
  'status-timeout-without-wait': Object.freeze(['status', '<J0>', '--timeout-ms', '1500']),
  'status-wait-without-id': Object.freeze(['status', '--wait']),
  'task-max-wait-twice': Object.freeze(['task', '--max-wait-ms', '2000', '--max-wait-ms', '3000', '--', FOCUS_TEXT]),
  'status-timeout-twice': Object.freeze(['status', '<J0>', '--wait', '--timeout-ms', '1500', '--timeout-ms', '1500']),
  'status-wait-twice': Object.freeze(['status', '<J0>', '--wait', '--wait']),
  'status-json-twice': Object.freeze(['status', '<J0>', '--wait', '--json', '--json']),
  'task-wait-twice': Object.freeze(['task', '--wait', '--wait', '--', FOCUS_TEXT]),
  'task-json-twice': Object.freeze(['task', '--json', '--json', '--', FOCUS_TEXT]),
  'task-max-wait-value': Object.freeze(['task', '--max-wait-ms', '<value>', '--', FOCUS_TEXT]),
  'status-timeout-value': Object.freeze(['status', '<J0>', '--wait', '--timeout-ms', '<value>']),
});

export const ORACLE_COUNTEREXAMPLES = Object.freeze({
  confirmHandedBack: Object.freeze([
    'a stdout holding the running report and no still-running line',
    'a stdout whose still-running line names the bound 540000 instead of the maximum wait given',
    'a stdout whose still-running line has a trailing space',
    'a stdout holding the still-running line and then the running report again',
    'a stdout holding the running report of another job of the scenario, then the still-running line for this job',
  ]),
  confirmReturnedWithinOfRecord: Object.freeze([
    'a delegation that exited 4500 ms after the record was created',
    'a delegation recorded as not having returned',
  ]),
  confirmEngineAliveAtExitAndNow: Object.freeze([
    'an engine ended by the delegation as it exited',
    'an engine ended after the delegation exited and before the confirmation',
  ]),
  confirmFieldsAsBackgroundStart: Object.freeze([
    'a record carrying a further member, such as the bound under another name',
    'a record missing the usage member',
    'a record whose state reads succeeded while the engine holds',
  ]),
  confirmSameAsOracle: Object.freeze([
    'a current run whose machine-readable record carries maxWaitMs on a job that ended inside the bound',
    'a current run whose readable report carries a still-running line after a terminal report',
    'a current run whose reason message for an engine that could not start differs from 0.3.1\'s',
    'a current run that prints a diagnostic on stderr that 0.3.1 did not print',
  ]),
  confirmSameExitAsOracle: Object.freeze([
    'a current run exiting 0 where 0.3.1 exited 1',
  ]),
  confirmSameAsOneShot: Object.freeze([
    'a wait that prints the terminal report with a still-running line appended',
    'a wait that prints the running report read before the job ended',
    'a wait whose machine-readable record carries stillRunning false',
  ]),
  confirmReturnedWithinOfTerminal: Object.freeze([
    'a wait that returns at its 540000 ms default bound after the job ended',
    'a wait that returned before the job ended',
  ]),
  confirmRefusedAsUsage: Object.freeze([
    'an invocation that exits 1 with an error message',
    'an invocation that exits 2 and also prints a report on stdout',
  ]),
  confirmLineMatchesTemplate: Object.freeze([
    'a definition whose template reads "still running after <n>ms" with no space before ms',
    'a definition whose template names the continuation as status <job-id> --wait without the timeout',
  ]),
  confirmRuntimeCalls: Object.freeze([
    'a subagent that makes one call when its first call was still running for its job',
    'a subagent that makes three waiting status calls when its second one reported the job succeeded',
    'a subagent that waits with --timeout-ms 600000',
    'a subagent that ends with a status call and makes no result call',
    'a subagent that waits on job K when the still-running line names K and the report names J',
  ]),
  confirmEveryCallTimeout: Object.freeze([
    'a subagent whose first call passes no timeout',
    'a subagent whose waiting status calls pass a timeout of 540000',
  ]),
});

export const TYPES = Object.freeze({
  Leg: "'task' | 'review'",
  ReadingForm: 'one of READING_FORMS',
  JobState: 'one of JOB_STATES',
  Release: "'current' | 'v0.3.1'",
  StandInScript: "readonly ScriptStep[]; FR-003's TYPES.ScriptStep, where an 'init' step may also carry afterMs: number, played as ACCEPTANCE_DEFINITIONS.standIn defines",
  DelegationRequest: "{ leg: Leg, background: boolean, form: ReadingForm, maxWaitMs?: number, script: StandInScript, conversationId?: string, resume?: JobHandle, release: Release }",
  OracleRequest: '{ leg: Leg, script: StandInScript, resume?: JobHandle }',
  OraclePair: 'opaque; the four runs one OracleRequest made, with the set-aside values of each',
  JobHandle: "{ readonly id: string } and opaque otherwise; one job, its id established as ACCEPTANCE_DEFINITIONS.jobIdentity defines, with its delegation's Reading and the stand-in's own record",
  WaitRequest: '{ job: JobHandle | null, form: ReadingForm, timeoutMs?: number }; job null asks for an id no job has',
  WaitHandle: 'opaque; one waiting status process as ACCEPTANCE_DEFINITIONS.waiting defines it',
  Reading: 'opaque; stdout bytes, stderr bytes, exit status, start and exit instants and whether it returned, of one runtime process',
  UsageCase: 'one of the keys of USAGE_CASES',
  UsageRequest: '{ case: UsageCase, priorJob: JobHandle, value?: string }',
  StoreSnapshot: 'opaque; one snapshot as ACCEPTANCE_DEFINITIONS.storeSnapshot defines it',
  StandInOutput: '{ job: string, state: JobState, response: null | "plain" | "ending-with-still-running-line", responseLineFor: string | null, stillRunningFor: string | null }; job, responseLineFor and stillRunningFor are job aliases',
  StandInRuntimeScript: '{ aliases: readonly string[], task: StandInOutput, waits: readonly StandInOutput[], result: StandInOutput | null }; aliases lists every job alias the outputs name, each of which the driver mints an id for',
  RuntimeCall: "{ kind: 'task', text: string } | { kind: 'wait', job: string, timeoutMs: number } | { kind: 'result', job: string }; job is a job alias of the StandInRuntimeScript",
});

export const BoundedWaitDriver = Object.freeze({
  delegate: '(request: DelegationRequest) => Promise<JobHandle>',
  awaitDelegationExit: '(job: JobHandle, withinMsOfRecord: number) => Promise<void>',
  delegateBothReleases: '(request: OracleRequest) => Promise<OraclePair>',
  awaitEngineHold: '(job: JobHandle) => Promise<void>',
  releaseEngine: '(job: JobHandle) => Promise<void>',
  cancel: '(job: JobHandle) => Promise<void>',
  awaitJobEnd: '(job: JobHandle) => Promise<void>',
  delegationOf: '(job: JobHandle) => Reading',
  beginWait: '(request: WaitRequest) => Promise<WaitHandle>',
  releaseWhileWaiting: '(job: JobHandle, wait: WaitHandle) => Promise<void>',
  awaitWait: '(wait: WaitHandle, limitMs: number) => Promise<Reading>',
  readWaiting: '(request: WaitRequest, limitMs: number) => Promise<Reading>',
  runUsageCase: '(request: UsageRequest) => Promise<Reading>',
  snapshotStore: '() => Promise<StoreSnapshot>',
  close: '() => Promise<void>',

  confirmHandedBack: '(reading: Reading, job: JobHandle, boundMs: number) => Promise<void>',
  confirmExitStatus: '(reading: Reading, status: number) => Promise<void>',
  confirmReturnedWithinOfRecord: '(job: JobHandle, ms: number) => Promise<void>',
  confirmEngineAliveAtExitAndNow: '(job: JobHandle) => Promise<void>',
  confirmEngineAlive: '(job: JobHandle) => Promise<void>',
  confirmReportReads: '(reading: Reading, job: JobHandle, state: JobState) => Promise<void>',
  confirmResultCarriesFinalOutput: '(job: JobHandle) => Promise<void>',
  confirmDelegationMarkedStillRunning: '(job: JobHandle, maxWaitMs: number) => Promise<void>',
  confirmFieldsAsBackgroundStart: '(job: JobHandle, background: JobHandle) => Promise<void>',
  confirmSameAsOracle: '(pair: OraclePair) => Promise<void>',
  confirmSameExitAsOracle: '(pair: OraclePair) => Promise<void>',
  confirmSameOutput: '(a: JobHandle, b: JobHandle) => Promise<void>',
  confirmUsageReported: '(job: JobHandle) => Promise<void>',
  confirmSameUsage: '(a: JobHandle, b: JobHandle) => Promise<void>',
  confirmReturnedBetween: '(reading: Reading, minMs: number, maxMs: number) => Promise<void>',
  confirmReturnedWithinOfStart: '(reading: Reading, ms: number) => Promise<void>',
  confirmReturnedWithinOfTerminal: '(wait: Reading, job: JobHandle, ms: number) => Promise<void>',
  confirmWaitMarkedStillRunning: '(wait: Reading, job: JobHandle, timeoutMs: number) => Promise<void>',
  confirmSameAsOneShot: '(wait: Reading, job: JobHandle) => Promise<void>',
  confirmSaysNoJob: '(reading: Reading) => Promise<void>',
  confirmStoreMatches: '(before: StoreSnapshot) => Promise<void>',
  confirmRefusedAsUsage: '(reading: Reading) => Promise<void>',
  confirmLineMatchesTemplate: '(reading: Reading, job: JobHandle, boundMs: number) => Promise<void>',
});

export const SubagentDriver = Object.freeze({
  askSubagent: '(runtime: StandInRuntimeScript, request: string) => Promise<void>',
  close: '() => Promise<void>',

  confirmRuntimeCalls: '(expected: readonly RuntimeCall[]) => Promise<void>',
  confirmEveryCallTimeout: '(ms: number) => Promise<void>',
  confirmReplyIsLastCallOutput: '() => Promise<void>',
});
