//status: Approved
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { InstrumentError } from './feature-runner.mjs';
import { REPO_ROOT, parseScript as parseUsageScript } from './fr003-dsl.mjs';
import {
  BoundedWaitDriver,
  DEFAULT_BOUND_MS,
  DRIVER_MODULES,
  SUBAGENT_CALL_TIMEOUT_MS,
  SubagentDriver,
  USAGE_CASES,
} from './fr004-driver-contract.mjs';

export { REPO_ROOT };

const HAND_BACK_LIMIT_MS = 4_000;
const LATE_BY_MS = 2_000;
const PROMPT_MS = 1_000;
const INSTRUMENT_MARGIN_MS = 4_000;
const RELEASED_WAIT_LIMIT_MS = 30_000;

const SLOW_INIT = /^confirms the requested model only after (\d+) ms$/;

export function parseScript(text) {
  const clauses = text.split(', then ');
  const slow = clauses.filter((clause) => SLOW_INIT.test(clause));
  if (slow.length > 1) throw new InstrumentError(`the stand-in confirms its model more than once: ${text}`);
  const steps = parseUsageScript(clauses.map((clause) => (SLOW_INIT.test(clause) ? 'confirms the requested model' : clause)).join(', then '));
  checkFigures(steps, text);
  if (slow.length === 0) return steps;
  const afterMs = Number(slow[0].match(SLOW_INIT)[1]);
  return Object.freeze(steps.map((step) => (step.kind === 'init' ? Object.freeze({ ...step, afterMs }) : step)));
}

function checkFigures(steps, text) {
  const calls = steps.filter((step) => step.kind === 'call').map((step) => step.usage);
  const result = steps.find((step) => step.kind === 'result');
  if (calls.length === 0 || !result?.usage) return;
  const sum = {};
  for (const figure of calls) for (const [name, count] of Object.entries(figure)) sum[name] = (sum[name] ?? 0) + count;
  const keys = Object.keys(result.usage);
  const adds = keys.length === Object.keys(sum).length && keys.every((key) => sum[key] === result.usage[key]);
  if (!adds) throw new InstrumentError(`a fresh run's calls do not add up to its result's usage: ${text}`);
}

export function parseBound(text) {
  if (!/^[1-9]\d*$/.test(text)) throw new InstrumentError(`a bound the scenario passes as valid is written with digits and no leading zero, not "${text}"`);
  return Number(text);
}

async function loadDriver(module, contract) {
  const path = join(REPO_ROOT, module.path);
  if (!existsSync(path)) throw new InstrumentError(`the FR-004 protocol driver is not implemented yet: ${module.path}`);
  const exported = await import(pathToFileURL(path).href);
  if (typeof exported[module.factory] !== 'function') throw new InstrumentError(`${module.path} does not export ${module.factory}`);
  const driver = await exported[module.factory]({ repoRoot: REPO_ROOT });
  const missing = Object.keys(contract).filter((name) => typeof driver?.[name] !== 'function');
  if (missing.length > 0) throw new InstrumentError(`${module.path} leaves contract methods unimplemented: ${missing.join(', ')}`);
  return driver;
}

function holdOf(script) {
  return script.find((step) => step.kind === 'hold') ?? null;
}

export class BoundedWaitDsl {
  #driver;
  #jobs = new Map();
  #waits = new Map();
  #pairs = new Map();
  #storeBefore = null;
  #refusal = null;

  constructor(driver) {
    this.#driver = driver;
  }

  static async create() {
    return new BoundedWaitDsl(await loadDriver(DRIVER_MODULES.boundedWait, BoundedWaitDriver));
  }

  async close() {
    await this.#driver.close();
  }

  #job(alias) {
    const job = this.#jobs.get(alias);
    if (!job) throw new InstrumentError(`the scenario refers to job "${alias}" before delegating it`);
    return job;
  }

  #wait(alias) {
    if (!this.#waits.has(alias)) throw new InstrumentError(`the scenario checks the waiting status of ${alias === null ? 'an unknown id' : `"${alias}"`} before reading it`);
    return this.#waits.get(alias);
  }

  #pair(alias) {
    const pair = this.#pairs.get(alias);
    if (!pair) throw new InstrumentError(`the scenario compares "${alias}" with 0.3.1 before delegating it under both`);
    return pair;
  }

  async #start(alias, { leg, background, form = 'readable', maxWaitMs, scriptText, conversation, resumeAlias }) {
    if (this.#jobs.has(alias)) throw new InstrumentError(`the scenario delegates job "${alias}" twice`);
    const script = parseScript(scriptText);
    const handle = await this.#driver.delegate({
      leg,
      background,
      form,
      maxWaitMs,
      script,
      conversationId: conversation,
      resume: resumeAlias ? this.#job(resumeAlias).handle : undefined,
      release: 'current',
    });
    const job = { alias, handle, leg, script, background };
    this.#jobs.set(alias, job);
    return job;
  }

  async #finish(job) {
    if (holdOf(job.script)?.until === 'cancel') {
      await this.#driver.awaitEngineHold(job.handle);
      await this.#driver.cancel(job.handle);
    }
    await this.#driver.awaitJobEnd(job.handle);
  }

  async delegateForeground(alias, { leg, maxWaitMs, form, scriptText, conversation }) {
    const job = await this.#start(alias, { leg, background: false, form, maxWaitMs, scriptText, conversation });
    if (holdOf(job.script)) {
      await this.#driver.awaitEngineHold(job.handle);
      await this.#driver.awaitDelegationExit(job.handle, Math.max(HAND_BACK_LIMIT_MS, maxWaitMs + LATE_BY_MS));
    }
    return job;
  }

  async handedBack(alias, options) {
    const job = await this.delegateForeground(alias, { ...options, form: 'readable' });
    if (!holdOf(job.script)) throw new InstrumentError(`job "${alias}" can be handed back still running only by an engine that holds`);
    await this.#driver.confirmHandedBack(this.#driver.delegationOf(job.handle), job.handle, options.maxWaitMs);
  }

  async ranInForeground(alias, { leg, scriptText, conversation }) {
    await this.#finish(await this.#start(alias, { leg, background: false, scriptText, conversation }));
  }

  async startedInBackground(alias, { form, scriptText }) {
    const job = await this.#start(alias, { leg: 'task', background: true, form, scriptText });
    if (holdOf(job.script)) await this.#driver.awaitEngineHold(job.handle);
  }

  async ranInBackground(alias, scriptText) {
    await this.#finish(await this.#start(alias, { leg: 'task', background: true, scriptText }));
  }

  async delegateUnderBothReleases(alias, { leg, scriptText, resumeAlias }) {
    if (this.#pairs.has(alias)) throw new InstrumentError(`the scenario delegates job "${alias}" twice`);
    const pair = await this.#driver.delegateBothReleases({
      leg,
      script: parseScript(scriptText),
      resume: resumeAlias ? this.#job(resumeAlias).handle : undefined,
    });
    this.#pairs.set(alias, pair);
  }

  async release(alias) {
    await this.#driver.releaseEngine(this.#job(alias).handle);
  }

  async releaseAndFinish(alias) {
    const job = this.#job(alias);
    await this.#driver.releaseEngine(job.handle);
    await this.#driver.awaitJobEnd(job.handle);
  }

  async readWait(alias, { form, timeoutMs }) {
    this.#storeBefore = await this.#driver.snapshotStore();
    const job = alias === null ? null : this.#job(alias).handle;
    const limitMs = (timeoutMs ?? 0) + LATE_BY_MS + INSTRUMENT_MARGIN_MS;
    this.#waits.set(alias, await this.#driver.readWaiting({ job, form, timeoutMs }, limitMs));
  }

  async releaseWhileWaiting(alias, form) {
    const job = this.#job(alias);
    const wait = await this.#driver.beginWait({ job: job.handle, form });
    await this.#driver.releaseWhileWaiting(job.handle, wait);
    this.#waits.set(alias, await this.#driver.awaitWait(wait, RELEASED_WAIT_LIMIT_MS));
  }

  async askRuntime(caseKey, value) {
    if (!Object.hasOwn(USAGE_CASES, caseKey)) throw new InstrumentError(`the driver contract has no usage case "${caseKey}"`);
    const priorJob = this.#job('J0').handle;
    this.#storeBefore = await this.#driver.snapshotStore();
    this.#refusal = await this.#driver.runUsageCase({ case: caseKey, priorJob, value });
  }

  #delegation(alias) {
    return this.#driver.delegationOf(this.#job(alias).handle);
  }

  async confirmDelegationHandedBack(alias, boundMs) {
    await this.#driver.confirmHandedBack(this.#delegation(alias), this.#job(alias).handle, boundMs);
  }

  async confirmDelegationExitedWithin(alias, ms) {
    await this.#driver.confirmExitStatus(this.#delegation(alias), 0);
    await this.#driver.confirmReturnedWithinOfRecord(this.#job(alias).handle, ms);
  }

  async confirmDelegationExited(alias, status) {
    await this.#driver.confirmExitStatus(this.#delegation(alias), status);
  }

  async confirmEngineAliveAtExitAndNow(alias) {
    await this.#driver.confirmEngineAliveAtExitAndNow(this.#job(alias).handle);
  }

  async confirmEngineAlive(alias) {
    await this.#driver.confirmEngineAlive(this.#job(alias).handle);
  }

  async confirmDelegationReads(alias, state) {
    await this.#driver.confirmReportReads(this.#delegation(alias), this.#job(alias).handle, state);
  }

  async confirmWaitReads(alias, state) {
    await this.#driver.confirmReportReads(this.#wait(alias), this.#job(alias).handle, state);
  }

  async confirmResultCarriesFinalOutput(alias) {
    await this.#driver.confirmResultCarriesFinalOutput(this.#job(alias).handle);
  }

  async confirmDelegationMarkedStillRunning(alias, maxWaitMs) {
    await this.#driver.confirmDelegationMarkedStillRunning(this.#job(alias).handle, maxWaitMs);
  }

  async confirmFieldsAsBackgroundStart(alias, backgroundAlias) {
    const background = this.#job(backgroundAlias);
    if (!background.background) throw new InstrumentError(`job "${backgroundAlias}" was not started in the background`);
    await this.#driver.confirmFieldsAsBackgroundStart(this.#job(alias).handle, background.handle);
  }

  async confirmSameAsOracle(alias) {
    await this.#driver.confirmSameAsOracle(this.#pair(alias));
  }

  async confirmSameExitAsOracle(alias) {
    await this.#driver.confirmSameExitAsOracle(this.#pair(alias));
  }

  async confirmSameOutput(alias, otherAlias) {
    await this.#driver.confirmSameOutput(this.#job(alias).handle, this.#job(otherAlias).handle);
  }

  async confirmUsageReported(alias) {
    await this.#driver.confirmUsageReported(this.#job(alias).handle);
  }

  async confirmSameUsage(alias, otherAlias) {
    await this.#driver.confirmSameUsage(this.#job(alias).handle, this.#job(otherAlias).handle);
  }

  async confirmWaitReturnedBetween(alias, minMs, maxMs) {
    await this.#driver.confirmReturnedBetween(this.#wait(alias), minMs, maxMs);
  }

  async confirmWaitHandedBack(alias, boundMs) {
    await this.#driver.confirmHandedBack(this.#wait(alias), this.#job(alias).handle, boundMs);
  }

  async confirmWaitExited(alias, status) {
    await this.#driver.confirmExitStatus(this.#wait(alias), status);
  }

  async confirmWaitMarkedStillRunning(alias, timeoutMs) {
    await this.#driver.confirmWaitMarkedStillRunning(this.#wait(alias), this.#job(alias).handle, timeoutMs);
  }

  async confirmWaitReturnedWithinOfTerminal(alias, ms) {
    if (ms !== PROMPT_MS) throw new InstrumentError(`FR-004 defines promptly as ${PROMPT_MS} ms, not ${ms}`);
    await this.#driver.confirmReturnedWithinOfTerminal(this.#wait(alias), this.#job(alias).handle, ms);
  }

  async confirmWaitReturnedWithinOfStart(alias, ms) {
    if (ms !== PROMPT_MS) throw new InstrumentError(`FR-004 defines promptly as ${PROMPT_MS} ms, not ${ms}`);
    await this.#driver.confirmReturnedWithinOfStart(this.#wait(alias), ms);
  }

  async confirmWaitSameAsOneShot(alias) {
    await this.#driver.confirmSameAsOneShot(this.#wait(alias), this.#job(alias).handle);
  }

  async confirmWaitSaysNoJob() {
    await this.#driver.confirmSaysNoJob(this.#wait(null));
  }

  async confirmStoreUnchanged() {
    if (!this.#storeBefore) throw new InstrumentError('the scenario checks the job store before making the reading it compares against');
    await this.#driver.confirmStoreMatches(this.#storeBefore);
  }

  async confirmRefusedAsUsage() {
    if (!this.#refusal) throw new InstrumentError('the scenario checks a refusal before asking the runtime for anything');
    await this.#driver.confirmRefusedAsUsage(this.#refusal);
  }

  async confirmDelegationLineMatchesTemplate(alias, boundMs) {
    await this.#driver.confirmLineMatchesTemplate(this.#delegation(alias), this.#job(alias).handle, boundMs);
  }

  async confirmWaitLineMatchesTemplate(alias, boundMs) {
    await this.#driver.confirmLineMatchesTemplate(this.#wait(alias), this.#job(alias).handle, boundMs);
  }
}

const OUTPUTS = [
  [/^the running report of job "([^"]+)" ending with the still-running line for "([^"]+)"$/,
    (job, lineFor) => ({ job, state: 'running', response: null, responseLineFor: null, stillRunningFor: lineFor })],
  [/^the running report of job "([^"]+)", with no still-running line$/,
    (job) => ({ job, state: 'running', response: null, responseLineFor: null, stillRunningFor: null })],
  [/^the report of (?:job )?"([^"]+)" reading succeeded$/,
    (job) => ({ job, state: 'succeeded', response: null, responseLineFor: null, stillRunningFor: null })],
  [/^the report of (?:job )?"([^"]+)" reading succeeded, with its response$/,
    (job) => ({ job, state: 'succeeded', response: 'plain', responseLineFor: null, stillRunningFor: null })],
  [/^the report of (?:job )?"([^"]+)" reading succeeded, with a response ending with the still-running line for "([^"]+)"$/,
    (job, lineFor) => ({ job, state: 'succeeded', response: 'ending-with-still-running-line', responseLineFor: lineFor, stillRunningFor: null })],
];

export function parseOutput(text) {
  const match = OUTPUTS.find(([pattern]) => pattern.test(text));
  if (!match) throw new InstrumentError(`the vocabulary has no stand-in runtime output written "${text}"`);
  return Object.freeze(match[1](...text.match(match[0]).slice(1)));
}

const CALLS = [
  [/^the task call$/, () => ({ kind: 'task' })],
  [/^a waiting status of "([^"]+)" with a timeout of (\d+) ms$/, (job, ms) => ({ kind: 'wait', job, timeoutMs: Number(ms) })],
  [/^a result of "([^"]+)"$/, (job) => ({ kind: 'result', job })],
];

export function parseCalls(text) {
  return text.split(/, (?=the task call|a waiting status|a result)/).map((part) => {
    const match = CALLS.find(([pattern]) => pattern.test(part));
    if (!match) throw new InstrumentError(`the vocabulary has no runtime call written "${part}"`);
    return Object.freeze(match[1](...part.match(match[0]).slice(1)));
  });
}

function aliasesOf(outputs) {
  return [...new Set(outputs.flatMap((output) => [output.job, output.responseLineFor, output.stillRunningFor]).filter(Boolean))];
}

export class SubagentDsl {
  #driver;
  #script = null;
  #request = null;

  constructor(driver) {
    this.#driver = driver;
  }

  static async create() {
    return new SubagentDsl(await loadDriver(DRIVER_MODULES.subagent, SubagentDriver));
  }

  async close() {
    await this.#driver.close();
  }

  planRuntime({ task, waits = [], result = null }) {
    if (this.#script) throw new InstrumentError('the scenario plans the stand-in runtime twice');
    const outputs = [task, ...waits, ...(result ? [result] : [])];
    this.#script = Object.freeze({ aliases: Object.freeze(aliasesOf(outputs)), task, waits: Object.freeze(waits), result });
  }

  async askSubagent(request) {
    if (!this.#script) throw new InstrumentError('the scenario asks the subagent before planning the stand-in runtime');
    this.#request = request;
    await this.#driver.askSubagent(this.#script, request);
  }

  async confirmRuntimeCalls(listText) {
    if (this.#request === null) throw new InstrumentError('the scenario checks the runtime calls before asking the subagent');
    const expected = parseCalls(listText).map((call) => (call.kind === 'task' ? Object.freeze({ ...call, text: this.#request }) : call));
    const unknown = expected.filter((call) => call.job && !this.#script.aliases.includes(call.job));
    if (unknown.length > 0) throw new InstrumentError(`the scenario expects a call on job "${unknown[0].job}", which its stand-in runtime never names`);
    if (expected.some((call) => call.kind === 'wait' && call.timeoutMs !== DEFAULT_BOUND_MS)) {
      throw new InstrumentError(`the subagent waits with the default bound, ${DEFAULT_BOUND_MS} ms, and no other`);
    }
    await this.#driver.confirmRuntimeCalls(expected);
  }

  async confirmEveryCallTimeout(ms) {
    if (ms !== SUBAGENT_CALL_TIMEOUT_MS) throw new InstrumentError(`the subagent's calls name ${SUBAGENT_CALL_TIMEOUT_MS} ms, not ${ms}`);
    await this.#driver.confirmEveryCallTimeout(ms);
  }

  async confirmReplyIsLastCallOutput() {
    await this.#driver.confirmReplyIsLastCallOutput();
  }
}
