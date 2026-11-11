//status: Approved
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { InstrumentError } from './feature-runner.mjs';
import { DRIVER_MODULES, DefaultSettingsDriver, LEGS } from './fr005-driver-contract.mjs';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const NAMEABLE_SETTINGS = new Set(['model', 'effort']);

async function loadDriver(module, contract) {
  const path = join(REPO_ROOT, module.path);
  if (!existsSync(path)) throw new InstrumentError(`the FR-005 protocol driver is not implemented yet: ${module.path}`);
  const exported = await import(pathToFileURL(path).href);
  if (typeof exported[module.factory] !== 'function') throw new InstrumentError(`${module.path} does not export ${module.factory}`);
  const driver = await exported[module.factory]({ repoRoot: REPO_ROOT });
  const missing = Object.keys(contract).filter((name) => typeof driver?.[name] !== 'function');
  if (missing.length > 0) throw new InstrumentError(`${module.path} leaves contract methods unimplemented: ${missing.join(', ')}`);
  return driver;
}

let installedReview = null;

export async function closeInstalledReview() {
  const shared = installedReview;
  installedReview = null;
  const host = await shared?.catch(() => null);
  await host?.close();
}

function settings(model, effort) {
  return Object.freeze({ model, effort });
}

export class DefaultSettingsDsl {
  #own;
  #driver;
  #project = null;
  #jobs = new Map();
  #latest = null;

  constructor(driver) {
    this.#own = driver;
    this.#driver = driver;
  }

  static async create() {
    return new DefaultSettingsDsl(await loadDriver(DRIVER_MODULES.defaultSettings, DefaultSettingsDriver));
  }

  async close() {
    await this.#own.close();
  }

  #job(alias = 'latest') {
    const job = alias === 'latest' ? this.#latest : this.#jobs.get(alias);
    if (!job) throw new InstrumentError(`the scenario refers to ${alias === 'latest' ? 'a job' : `the ${alias} job`} before delegating one`);
    return job;
  }

  async projectWithPlantedDefect() {
    this.#project = await this.#driver.createProject();
  }

  async #delegate({ leg, named = {}, alias = 'latest', resume, engine = 'stand-in' }) {
    if (!LEGS.includes(leg)) throw new InstrumentError(`the vocabulary has no leg called "${leg}"`);
    if (!this.#project) throw new InstrumentError('the scenario delegates before it has a project');
    const request = { project: this.#project, leg, engine, settings: Object.freeze({ ...named }) };
    if (resume) request.resume = this.#job(resume);
    const job = await this.#driver.delegate(request);
    this.#jobs.set(alias, job);
    this.#latest = job;
  }

  async delegateNamingNothing(leg) {
    await this.#delegate({ leg });
  }

  async delegateNamingOnly(leg, setting, value) {
    if (!NAMEABLE_SETTINGS.has(setting)) throw new InstrumentError(`the vocabulary has no engine setting called "${setting}"`);
    await this.#delegate({ leg, named: { [setting]: value } });
  }

  async delegateNamingBoth(leg, model, effort) {
    await this.#delegate({ leg, named: { model, effort } });
  }

  async earlierTaskNamingOnlyModel(model) {
    await this.projectWithPlantedDefect();
    await this.#delegate({ leg: 'task', named: { model }, alias: 'earlier' });
  }

  async followUpNamingNothing() {
    await this.#delegate({ leg: 'task', resume: 'earlier', alias: 'follow-up' });
  }

  async installedReviewNamingNothing() {
    installedReview ??= DefaultSettingsDsl.create().then(async (host) => {
      await host.projectWithPlantedDefect();
      await host.#delegate({ leg: 'review', engine: 'installed' });
      return host;
    });
    const host = await installedReview;
    this.#driver = host.#driver;
    this.#project = host.#project;
    this.#latest = host.#latest;
  }

  async confirmDocumentedDefaults(model, effort) {
    await this.#driver.confirmDocumentedDefaults(settings(model, effort));
  }

  async confirmEngineAskedFor(model, effort) {
    await this.#driver.confirmEngineAskedFor(this.#job(), settings(model, effort));
  }

  async confirmResultCarries(model, effort) {
    await this.#driver.confirmResultCarriesSettings(this.#job(), settings(model, effort));
  }

  async confirmContinuedEarlierConversation() {
    await this.#driver.confirmEngineAskedToContinue(this.#job(), this.#job('earlier'));
  }

  async confirmSucceededAndVerified() {
    await this.#driver.confirmSucceededAndVerified(this.#job());
  }

  async confirmModelConfirmedAs(model) {
    await this.#driver.confirmModelConfirmedAs(this.#job(), model);
  }

  async confirmEffortUnconfirmedAs(effort) {
    await this.#driver.confirmEffortUnconfirmedAs(this.#job(), effort);
  }

  async confirmFindingsSatisfySchema() {
    await this.#driver.confirmFindingsSatisfySchema(this.#job());
  }

  async confirmProjectUnchanged() {
    if (!this.#project) throw new InstrumentError('the scenario checks a project before it has one');
    await this.#driver.confirmProjectUnchanged(this.#project);
  }
}
