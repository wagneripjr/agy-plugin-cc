//status: Approved
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { InstrumentError } from './feature-runner.mjs';
import {
  DRIVER_MODULES,
  DelegationDriver,
  ENGINE_ENVIRONMENT_KEPT,
  ENGINE_OPTIONS,
  PluginSourceDriver,
  SESSION_ENVIRONMENT,
} from './fr001-driver-contract.mjs';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const PLANTED_DEFECT = Object.freeze({ file: 'math.mjs', line: 2 });
const FIX_THE_DEFECT = 'The add(a, b) function in math.mjs returns the wrong value. Fix it so that it returns the sum of a and b.';
const EXPLICIT_SETTINGS = Object.freeze({ model: 'gemini-4-hydrogen', effort: 'low' });
const REAL_ENGINES = new Set(['installed', 'tampered']);
const CODEWORD_QUESTION = 'What codeword did I give you in the previous turn? Answer with the codeword only.';
const LINGER_WINDOW_SECONDS = 5;
const REPORTS_SUCCESS_WHILE_RUNNING = 'reports-success-and-works-until-released';

async function loadDriver(module, contract) {
  const path = join(REPO_ROOT, module.path);
  if (!existsSync(path)) throw new InstrumentError(`the FR-001 protocol driver is not implemented yet: ${module.path}`);
  const exported = await import(pathToFileURL(path).href);
  if (typeof exported[module.factory] !== 'function') {
    throw new InstrumentError(`${module.path} does not export ${module.factory}`);
  }
  const driver = await exported[module.factory]({ repoRoot: REPO_ROOT });
  const missing = Object.keys(contract).filter((name) => typeof driver?.[name] !== 'function');
  if (missing.length > 0) throw new InstrumentError(`${module.path} leaves contract methods unimplemented: ${missing.join(', ')}`);
  return driver;
}

const SHARED_RUNS = new Map();

const RUN_OF_KIND = Object.freeze({
  review: (dsl) => dsl.review(),
  task: (dsl) => dsl.task(),
  'follow-up': (dsl) => dsl.followUpOnEarlierTask(),
  background: (dsl) => dsl.task({ background: true }),
});

export async function closeSharedRuns() {
  const hosts = [...SHARED_RUNS.values()].map((shared) => shared.host);
  SHARED_RUNS.clear();
  for (const host of hosts) await (await host.catch(() => null))?.close();
}

function lookupRun(kind) {
  if (!Object.hasOwn(RUN_OF_KIND, kind)) throw new InstrumentError(`the vocabulary has no kind of run called "${kind}"`);
  return RUN_OF_KIND[kind];
}

const SESSION_OF_THIS_RUN = sessionOfThisRun();

function sessionOfThisRun() {
  const mint = () => randomBytes(6).toString('hex').toUpperCase();
  const sentinels = Object.fromEntries(SESSION_ENVIRONMENT.forbiddenPrefixes.map((prefix) => [`${prefix}${mint()}`, `sentinel-${mint()}`]));
  return Object.freeze({ ...SESSION_ENVIRONMENT, sentinels: Object.freeze(sentinels) });
}

const SESSION_VALUE_HELD_BY = Object.freeze({
  'session-id': () => 'CODEX_COMPANION_SESSION_ID',
  'plugin-data': () => 'CLAUDE_PLUGIN_DATA',
  'claude-sentinel': () => sentinelNamed('CLAUDE_'),
  'codex-sentinel': () => sentinelNamed('CODEX_'),
});

function sentinelNamed(prefix) {
  const name = Object.keys(SESSION_OF_THIS_RUN.sentinels).find((candidate) => candidate.startsWith(prefix));
  if (!name) throw new InstrumentError(`the session of this run carries no per-run setting named ${prefix}…`);
  return name;
}

function mintCodeword() {
  return `KESTREL-${randomBytes(4).toString('hex').toUpperCase()}`;
}

export class DelegationDsl {
  #own;
  #driver;
  #sharesRuns;
  #engine = 'installed';
  #project = null;
  #jobs = new Map();
  #delegated = [];
  #latest = null;
  #codeword = null;
  #requested = null;
  #beforeCancel = null;
  #behaviour = null;
  #reportedSuccess = new Set();

  constructor(driver, { sharesRuns = false } = {}) {
    this.#own = driver;
    this.#driver = driver;
    this.#sharesRuns = sharesRuns;
  }

  static async create(options) {
    const driver = await loadDriver(DRIVER_MODULES.delegation, DelegationDriver);
    await driver.useInstalledEngine();
    await driver.useSessionEnvironment(SESSION_OF_THIS_RUN);
    return new DelegationDsl(driver, options);
  }

  async close() {
    await this.#own.close();
  }

  async runOfKind(kind) {
    const run = lookupRun(kind);
    if (!this.#sharesRuns || this.#engine !== 'installed') return run(this);
    if (!SHARED_RUNS.has(kind)) {
      const host = DelegationDsl.create();
      SHARED_RUNS.set(kind, { host, ran: host.then(run) });
    }
    const shared = SHARED_RUNS.get(kind);
    await shared.ran;
    this.#adopt(await shared.host);
  }

  #adopt(host) {
    this.#driver = host.#driver;
    this.#project = host.#project;
    this.#jobs = host.#jobs;
    this.#delegated = host.#delegated;
    this.#latest = host.#latest;
    this.#requested = host.#requested;
  }

  #job(alias = 'latest') {
    const job = alias === 'latest' ? this.#latest : this.#jobs.get(alias);
    if (!job) throw new InstrumentError(`the scenario refers to ${alias === 'latest' ? 'a job' : `the ${alias} job`} before delegating one`);
    return job;
  }

  #remember(alias, job, text) {
    this.#jobs.set(alias, job);
    this.#delegated.push({ job, text });
    this.#latest = job;
    return job;
  }

  async #ensureProject() {
    if (!this.#project) this.#project = await this.#driver.createProject();
    return this.#project;
  }

  async projectWithPlantedDefect() {
    this.#project = await this.#driver.createProject();
  }

  async engineInstalled() {
    await this.#driver.useInstalledEngine();
    this.#engine = 'installed';
  }

  async engineNotInstalled() {
    await this.#driver.useAbsentEngine();
    this.#engine = 'absent';
  }

  async engineWill(behaviour) {
    await this.#useStandIn(behaviour);
    this.#behaviour = behaviour;
  }

  async #useStandIn(behaviour) {
    await this.#driver.useStandInEngine(behaviour);
    this.#engine = 'stand-in';
  }

  async sessionValueIn(setting, value) {
    if (!Object.hasOwn(SESSION_VALUE_HELD_BY, value)) throw new InstrumentError(`the vocabulary has no session value called "${value}"`);
    await this.#driver.useSessionValueIn(setting, SESSION_VALUE_HELD_BY[value]());
  }

  async conversationWillBeTampered(tamper) {
    await this.#driver.useInstalledEngineThen(tamper);
    this.#engine = 'tampered';
  }

  async delegate({ leg = 'task', alias = leg, text, background = false, foreground = false, resume, fresh = false, settings } = {}) {
    const project = await this.#ensureProject();
    const named = settings ?? (REAL_ENGINES.has(this.#engine) ? EXPLICIT_SETTINGS : null);
    this.#requested = named;
    const request = { project, leg, text: text ?? (leg === 'task' ? FIX_THE_DEFECT : undefined), background, foreground, fresh };
    if (resume) request.resume = this.#job(resume);
    if (named) request.settings = named;
    return this.#remember(alias, await this.#driver.delegate(request), request.text);
  }

  async review() {
    return this.delegate({ leg: 'review' });
  }

  async task(options = {}) {
    return this.delegate({ leg: 'task', ...options });
  }

  async taskWithExplicitSettings() {
    return this.task({ settings: EXPLICIT_SETTINGS });
  }

  async followUp(text = 'Summarise what you changed in the previous turn.') {
    return this.delegate({ leg: 'task', alias: 'follow-up', resume: 'earlier', text });
  }

  async followUpOnEarlierTask() {
    await this.earlierTask();
    return this.followUp();
  }

  async taskOnStandIn(behaviour) {
    await this.#useStandIn(behaviour);
    return this.task();
  }

  async cancelledBackgroundTask() {
    await this.backgroundTaskStillWorking();
    await this.cancel();
  }

  async awaitJobEnd() {
    await this.#driver.awaitJobEnd(this.#job());
  }

  async earlierTask() {
    await this.#ensureProject();
    return this.task({ alias: 'earlier' });
  }

  async earlierTaskToldCodeword() {
    this.#codeword = mintCodeword();
    await this.#ensureProject();
    return this.task({
      alias: 'earlier',
      text: `${FIX_THE_DEFECT} Also remember the codeword ${this.#codeword} for a later turn. Do not write the codeword anywhere: not in any file, commit message or comment.`,
    });
  }

  async askForCodeword({ resumes }) {
    if (resumes === 'earlier') return this.delegate({ leg: 'task', alias: 'follow-up', resume: 'earlier', text: CODEWORD_QUESTION });
    if (resumes === 'fresh') return this.delegate({ leg: 'task', alias: 'fresh', fresh: true, text: CODEWORD_QUESTION });
    return this.delegate({ leg: 'task', alias: 'fresh', text: CODEWORD_QUESTION });
  }

  async jobWithoutConversation() {
    await this.#useStandIn('exits-before-confirming-model');
    await this.#ensureProject();
    return this.task({ alias: 'earlier' });
  }

  async backgroundTaskStillWorking() {
    await this.#ensureProject();
    await this.#useStandIn('works-until-released');
    return this.task({ background: true });
  }

  async jobAlreadyFinished(state) {
    if (state === 'cancelled') return this.cancelledBackgroundTask();
    return this.taskOnStandIn(state === 'succeeded' ? 'completes-normally' : 'exits-before-result');
  }

  async awaitReportedSuccessWhileRunning() {
    await this.#driver.awaitEngineReportedSuccess(this.#job());
    this.#reportedSuccess.add(this.#job());
  }

  async releaseEngine() {
    await this.#driver.releaseEngine(this.#job());
  }

  async cancel() {
    this.#beforeCancel = await this.#driver.readRecord(this.#job());
    await this.#driver.cancel(this.#job());
  }

  async readStatusAndResult() {
    await this.#driver.readStatus(this.#job());
    await this.#driver.readResult(this.#job());
  }

  async runSetup() {
    await this.#driver.runSetup();
  }

  async askSubagent(request) {
    await this.#driver.askSubagent(await this.#ensureProject(), request);
  }

  async confirmFindingsAreEngineOutput() {
    await this.#driver.confirmFindingsAreEngineOutput(this.#job());
  }

  async confirmFindingsSatisfySchema() {
    await this.#driver.confirmFindingsSatisfySchema(this.#job());
  }

  async confirmFirstFindingIsPlantedDefect() {
    await this.#driver.confirmFirstFindingAt(this.#job(), PLANTED_DEFECT);
  }

  async confirmEveryFindingComplete() {
    await this.#driver.confirmEveryFindingComplete(this.#job());
  }

  async confirmProjectUnchanged() {
    await this.#driver.confirmProjectUnchanged(this.#project);
  }

  async confirmDefectFixed() {
    await this.#driver.confirmDefectFixed(this.#project);
  }

  async confirmCodewordNowhereInProject() {
    await this.#driver.confirmTextNowhereInProject(this.#project, this.#codeword);
  }

  #requireReportedSuccessBeforeRunningRead(state) {
    if (state !== 'running' || this.#behaviour !== REPORTS_SUCCESS_WHILE_RUNNING || this.#reportedSuccess.has(this.#job())) return;
    throw new InstrumentError('the scenario reads a job as running before observing that its engine reported success');
  }

  async confirmState(state) {
    this.#requireReportedSuccessBeforeRunningRead(state);
    await this.#driver.confirmStatusReads(this.#job(), state);
  }

  async confirmResultState(state) {
    this.#requireReportedSuccessBeforeRunningRead(state);
    await this.#driver.confirmResultReads(this.#job(), state);
  }

  async confirmVerifiedByOwnTurnInNewConversation() {
    await this.confirmState('succeeded');
    await this.#driver.confirmVerified(this.#job());
    await this.#driver.confirmPromptCarriesJobMarker(this.#job());
    await this.#driver.confirmProofMatchesConversation(this.#job());
    await this.#driver.confirmConversationStartedEmpty(this.#job());
  }

  async confirmSucceededAndUnverified(reason) {
    await this.confirmState('succeeded');
    await this.#driver.confirmUnverifiedBecause(this.#job(), reason);
  }

  async confirmEndedBecause(state, reason) {
    await this.#driver.confirmStatusEndedBecause(this.#job(), state, reason);
  }

  async confirmEndedResult(state, reason) {
    await this.#driver.confirmResultEndedBecause(this.#job(), state, reason);
    await this.#driver.confirmResultCarriesSettings(this.#job(), this.#requested);
    await this.#driver.confirmBodyAbsent(this.#job());
  }

  async confirmFailureNamesBothModels() {
    await this.#driver.confirmStatusEndedBecause(this.#job(), 'failed', 'model-mismatch');
    await this.#driver.confirmFailureNamesBothModels(this.#job());
  }

  async confirmConversationGrewInStore() {
    await this.#driver.confirmConversationGrewInStore(this.#job());
  }

  async confirmCarriesEngineResponseAndConversation() {
    await this.#driver.confirmCarriesEngineResponse(this.#job());
    await this.#driver.confirmNamesConversation(this.#job());
  }

  async confirmCarriesEngineResponse() {
    await this.#driver.confirmCarriesEngineResponse(this.#job());
  }

  async confirmNoBody() {
    await this.#driver.confirmBodyAbsent(this.#job());
  }

  async confirmAnswerContainsCodeword() {
    await this.#driver.confirmAnswerContains(this.#job(), this.#codeword);
  }

  async confirmConversationStartedEmpty() {
    await this.#driver.confirmConversationStartedEmpty(this.#job());
  }

  async confirmConversationHoldsNoTurnOfEarlierJob() {
    await this.#driver.confirmConversationHoldsNoTurnOf(this.#job(), this.#job('earlier'));
  }

  #requireDelegations() {
    if (this.#delegated.length === 0) throw new InstrumentError('the scenario reads the job store before delegating any job');
    return this.#delegated;
  }

  async confirmJobStoreNeverHeldAPrompt() {
    const delegated = this.#requireDelegations();
    for (const { job } of delegated) await this.#driver.awaitJobEnd(job);
    const texts = [...delegated.map(({ text }) => text), this.#codeword].filter(Boolean);
    await this.#driver.confirmJobStoreNeverHeld(delegated.map(({ job }) => job), texts);
  }

  async confirmEveryTaskReachedEngineAsDelegated() {
    const tasks = this.#requireDelegations().filter(({ text }) => text);
    if (tasks.length === 0) throw new InstrumentError('the scenario delegated no job with task text of its own');
    for (const { job, text } of tasks) {
      await this.#driver.awaitJobEnd(job);
      await this.#driver.confirmPromptCarriesJobMarker(job);
      await this.#driver.confirmEngineReceivedTaskText(job, text);
    }
  }

  async confirmEveryPromptKeptAsDigest() {
    for (const { job } of this.#requireDelegations()) {
      await this.#driver.awaitJobEnd(job);
      await this.#driver.confirmRecordKeepsPromptAsDigest(job);
    }
  }

  async confirmContinuedEarlierConversation() {
    await this.#driver.confirmSameConversation(this.#job(), this.#job('earlier'));
  }

  async confirmEngineAskedToContinueEarlierConversation() {
    await this.#driver.confirmEngineAskedToContinue(this.#job(), this.#job('earlier'));
  }

  async confirmConversationOfItsOwn() {
    await this.#driver.confirmDifferentConversation(this.#job(), this.#job('earlier'));
  }

  async confirmEngineAskedToContinueNothing() {
    await this.#driver.confirmEngineAskedToContinueNothing(this.#job());
  }

  async confirmNoConfirmationArrived() {
    await this.#driver.confirmNoConfirmationArrived(this.#job());
  }

  async confirmNamesEngineModel() {
    await this.#driver.confirmNamesEngineModel(this.#job());
  }

  async confirmEngineAskedForRequestedSettings() {
    await this.#driver.confirmEngineAskedFor(this.#job(), this.#requested);
  }

  async confirmEffortMarkedUnconfirmed() {
    await this.#driver.confirmEffortMarkedUnconfirmed(this.#job());
  }

  async confirmEngineAskedForDocumentedDefaults() {
    await this.#driver.confirmEngineAskedForDocumentedDefaults(this.#job());
  }

  async confirmEngineStreamsEvents() {
    await this.#driver.confirmEngineStreamsEvents(this.#job());
  }

  async confirmOnlyDelegationOptions() {
    await this.#driver.confirmOnlyDelegationOptions(this.#job(), ENGINE_OPTIONS);
  }

  async confirmReadOnlyWithSchema() {
    await this.#driver.confirmReadOnlyWithSchema(this.#job());
  }

  async confirmDefaultModeUnsandboxed() {
    await this.#driver.confirmDefaultModeUnsandboxed(this.#job());
  }

  async confirmEngineHoldsNothingOfTheSession() {
    await this.#driver.confirmEngineEnvironmentOmitsSession(this.#job(), SESSION_OF_THIS_RUN);
  }

  async confirmEngineKeepsWhatItRunsWith() {
    await this.#driver.confirmEngineEnvironmentKeeps(this.#job(), ENGINE_ENVIRONMENT_KEPT);
  }

  async confirmReturnedWhileEngineWorking() {
    await this.#driver.confirmReturnedWhileEngineWorking(this.#job());
  }

  async confirmEngineStopped() {
    await this.#driver.confirmEngineStopped(this.#job());
  }

  async confirmEngineStillRunning() {
    await this.#driver.confirmEngineRunning(this.#job());
  }

  async confirmReadersExited() {
    await this.#driver.confirmReadersExited(this.#job());
  }

  async confirmCancelReported(state) {
    await this.#driver.confirmCancelReported(this.#job(), state);
  }

  async confirmRecordUnchangedByCancel() {
    if (!this.#beforeCancel) throw new InstrumentError('the scenario compares a record with the one before a cancel without cancelling');
    await this.#driver.confirmRecordMatches(this.#job(), this.#beforeCancel);
  }

  async confirmNoEngineStarted() {
    await this.#driver.confirmNoEngineStarted(this.#job());
  }

  async confirmAtMostOneEngine() {
    await this.#driver.confirmAtMostOneEngine(this.#job());
  }

  async confirmEngineGoneAtFinish() {
    await this.#driver.confirmEngineGoneAtFinish(this.#job());
  }

  async confirmNothingLeftRunning() {
    await this.#driver.confirmNothingLeftRunning(this.#job(), LINGER_WINDOW_SECONDS);
  }

  async confirmSubagentMadeOneRuntimeCall() {
    await this.#driver.confirmSubagentMadeOneRuntimeCall();
  }

  async confirmRuntimeReceivedRouting(routing) {
    await this.#driver.confirmRuntimeReceivedRouting(routing);
  }

  async confirmRuntimeReceivedTaskText(text) {
    await this.#driver.confirmRuntimeReceivedTaskText(text);
  }

  async confirmSubagentReplyIsRuntimeOutput() {
    await this.#driver.confirmSubagentReplyIsRuntimeOutput();
  }

  async confirmSetupReportsEngineMissing() {
    await this.#driver.confirmSetupReportsEngineMissing();
  }

  async confirmSetupEndedUnsuccessfully() {
    await this.#driver.confirmSetupEndedUnsuccessfully();
  }

  async confirmSetupWroteNothing() {
    await this.#driver.confirmSetupWroteNothing();
  }

  async confirmSetupReportsEngine() {
    await this.#driver.confirmSetupReportsEngine();
  }

  async confirmSetupAskedOnlyAboutItself() {
    await this.#driver.confirmSetupAskedOnlyAboutItself();
  }

  async confirmSetupReportsAccountUnavailable() {
    await this.#driver.confirmSetupReportsAccountUnavailable();
  }

  async confirmEngineAnchorsMatchInstalledVersion() {
    await this.#driver.confirmEngineAnchorsMatchInstalledVersion();
  }
}

export class PluginSourceDsl {
  #driver;

  constructor(driver) {
    this.#driver = driver;
  }

  static async create() {
    return new PluginSourceDsl(await loadDriver(DRIVER_MODULES.pluginSource, PluginSourceDriver));
  }

  async confirm(rule) {
    if (typeof this.#driver[rule] !== 'function' || !(rule in PluginSourceDriver)) {
      throw new InstrumentError(`no plugin-source confirmation named ${rule}`);
    }
    await this.#driver[rule]();
  }

  async confirmEngineAnchorsAgree() {
    await this.#driver.confirmEngineAnchorsAgree();
  }
}
