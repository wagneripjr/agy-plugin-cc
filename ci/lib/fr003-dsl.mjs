//status: Approved
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { InstrumentError } from './feature-runner.mjs';
import {
  CATEGORY_NAMES,
  DRIVER_MODULES,
  LIVE_SETTINGS,
  STAND_IN_SETTINGS,
  UsageDriver,
} from './fr003-driver-contract.mjs';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const LIVE_PROMPTS = Object.freeze({
  fresh: 'Reply with the single word ready. Do not change any file.',
  followUp: 'Reply with the single word again. Do not change any file.',
});
const STAND_IN_PROMPT = 'Describe what the planted repository contains. Do not change any file.';

const CLAUSES = [
  [/^is not installed$/, () => ({ kind: 'absent' })],
  [/^exits (\d+) before confirming the model$/, (code) => ({ kind: 'exit-before-model', code: Number(code) })],
  [/^confirms the requested model$/, () => ({ kind: 'init', model: 'requested' })],
  [/^confirms another model$/, () => ({ kind: 'init', model: 'other' })],
  [/^emits a call using (\(.+\))$/, (figure) => [{ kind: 'call', usage: parseFigure(figure) }]],
  [/^emits calls using (\(.+\))$/, (figures) => splitFigures(figures).map((figure) => ({ kind: 'call', usage: parseFigure(figure) }))],
  [/^emits no call usage$/, () => ({ kind: 'no-call-usage' })],
  [/^reports success using (\([^)]+\)), with findings that break the shipped schema$/, (figure) => ({ kind: 'result', status: 'SUCCESS', usage: parseFigure(figure), findings: 'broken' })],
  [/^reports success using (\([^)]+\))$/, (figure) => ({ kind: 'result', status: 'SUCCESS', usage: parseFigure(figure), findings: 'valid' })],
  [/^reports success with no usage$/, () => ({ kind: 'result', status: 'SUCCESS', usage: null, findings: 'valid' })],
  [/^reports a status that is not a success, using (\([^)]+\))$/, (figure) => ({ kind: 'result', status: 'ERROR', usage: parseFigure(figure), findings: 'valid' })],
  [/^holds until released$/, () => ({ kind: 'hold', until: 'release' })],
  [/^holds until cancelled$/, () => ({ kind: 'hold', until: 'cancel' })],
  [/^exits (\d+)$/, (code) => ({ kind: 'exit', code: Number(code) })],
];

const ENDINGS = new Set(['absent', 'exit-before-model', 'exit']);

export function parseFigure(text) {
  const inner = text.match(/^\((.+)\)$/);
  if (!inner) throw new InstrumentError(`a usage figure is written in parentheses, not "${text}"`);
  const figure = {};
  for (const part of inner[1].split(', ')) {
    const found = part.match(/^(.+) (\d+)$/);
    if (!found || !Object.hasOwn(CATEGORY_NAMES, found[1])) throw new InstrumentError(`the vocabulary has no usage category written "${part}"`);
    const name = CATEGORY_NAMES[found[1]];
    if (Object.hasOwn(figure, name)) throw new InstrumentError(`the figure ${text} names ${found[1]} twice`);
    figure[name] = Number(found[2]);
  }
  return Object.freeze(figure);
}

function splitFigures(text) {
  const figures = text.split(/(?<=\)) and (?=\()/);
  if (figures.length < 2) throw new InstrumentError(`"calls using" names at least two figures, not ${text}`);
  return figures;
}

export function parseScript(text) {
  const steps = text.split(', then ').flatMap((clause) => {
    const match = CLAUSES.find(([pattern]) => pattern.test(clause));
    if (!match) throw new InstrumentError(`the vocabulary has no stand-in step written "${clause}"`);
    return match[1](...clause.match(match[0]).slice(1));
  });
  const results = steps.filter((step) => step.kind === 'result');
  if (results.length > 1) throw new InstrumentError(`the stand-in reports more than one result: ${text}`);
  const resultAt = steps.findIndex((step) => step.kind === 'result');
  if (resultAt >= 0 && steps.slice(resultAt).some((step) => step.kind === 'call' || step.kind === 'no-call-usage')) {
    throw new InstrumentError(`the stand-in reports usage after its result: ${text}`);
  }
  const last = steps.at(-1);
  if (!ENDINGS.has(last.kind) && !(last.kind === 'hold' && last.until === 'cancel')) {
    throw new InstrumentError(`the stand-in's script never ends: ${text}`);
  }
  return Object.freeze(steps);
}

function addFigures(...figures) {
  const sum = {};
  for (const figure of figures) {
    for (const [name, count] of Object.entries(figure)) sum[name] = (sum[name] ?? 0) + count;
  }
  return sum;
}

function sameFigure(a, b) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => b[key] === a[key]);
}

function describeFigure(figure) {
  return `(${Object.entries(figure).map(([name, count]) => `${name} ${count}`).join(', ')})`;
}

function mintMarker() {
  return `MARKER-${randomBytes(6).toString('hex').toUpperCase()}`;
}

async function loadDriver(module, contract) {
  const path = join(REPO_ROOT, module.path);
  if (!existsSync(path)) throw new InstrumentError(`the FR-003 protocol driver is not implemented yet: ${module.path}`);
  const exported = await import(pathToFileURL(path).href);
  if (typeof exported[module.factory] !== 'function') throw new InstrumentError(`${module.path} does not export ${module.factory}`);
  const driver = await exported[module.factory]({ repoRoot: REPO_ROOT });
  const missing = Object.keys(contract).filter((name) => typeof driver?.[name] !== 'function');
  if (missing.length > 0) throw new InstrumentError(`${module.path} leaves contract methods unimplemented: ${missing.join(', ')}`);
  return driver;
}

export class UsageDsl {
  #driver;
  #jobs = new Map();
  #conversations = new Map();
  #readings = new Map();
  #readBefore = null;
  #marking = false;
  #nextScript = null;
  #delegated = [];

  constructor(driver) {
    this.#driver = driver;
  }

  static async create() {
    return new UsageDsl(await loadDriver(DRIVER_MODULES.usage, UsageDriver));
  }

  async close() {
    await this.#driver.close();
  }

  markPrompts() {
    if (this.#jobs.size > 0) throw new InstrumentError('the scenario asks for marked prompts after creating jobs without them');
    this.#marking = true;
  }

  #job(alias) {
    const job = this.#jobs.get(alias);
    if (!job) throw new InstrumentError(`the scenario refers to job "${alias}" before running it`);
    return job;
  }

  #reading(alias) {
    const reading = this.#readings.get(alias);
    if (!reading) throw new InstrumentError(`the scenario checks the usage of "${alias}" before reading it`);
    return reading;
  }

  #checkFigures(alias, script, prior) {
    const calls = script.filter((step) => step.kind === 'call').map((step) => step.usage);
    const result = script.find((step) => step.kind === 'result');
    if (calls.length === 0 || !result?.usage) return;
    const expected = addFigures(prior, ...calls);
    if (!sameFigure(expected, result.usage)) {
      throw new InstrumentError(`the scenario's figures for "${alias}" do not add up: the conversation before it plus its calls is ${describeFigure(expected)}, its result says ${describeFigure(result.usage)}`);
    }
  }

  #settle(conversation, script) {
    const result = script.find((step) => step.kind === 'result');
    const calls = script.filter((step) => step.kind === 'call').map((step) => step.usage);
    const prior = this.#conversations.get(conversation) ?? {};
    this.#conversations.set(conversation, result?.usage ?? addFigures(prior, ...calls));
  }

  #resolveHow(how) {
    const fresh = how.match(/^fresh in conversation "([^"]+)"$/);
    if (fresh) return { conversation: fresh[1], resume: null };
    const followUp = how.match(/^as a follow-up on "([^"]+)"$/);
    if (followUp) {
      const earlier = this.#job(followUp[1]);
      return { conversation: earlier.conversation, resume: earlier };
    }
    throw new InstrumentError(`the vocabulary has no way to start a job written "${how}"`);
  }

  async #start(alias, { leg, background, how, scriptText, release = 'current', form = 'machine-readable' }) {
    if (this.#jobs.has(alias)) throw new InstrumentError(`the scenario runs job "${alias}" twice`);
    const script = parseScript(scriptText);
    const { conversation, resume } = this.#resolveHow(how);
    if (!resume && this.#conversations.has(conversation)) this.#conversations.delete(conversation);
    this.#checkFigures(alias, script, resume ? this.#conversations.get(conversation) ?? {} : {});
    const marker = this.#marking ? mintMarker() : undefined;
    const prompt = marker ? `${STAND_IN_PROMPT} ${marker}` : STAND_IN_PROMPT;
    const handle = await this.#driver.delegate({
      leg,
      background,
      engine: 'stand-in',
      script,
      conversationId: resume ? undefined : conversation,
      resume: resume?.handle,
      settings: STAND_IN_SETTINGS,
      release,
      form,
      prompt,
      marker,
    });
    const job = { alias, handle, leg, script, conversation, marker };
    this.#jobs.set(alias, job);
    this.#settle(conversation, script);
    return job;
  }

  async #finish(job) {
    const hold = job.script.find((step) => step.kind === 'hold');
    if (hold?.until === 'cancel') {
      await this.#driver.awaitEngineHold(job.handle);
      await this.#driver.cancel(job.handle);
    }
    await this.#driver.awaitJobEnd(job.handle);
  }

  async ran(alias, options) {
    await this.#finish(await this.#start(alias, options));
  }

  async started(alias, options) {
    const job = await this.#start(alias, { ...options, background: true });
    if (job.script.some((step) => step.kind === 'hold')) await this.#driver.awaitEngineHold(job.handle);
  }

  async ranLive(alias, followsAlias) {
    if (!LIVE_SETTINGS.model.startsWith('gemini-')) throw new InstrumentError(`a live check runs a Gemini model only, not ${LIVE_SETTINGS.model}`);
    const earlier = followsAlias ? this.#job(followsAlias) : null;
    const handle = await this.#driver.delegate({
      leg: 'task',
      background: false,
      engine: 'installed',
      resume: earlier?.handle,
      settings: LIVE_SETTINGS,
      release: 'current',
      form: 'machine-readable',
      prompt: earlier ? LIVE_PROMPTS.followUp : LIVE_PROMPTS.fresh,
    });
    this.#jobs.set(alias, { alias, handle, leg: 'task', script: null, conversation: earlier?.conversation ?? null });
    await this.#driver.awaitJobEnd(handle);
  }

  async releaseAndFinish(alias) {
    const job = this.#job(alias);
    await this.#driver.releaseEngine(job.handle);
    await this.#driver.awaitJobEnd(job.handle);
  }

  async releaseToNextHold(alias) {
    const job = this.#job(alias);
    if (job.script.filter((step) => step.kind === 'hold').length < 2) {
      throw new InstrumentError(`the engine of "${alias}" has no further hold to be released to`);
    }
    await this.#driver.releaseEngine(job.handle);
    await this.#driver.awaitEngineHold(job.handle);
  }

  async removeEngine() {
    await this.#driver.removeEngine();
  }

  async read(alias) {
    this.#readBefore = await this.#driver.snapshotStore();
    this.#readings.set(alias, await this.#driver.readUsage(this.#job(alias).handle));
  }

  async readEvery() {
    if (this.#jobs.size === 0) throw new InstrumentError('the scenario reads every job before running any');
    this.#readBefore = await this.#driver.snapshotStore();
    for (const [alias, job] of this.#jobs) this.#readings.set(alias, await this.#driver.readUsage(job.handle));
  }

  planNextDelegation(conversation, scriptText) {
    this.#nextScript = { conversation, scriptText };
  }

  async delegateInBothForms({ leg, background }) {
    if (!this.#nextScript) throw new InstrumentError('the scenario delegates before stating what its engine does');
    const { conversation, scriptText } = this.#nextScript;
    for (const form of ['readable', 'machine-readable']) {
      const alias = `${leg}-${background ? 'background' : 'foreground'}-${form}`;
      const job = await this.#start(alias, { leg, background, how: `fresh in conversation "${conversation}"`, scriptText, form });
      await this.#finish(job);
      this.#delegated.push(job);
    }
  }

  #delegations() {
    if (this.#delegated.length === 0) throw new InstrumentError('the scenario checks delegation reports before delegating');
    return this.#delegated;
  }

  async confirmJobReads(alias, state) {
    await this.#driver.confirmJobReads(this.#job(alias).handle, state);
  }

  async confirmUsageState(alias, state, reason) {
    await this.#driver.confirmUsageState(this.#reading(alias), state, reason);
  }

  async confirmTurn(alias, figureText) {
    await this.#driver.confirmTurn(this.#reading(alias), figureText === null ? null : parseFigure(figureText));
  }

  async confirmConversationFigure(alias, figureText) {
    await this.#driver.confirmConversationFigure(this.#reading(alias), figureText === null ? null : parseFigure(figureText));
  }

  async confirmEveryConversationFigureAsReported() {
    for (const [alias, job] of this.#jobs) {
      const result = job.script.find((step) => step.kind === 'result');
      if (!result?.usage) throw new InstrumentError(`job "${alias}" reported no usage to compare its conversation figure with`);
      await this.#driver.confirmConversationFigure(this.#reading(alias), result.usage);
    }
  }

  async confirmTurnsSumTo(totalAlias) {
    const readings = [...this.#jobs.keys()].map((alias) => this.#reading(alias));
    await this.#driver.confirmTurnsSumTo(readings, this.#reading(totalAlias));
  }

  async confirmTurnEqualsConversation(alias) {
    await this.#driver.confirmTurnEqualsConversation(this.#reading(alias));
  }

  async confirmContext(alias, context) {
    await this.#driver.confirmUsageContext(this.#reading(alias), context);
  }

  async confirmNoZero(alias) {
    await this.#driver.confirmNoZero(this.#reading(alias));
  }

  async confirmCategoryAbsent(alias, word) {
    if (!Object.hasOwn(CATEGORY_NAMES, word)) throw new InstrumentError(`the vocabulary has no usage category written "${word}"`);
    await this.#driver.confirmCategoryAbsent(this.#reading(alias), CATEGORY_NAMES[word]);
  }

  async confirmOnlyReportedFigures(alias) {
    await this.#driver.confirmOnlyReportedFigures(this.#reading(alias), this.#job(alias).handle);
  }

  async confirmReadablePrintsTurn(alias) {
    await this.#driver.confirmReadablePrintsTurn(this.#reading(alias));
  }

  async confirmReadablePrintsState(alias, state) {
    await this.#driver.confirmReadablePrintsState(this.#reading(alias), state);
  }

  async confirmReadableNumbersHeld(alias) {
    await this.#driver.confirmReadableNumbersHeld(this.#reading(alias), this.#job(alias).handle);
  }

  async confirmSameUsage(alias, otherAlias) {
    await this.#driver.confirmSameUsage(this.#reading(alias), this.#reading(otherAlias));
  }

  async confirmStoreUnchangedByReading() {
    if (!this.#readBefore) throw new InstrumentError('the scenario checks the job store before reading any usage');
    await this.#driver.confirmStoreMatches(this.#readBefore);
  }

  async confirmMarkerAbsent(alias) {
    const job = this.#job(alias);
    if (!job.marker) throw new InstrumentError(`job "${alias}" carries no marker to look for`);
    await this.#driver.confirmMarkerAbsent(this.#reading(alias), job.handle, job.marker);
  }

  async confirmReportsNameJobs() {
    for (const job of this.#delegations()) await this.#driver.confirmReportNamesJob(job.handle);
  }

  async confirmEachJobReads(state) {
    for (const job of this.#delegations()) await this.#driver.confirmJobReads(job.handle, state);
  }

  async confirmResultsCarryUsage(conversation) {
    for (const job of this.#delegations()) await this.#driver.confirmResultCarriesUsage(job.handle, conversation);
  }
}
