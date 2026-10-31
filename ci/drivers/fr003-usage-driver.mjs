import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

import { InstrumentError } from '../lib/feature-runner.mjs';
import { CATEGORY_NAMES, JOB_STATES, PREVIOUS_RELEASE, STAND_IN_OTHER_MODEL } from '../lib/fr003-driver-contract.mjs';
import { alive, findExecutable, git, walkFiles, writeLauncher } from './fr001-delegation-driver.mjs';
import { hasOption, optionValue, readEngineRecords } from './fr001-engine-record.mjs';
import { OTHER_MODEL } from './fr001-stand-in-engine.mjs';
import { PLUGIN_DATA_ENV, PLUGIN_ROOT, RUNTIME_ENTRY } from './fr001-plugin-layout.mjs';
import { releasePath, SCRIPTED_KIND } from './fr003-scripted-engine.mjs';

const SYSTEM_DIRS = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];
const SESSION_SETTING = /^(CLAUDE|CODEX)_/;
const USAGE_MEMBERS = Object.freeze(['state', 'reason', 'turn', 'conversation', 'conversationId', 'model', 'effort', 'effortConfirmed']);
const FIGURE_MEMBERS = new Set(['turn', 'conversation']);
const CATEGORIES = new Set(Object.values(CATEGORY_NAMES));
const TERMINAL = new Set(JOB_STATES.filter((state) => state !== 'running'));
const DEADLINE = Object.freeze({ standIn: 60_000, installed: 300_000, read: 15_000, hold: 30_000, release: 10_000, close: 5_000 });
const QUIET_MS = 500;
const POLL_MS = 50;
const WORD = /[A-Za-z0-9_-]/;
const NAME_CHAR = /[A-Za-z0-9_]/;
const LETTER = /[A-Za-z]/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

if (OTHER_MODEL !== STAND_IN_OTHER_MODEL) throw new InstrumentError(`the stand-in's other model ${OTHER_MODEL} is not the contract's ${STAND_IN_OTHER_MODEL}`);

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

function brief(text, size = 160) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > size ? `${flat.slice(0, size)}...` : flat;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key]));
}

function describe(value) {
  return JSON.stringify(value) ?? String(value);
}

function walk(value, visit, path = []) {
  visit(value, path);
  if (Array.isArray(value)) value.forEach((item, i) => walk(item, visit, [...path, String(i)]));
  else if (isObject(value)) for (const [key, item] of Object.entries(value)) walk(item, visit, [...path, key]);
}

function positions(text, needle) {
  const found = [];
  if (!needle) return found;
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) found.push(at);
  return found;
}

function hasWholeWord(text, word, wordChar = WORD) {
  return positions(text, word).some((at) => {
    const before = at === 0 ? ' ' : text[at - 1];
    const after = at + word.length >= text.length ? ' ' : text[at + word.length];
    return !wordChar.test(before) && !wordChar.test(after);
  });
}

function digitRuns(text) {
  return text.match(/\d+/g) ?? [];
}

function figureValues(figure) {
  return isObject(figure) ? Object.values(figure).filter((value) => typeof value === 'number') : [];
}

function subsetSums(values) {
  const sums = new Set();
  const n = values.length;
  for (let mask = 1; mask < 1 << n; mask += 1) {
    let members = 0;
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      if (mask & (1 << i)) {
        members += 1;
        sum += values[i];
      }
    }
    if (members >= 2) sums.add(sum);
  }
  return sums;
}

function addFigure(sum, figure) {
  for (const [name, count] of Object.entries(figure)) sum[name] = (sum[name] ?? 0) + count;
  return sum;
}

function bindsCount(line, name, count) {
  return positions(line, name).some((at) => {
    const before = at === 0 ? ' ' : line[at - 1];
    const end = at + name.length;
    if (NAME_CHAR.test(before) || (end < line.length && NAME_CHAR.test(line[end]))) return false;
    const rest = line.slice(end);
    const run = /\d+/.exec(rest);
    if (!run) return false;
    if (LETTER.test(rest.slice(0, run.index))) return false;
    if (run[0] !== String(count)) return false;
    const next = rest[run.index + run[0].length] ?? '';
    const afterNext = rest[run.index + run[0].length + 1] ?? '';
    if (LETTER.test(next)) return false;
    return !(/[,.'_]/.test(next) && /\d/.test(afterNext));
  });
}

function stepUsages(engine) {
  return engine.events
    .filter((event) => event.event === 'step_update' && event.step_update?.step_type === 'agent_response' && event.step_update?.state === 'DONE' && isObject(event.step_update?.usage))
    .map((event) => event.step_update.usage);
}

function engineResult(engine) {
  return engine?.events.filter((event) => event.event === 'result').at(-1)?.result ?? null;
}

class UsageDriver {
  #repoRoot;
  #runtime;
  #work = null;
  #observations;
  #data;
  #home;
  #repo;
  #previous = null;
  #engineRemoved = false;
  #handles = new WeakMap();
  #readings = new WeakSet();
  #snapshots = new WeakSet();
  #jobs = [];
  #children = new Set();
  #delegations = 0;

  constructor(repoRoot) {
    this.#repoRoot = repoRoot;
    this.#runtime = join(repoRoot, RUNTIME_ENTRY);
  }

  setUp() {
    if (!existsSync(this.#runtime)) throw new InstrumentError(`the plugin ships no runtime to delegate through: ${RUNTIME_ENTRY} does not exist`);
    this.#work = mkdtempSync(join(realpathSync(tmpdir()), 'fr003-'));
    this.#observations = join(this.#work, 'observations');
    this.#data = join(this.#work, 'plugin-data');
    this.#home = join(this.#work, 'home');
    this.#repo = join(this.#work, 'repository');
    for (const dir of [this.#observations, this.#data, this.#home, this.#repo]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(this.#repo, 'README.md'), '# Fixture\n\nA repository whose delegated runs are costed.\n');
    for (const args of [['init', '-q', '-b', 'master'], ['add', '--', 'README.md'], ['-c', 'user.name=FR-003 fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '-m', 'Fixture']]) {
      const out = git(this.#repo, args);
      if (out.status !== 0) throw new InstrumentError(`could not create the fixture repository: git ${args.at(-1)} said ${brief(out.stderr)}`);
    }
    return this;
  }

  #safePath(extra = []) {
    const dirs = [dirname(process.execPath), ...SYSTEM_DIRS];
    const stray = findExecutable('agy', dirs.join(delimiter));
    if (stray) throw new InstrumentError(`cannot keep the installed Antigravity off the search path: ${stray} is on the minimal path`);
    return [...extra, ...dirs].join(delimiter);
  }

  #env({ path, home = this.#home }) {
    const env = {};
    for (const [name, value] of Object.entries(process.env)) if (!SESSION_SETTING.test(name) && name !== 'NODE_OPTIONS' && !name.startsWith('GIT_')) env[name] = value;
    env.PATH = path;
    env.HOME = home;
    env.PWD = this.#repo;
    env[PLUGIN_DATA_ENV] = this.#data;
    return env;
  }

  #readingEnv() {
    return this.#env({ path: this.#safePath() });
  }

  #run(runtime, args, { env = this.#readingEnv(), deadline = DEADLINE.read } = {}) {
    let child;
    const exited = new Promise((done) => {
      const startedAt = Date.now();
      child = spawn(process.execPath, [runtime, ...args], { cwd: this.#repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
      this.#children.add(child);
      const stdout = [];
      const stderr = [];
      let timedOut = false;
      child.stdout.on('data', (chunk) => stdout.push(chunk));
      child.stderr.on('data', (chunk) => stderr.push(chunk));
      const timer = deadline ? setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, deadline) : null;
      let settled = false;
      const settle = (code, signal, error) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.#children.delete(child);
        done({
          argv: args,
          stdout: Buffer.concat(stdout).toString('utf8'),
          stderr: Buffer.concat(stderr).toString('utf8') + (error ? error.message : ''),
          code,
          signal,
          timedOut,
          startedAt,
          endedAt: Date.now(),
        });
      };
      child.on('error', (error) => settle(null, null, error));
      child.on('close', (code, signal) => settle(code, signal));
    });
    return { child, exited };
  }

  async #invoke(runtime, args, options) {
    return this.#run(runtime, args, options).exited;
  }

  #previousRuntime() {
    if (this.#previous) return this.#previous;
    const dir = join(this.#work, 'previous-release');
    mkdirSync(dir);
    const archive = join(this.#work, 'previous-release.tar');
    const out = git(this.#repoRoot, ['archive', '--format=tar', '-o', archive, PREVIOUS_RELEASE, '--', PLUGIN_ROOT]);
    if (out.status !== 0) throw new InstrumentError(`could not extract ${PREVIOUS_RELEASE} from git: ${brief(out.stderr)}`);
    const tar = spawnSync('tar', ['-xf', archive, '-C', dir], { encoding: 'utf8' });
    if (tar.status !== 0) throw new InstrumentError(`could not unpack ${PREVIOUS_RELEASE}: ${brief(tar.stderr)}`);
    const runtime = join(dir, RUNTIME_ENTRY);
    if (!existsSync(runtime)) throw new InstrumentError(`${PREVIOUS_RELEASE} holds no runtime at ${RUNTIME_ENTRY}`);
    this.#previous = runtime;
    return runtime;
  }

  #job(handle) {
    const job = this.#handles.get(handle);
    if (!job) throw new InstrumentError('the scenario names a job this driver did not create');
    return job;
  }

  #label(job) {
    return `job #${job.n} (${job.id})`;
  }

  #engineRecord(job) {
    if (job.crafted) return job.crafted.engine;
    if (!job.tag) return null;
    return readEngineRecords(this.#observations).find((record) => record.kind === SCRIPTED_KIND && record.tag === job.tag) ?? null;
  }

  #requireEngine(job, what) {
    const engine = this.#engineRecord(job);
    if (!engine) throw new InstrumentError(`no stand-in engine ran for ${this.#label(job)}, so ${what} cannot be traced`);
    return engine;
  }

  async #listIds(runtime) {
    const run = await this.#invoke(runtime, ['status', '--all', '--json']);
    let listed;
    try {
      listed = JSON.parse(run.stdout);
    } catch {
      throw new InstrumentError(`the listing of every workspace printed no JSON (exit ${run.code}): ${brief(run.stderr || run.stdout)}`);
    }
    if (!Array.isArray(listed)) throw new InstrumentError(`the listing of every workspace is not a list: ${brief(run.stdout)}`);
    return new Set(listed.map((entry) => entry?.id).filter((id) => typeof id === 'string'));
  }

  #holdSteps(job) {
    return (job.script ?? []).flatMap((step, i) => (step.kind === 'hold' ? [i] : []));
  }

  #nextHold(job, engine) {
    const left = new Set(engine?.left ?? []);
    return this.#holdSteps(job).find((step) => !left.has(step));
  }

  #holdingAt(job, step) {
    const engine = this.#engineRecord(job);
    return engine && engine.holding === step && alive(engine.pid) ? engine : null;
  }

  async delegate(request) {
    const n = this.#delegations + 1;
    this.#delegations = n;
    const installed = request.engine === 'installed';
    if (installed && !String(request.settings?.model ?? '').startsWith('gemini-')) {
      throw new InstrumentError(`a delegation on the installed engine runs a Gemini model only, not ${request.settings?.model}`);
    }
    if (!installed && request.engine !== 'stand-in') throw new InstrumentError(`the driver knows no engine called ${request.engine}`);
    const resumed = request.resume ? this.#job(request.resume) : null;
    const runtime = request.release === 'previous' ? this.#previousRuntime() : this.#runtime;
    const tag = installed ? null : `fr003-${n}-${randomBytes(4).toString('hex')}`;
    const script = installed ? null : request.script;
    let env;
    if (installed) {
      const real = findExecutable('agy', process.env.PATH ?? '');
      if (!real) throw new InstrumentError('Antigravity (agy) is not installed on this machine, so the installed engine cannot run');
      env = this.#env({ path: process.env.PATH, home: process.env.HOME });
    } else if (this.#engineRemoved || script[0]?.kind === 'absent') {
      env = this.#env({ path: this.#safePath() });
    } else {
      const bin = writeLauncher(this.#work, 'fr003-scripted-engine.mjs', 'scriptedStandIn', {
        script,
        observations: this.#observations,
        conversationId: request.conversationId ?? null,
        quote: Boolean(request.marker),
        tag,
      });
      env = this.#env({ path: this.#safePath([bin]) });
    }
    const args = [
      request.leg,
      ...(request.background ? ['--background'] : []),
      ...(resumed ? ['--resume', resumed.id] : []),
      '--model', request.settings.model,
      '--effort', request.settings.effort,
      ...(request.form === 'machine-readable' ? ['--json'] : []),
      '--',
      request.prompt,
    ];
    const before = await this.#listIds(runtime);
    const job = {
      n,
      id: null,
      tag,
      script,
      leg: request.leg,
      background: request.background === true,
      form: request.form,
      installed,
      runtime,
      marker: request.marker ?? null,
      delegation: null,
    };
    const deadline = installed ? DEADLINE.installed : DEADLINE.standIn;
    const { exited } = this.#run(runtime, args, { env, deadline });
    job.exited = exited.then((outcome) => {
      job.delegation = outcome;
      return outcome;
    });
    const firstHold = this.#holdSteps(job)[0];
    const until = Date.now() + deadline;
    for (;;) {
      if (job.delegation) break;
      if (firstHold !== undefined && this.#holdingAt(job, firstHold)) break;
      if (Date.now() > until) throw new Error(`the ${request.leg} delegation #${n} neither returned nor reached its engine's first hold within ${deadline / 1000}s`);
      await sleep(POLL_MS);
    }
    const added = [...(await this.#listIds(runtime))].filter((id) => !before.has(id));
    if (added.length !== 1) {
      const said = job.delegation ? ` (exit ${job.delegation.code}): ${brief(job.delegation.stderr || job.delegation.stdout)}` : '';
      throw new InstrumentError(`the listing shows ${added.length} new jobs after the ${request.leg} delegation #${n}, not one${said}`);
    }
    job.id = added[0];
    const handle = Object.freeze({ id: job.id });
    this.#handles.set(handle, job);
    this.#jobs.push(job);
    return handle;
  }

  async #awaitQuietStore(until) {
    let last = walkFiles(this.#data).join('\n');
    let since = Date.now();
    while (Date.now() - since < QUIET_MS) {
      if (Date.now() > until) throw new Error(`the job store never went quiet for ${QUIET_MS}ms while the engine held`);
      await sleep(POLL_MS);
      const now = walkFiles(this.#data).join('\n');
      if (now !== last) {
        last = now;
        since = Date.now();
      }
    }
  }

  async awaitEngineHold(handle) {
    const job = this.#job(handle);
    if (!job.script) throw new InstrumentError(`${this.#label(job)} runs no stand-in, so it has no hold to wait for`);
    const until = Date.now() + DEADLINE.hold;
    for (;;) {
      const engine = this.#engineRecord(job);
      const step = this.#nextHold(job, engine);
      if (step === undefined) throw new InstrumentError(`the engine of ${this.#label(job)} has left every hold of its script, so there is no further hold to wait for`);
      if (engine && engine.holding === step && alive(engine.pid)) break;
      if (engine?.exitedAt || (engine && !alive(engine.pid))) {
        throw new Error(`the engine of ${this.#label(job)} ended (${engine.terminatedBy ?? `exit ${engine.exitCode}`}) before it reached its hold at step ${step + 1}`);
      }
      if (!engine && job.delegation && TERMINAL.has(await this.#state(job))) throw new Error(`${this.#label(job)} ended without starting its engine, so it never held`);
      if (Date.now() > until) throw new Error(`the engine of ${this.#label(job)} did not reach its hold at step ${step + 1} within ${DEADLINE.hold / 1000}s (exhaustion)`);
      await sleep(POLL_MS);
    }
    await this.#awaitQuietStore(until);
  }

  async releaseEngine(handle) {
    const job = this.#job(handle);
    const engine = this.#engineRecord(job);
    if (!engine || engine.holding === null || engine.holding === undefined || !alive(engine.pid)) {
      throw new InstrumentError(`the engine of ${this.#label(job)} is not holding, so there is nothing to release`);
    }
    const step = engine.holding;
    writeFileSync(releasePath(this.#observations, engine.pid, step), '');
    const until = Date.now() + DEADLINE.release;
    for (;;) {
      const now = this.#engineRecord(job);
      if (now?.left?.includes(step) || now?.exitedAt) return;
      if (Date.now() > until) throw new Error(`the engine of ${this.#label(job)} did not leave its hold at step ${step + 1} within ${DEADLINE.release / 1000}s`);
      await sleep(POLL_MS);
    }
  }

  async cancel(handle) {
    const job = this.#job(handle);
    const run = await this.#invoke(job.runtime, ['cancel', job.id]);
    if (run.timedOut) throw new Error(`the cancel of ${this.#label(job)} did not return within ${DEADLINE.read / 1000}s`);
  }

  async #state(job) {
    const run = await this.#invoke(job.runtime, ['status', job.id, '--json']);
    try {
      return JSON.parse(run.stdout)?.state ?? 'unstated';
    } catch {
      return 'unreadable';
    }
  }

  async awaitJobEnd(handle) {
    const job = this.#job(handle);
    const deadline = job.installed ? DEADLINE.installed : DEADLINE.standIn;
    const until = Date.now() + deadline;
    let state = 'unread';
    for (;;) {
      state = await this.#state(job);
      if (TERMINAL.has(state) && (job.background || job.delegation)) return;
      if (Date.now() > until) {
        throw new Error(`${this.#label(job)} reads ${state}${job.background || job.delegation ? '' : ' and its delegation is still running'} ${deadline / 1000}s after it was delegated (exhaustion)`);
      }
      await sleep(POLL_MS * 2);
    }
  }

  #standInPids() {
    return readEngineRecords(this.#observations).filter((record) => record.kind === SCRIPTED_KIND).map((record) => record.pid);
  }

  async removeEngine() {
    this.#engineRemoved = true;
    const living = this.#standInPids().filter(alive);
    if (living.length > 0) throw new InstrumentError(`a stand-in engine is still running (pid ${living.join(', ')}) after it was removed`);
  }

  #snapshot() {
    const entries = new Map();
    for (const line of walkFiles(this.#data)) {
      if (line.endsWith('/')) entries.set(line, 'directory');
      else {
        const at = line.lastIndexOf(' ');
        entries.set(line.slice(0, at), line.slice(at + 1));
      }
    }
    return entries;
  }

  async snapshotStore() {
    const snapshot = Object.freeze({ entries: this.#snapshot() });
    this.#snapshots.add(snapshot);
    return snapshot;
  }

  async readUsage(handle) {
    const job = this.#job(handle);
    const result = await this.#invoke(this.#runtime, ['result', job.id, '--json']);
    const status = await this.#invoke(this.#runtime, ['status', job.id, '--json']);
    const readable = await this.#invoke(this.#runtime, ['result', job.id]);
    return this.#reading(job, { result, status, readable });
  }

  #reading(job, { result, status, readable }) {
    const reading = Object.freeze({ job, result, status, readable });
    this.#readings.add(reading);
    return reading;
  }

  #requireReading(reading) {
    if (!this.#readings.has(reading)) throw new InstrumentError('the scenario checks a reading this driver did not make');
    return reading;
  }

  #reportName(kind, job) {
    return `\`${kind === 'result' ? 'result' : 'status'} ${job.id} --json\` of ${this.#label(job)}`;
  }

  #document(run, name) {
    let doc;
    try {
      doc = JSON.parse(run.stdout);
    } catch {
      throw new Error(`${name} printed no JSON object (exit ${run.code}): ${brief(run.stdout || run.stderr)}`);
    }
    if (!isObject(doc)) throw new Error(`${name} printed JSON that is not one object: ${brief(run.stdout)}`);
    return doc;
  }

  #usageOf(reading, kind) {
    const name = this.#reportName(kind, reading.job);
    const doc = this.#document(reading[kind], name);
    if (!Object.hasOwn(doc, 'usage')) throw new Error(`${name} holds no usage object`);
    const usage = doc.usage;
    if (!isObject(usage)) throw new Error(`${name} holds a usage that is not an object: ${describe(usage)}`);
    const missing = USAGE_MEMBERS.filter((member) => !Object.hasOwn(usage, member));
    const extra = Object.keys(usage).filter((member) => !USAGE_MEMBERS.includes(member));
    if (missing.length > 0 || extra.length > 0) {
      throw new Error(`${name} holds a usage of another shape: ${[missing.length ? `missing ${missing.join(', ')}` : '', extra.length ? `extra ${extra.join(', ')}` : ''].filter(Boolean).join('; ')}`);
    }
    walk(usage, (value, path) => {
      if (typeof value === 'number' && !FIGURE_MEMBERS.has(path[0])) throw new Error(`${name} holds the number ${value} at usage.${path.join('.')}, outside turn and conversation`);
    });
    for (const member of FIGURE_MEMBERS) {
      const figure = usage[member];
      if (figure === null) continue;
      if (!isObject(figure)) throw new Error(`${name} holds usage.${member} ${describe(figure)}, neither null nor an object`);
      for (const [key, value] of Object.entries(figure)) {
        if (!CATEGORIES.has(key)) throw new Error(`${name} holds usage.${member}.${key}, which is not one of agy's categories`);
        if (!Number.isInteger(value)) throw new Error(`${name} holds usage.${member}.${key} ${describe(value)}, not an integer`);
      }
    }
    return { name, doc, usage };
  }

  #usages(reading) {
    this.#requireReading(reading);
    return ['result', 'status'].map((kind) => this.#usageOf(reading, kind));
  }

  async confirmJobReads(handle, state) {
    const job = this.#job(handle);
    const run = await this.#invoke(this.#runtime, ['status', job.id, '--json']);
    const doc = this.#document(run, `\`status ${job.id} --json\` of ${this.#label(job)}`);
    if (doc.state !== state) throw new Error(`${this.#label(job)} reads ${describe(doc.state)}, not ${state}${doc.reason?.message ? `: ${brief(doc.reason.message)}` : ''}`);
  }

  async confirmUsageState(reading, state, reason) {
    for (const { name, usage } of this.#usages(reading)) {
      if (usage.state !== state) throw new Error(`${name} reads usage ${describe(usage.state)}, not ${state}`);
      if (usage.reason !== reason) throw new Error(`${name} gives the reason ${describe(usage.reason)}, not ${describe(reason)}`);
      if (state === 'pending') {
        for (const member of FIGURE_MEMBERS) if (usage[member] !== null) throw new Error(`${name} reads pending yet holds usage.${member} ${describe(usage[member])}`);
      }
    }
  }

  #confirmFigure(reading, member, figure) {
    const label = member === 'turn' ? 'turn' : 'conversation figure';
    for (const { name, usage } of this.#usages(reading)) {
      const got = usage[member];
      if (figure === null) {
        if (got !== null) throw new Error(`${name} holds the ${label} ${describe(got)}, not none`);
        continue;
      }
      if (got === null) throw new Error(`${name} holds no ${label}, not ${describe(figure)}`);
      for (const [category, count] of Object.entries(figure)) {
        if (!Object.hasOwn(got, category)) throw new Error(`${name} lacks the ${category} of its ${label}, which should be ${count}`);
        if (got[category] !== count) throw new Error(`${name} holds ${category} ${describe(got[category])} in its ${label}, not ${count}`);
      }
      for (const category of Object.keys(got)) {
        if (!Object.hasOwn(figure, category)) throw new Error(`${name} holds ${category} ${describe(got[category])} in its ${label}, a category the run did not report`);
      }
    }
  }

  async confirmTurn(reading, figure) {
    this.#confirmFigure(reading, 'turn', figure);
  }

  async confirmConversationFigure(reading, figure) {
    this.#confirmFigure(reading, 'conversation', figure);
  }

  async confirmUsageContext(reading, context) {
    for (const { name, usage } of this.#usages(reading)) {
      for (const member of ['conversationId', 'model', 'effort']) {
        if (usage[member] !== context[member]) throw new Error(`${name} names ${member} ${describe(usage[member])}, not ${describe(context[member])}`);
      }
      if (usage.effortConfirmed !== false) throw new Error(`${name} marks the effort confirmed: ${describe(usage.effortConfirmed)}`);
    }
  }

  async confirmNoZero(reading) {
    for (const { name, usage } of this.#usages(reading)) {
      walk(usage, (value, path) => {
        if (value === 0) throw new Error(`${name} writes 0 at usage.${path.join('.')}`);
      });
    }
  }

  async confirmCategoryAbsent(reading, category) {
    for (const { name, usage } of this.#usages(reading)) {
      for (const member of FIGURE_MEMBERS) {
        if (isObject(usage[member]) && Object.hasOwn(usage[member], category)) throw new Error(`${name} holds ${category} ${describe(usage[member][category])} in usage.${member}`);
      }
    }
  }

  #reported(job) {
    const engine = this.#requireEngine(job, 'the figures it reported');
    const result = engineResult(engine);
    const conversation = isObject(result?.usage) ? result.usage : null;
    const calls = stepUsages(engine);
    const fresh = !hasOption(engine.argv, 'conversation');
    let turn = null;
    if (conversation) {
      if (fresh) turn = conversation;
      else if (calls.length > 0) turn = calls.reduce(addFigure, {});
    }
    return { turn, conversation };
  }

  async confirmOnlyReportedFigures(reading, handle) {
    const job = this.#job(handle);
    const expected = this.#reported(job);
    for (const { name, usage } of this.#usages(reading)) {
      for (const member of FIGURE_MEMBERS) {
        const want = expected[member];
        const got = usage[member];
        if (want === null && got !== null) throw new Error(`${name} holds usage.${member} ${describe(got)}, a figure the engine did not report`);
        if (want !== null && !deepEqual(got, want)) throw new Error(`${name} holds usage.${member} ${describe(got)}, not the reported ${describe(want)}`);
      }
    }
  }

  async confirmTurnsSumTo(readings, total) {
    for (const reading of readings) this.#requireReading(reading);
    for (const [i, kind] of ['result', 'status'].entries()) {
      const target = this.#usages(total)[i];
      if (!isObject(target.usage.conversation)) throw new Error(`${target.name} holds no conversation figure to sum the turns to`);
      const sum = {};
      for (const reading of readings) {
        const { name, usage } = this.#usageOf(reading, kind);
        if (!isObject(usage.turn)) throw new Error(`${name} holds no turn, so the turns cannot sum to the conversation figure`);
        addFigure(sum, usage.turn);
      }
      if (!deepEqual(sum, target.usage.conversation)) {
        throw new Error(`the turns read through ${kind} --json sum to ${describe(sum)}, not the conversation figure ${describe(target.usage.conversation)} of ${this.#label(total.job)}`);
      }
    }
  }

  async confirmTurnEqualsConversation(reading) {
    for (const { name, usage } of this.#usages(reading)) {
      if (!isObject(usage.turn) || !deepEqual(usage.turn, usage.conversation)) {
        throw new Error(`${name} holds the turn ${describe(usage.turn)}, not equal to its conversation figure ${describe(usage.conversation)}`);
      }
    }
  }

  #readableName(job) {
    return `the readable \`result ${job.id}\` of ${this.#label(job)}`;
  }

  async confirmReadablePrintsTurn(reading) {
    const [{ name, usage }] = this.#usages(reading);
    const turn = usage.turn;
    if (!isObject(turn) || Object.keys(turn).length === 0) throw new Error(`${name} holds the turn ${describe(turn)}, so there is no turn to print`);
    const lines = reading.readable.stdout.split('\n');
    for (const [category, count] of Object.entries(turn)) {
      if (!lines.some((line) => bindsCount(line, category, count))) {
        throw new Error(`${this.#readableName(reading.job)} does not print ${category} with its count ${count}: ${brief(reading.readable.stdout, 300)}`);
      }
    }
  }

  async confirmReadablePrintsState(reading, state) {
    this.#requireReading(reading);
    const text = reading.readable.stdout;
    if (!hasWholeWord(text, state)) throw new Error(`${this.#readableName(reading.job)} does not print ${state}: ${brief(text, 300)}`);
    if (state !== 'unreported') return;
    const [{ name, usage }] = this.#usages(reading);
    if (typeof usage.reason !== 'string') throw new Error(`${name} gives no reason to print: ${describe(usage.reason)}`);
    if (!hasWholeWord(text, usage.reason)) throw new Error(`${this.#readableName(reading.job)} does not print the reason ${usage.reason}: ${brief(text, 300)}`);
  }

  #setAside(doc, job) {
    const copies = new Set();
    const engine = this.#engineRecord(job);
    const result = engineResult(engine);
    if (typeof result?.response === 'string') copies.add(result.response);
    for (const finding of Array.isArray(result?.structured_output?.findings) ? result.structured_output.findings : []) {
      if (!isObject(finding)) continue;
      for (const value of Object.values(finding)) if (typeof value === 'string') copies.add(value);
    }
    walk(doc, (value, path) => {
      if (path[0] === 'usage' || typeof value !== 'string') return;
      if (value === doc.id || ISO_INSTANT.test(value) || value.startsWith('/')) copies.add(value);
    });
    return [...copies].filter((copy) => copy !== '').sort((a, b) => b.length - a.length);
  }

  async confirmReadableNumbersHeld(reading, handle) {
    const job = this.#job(handle);
    const [{ doc, usage }] = this.#usages(reading);
    let text = reading.readable.stdout;
    for (const copy of this.#setAside(doc, job)) text = text.split(copy).join(' ');
    const turn = figureValues(usage.turn);
    const conversation = figureValues(usage.conversation);
    const usageNumbers = new Set([...turn, ...conversation].map(String));
    const elsewhere = new Set();
    walk(doc, (value, path) => {
      if (path[0] === 'usage') return;
      if (typeof value === 'number') elsewhere.add(String(value));
      if (typeof value === 'string') for (const run of digitRuns(value)) elsewhere.add(run);
    });
    const sums = new Set([...subsetSums(turn), ...subsetSums(conversation)]);
    if (isObject(usage.turn) && isObject(usage.conversation)) {
      for (const [category, count] of Object.entries(usage.turn)) {
        if (typeof usage.conversation[category] === 'number') sums.add(count + usage.conversation[category]);
      }
    }
    for (const run of digitRuns(text)) {
      if (!usageNumbers.has(run) && !elsewhere.has(run)) throw new Error(`${this.#readableName(job)} prints ${run}, a number its usage and its record do not hold`);
      if (sums.has(Number(run)) && !usageNumbers.has(String(Number(run)))) throw new Error(`${this.#readableName(job)} prints ${run}, a sum of its usage's counts`);
    }
  }

  async confirmSameUsage(a, b) {
    const left = this.#usages(a);
    const right = this.#usages(b);
    left.forEach((one, i) => {
      if (!deepEqual(one.usage, right[i].usage)) throw new Error(`${one.name} holds ${describe(one.usage)}, but ${right[i].name} holds ${describe(right[i].usage)}`);
    });
  }

  async confirmStoreMatches(before) {
    if (!this.#snapshots.has(before)) throw new InstrumentError('the scenario compares the job store with a snapshot this driver did not take');
    const now = this.#snapshot();
    const problems = [];
    for (const [path, digest] of now) {
      if (!before.entries.has(path)) problems.push(`added ${path}`);
      else if (before.entries.get(path) !== digest) problems.push(`changed ${path}`);
    }
    for (const path of before.entries.keys()) if (!now.has(path)) problems.push(`removed ${path}`);
    if (problems.length > 0) throw new Error(`reading changed the job store: ${problems.join('; ')}`);
  }

  async confirmMarkerAbsent(reading, handle, marker) {
    const job = this.#job(handle);
    const engine = this.#requireEngine(job, 'its marker');
    if (!(optionValue(engine.argv, 'print') ?? '').includes(marker)) throw new InstrumentError(`the engine of ${this.#label(job)} never received its marker ${marker}`);
    const result = engineResult(engine);
    if (typeof result?.response !== 'string' || !result.response.includes(marker)) throw new InstrumentError(`the engine of ${this.#label(job)} did not quote its marker in its final response`);
    if (job.leg === 'review') {
      const findings = result.structured_output?.findings;
      if (!Array.isArray(findings) || findings.length === 0 || !findings.every((finding) => String(finding?.evidence ?? '').includes(marker))) {
        throw new InstrumentError(`the engine of ${this.#label(job)} did not quote its marker in the evidence of each finding`);
      }
    }
    for (const { name, usage } of this.#usages(reading)) {
      walk(usage, (value, path) => {
        if (typeof value === 'string' && value.includes(marker)) throw new Error(`${name} carries the prompt's marker at usage.${path.join('.')}`);
        if (path.length > 0 && path.at(-1).includes(marker)) throw new Error(`${name} carries the prompt's marker in the member name usage.${path.join('.')}`);
      });
    }
  }

  async confirmReportNamesJob(handle) {
    const job = this.#job(handle);
    const delegation = job.delegation ?? await job.exited;
    const said = delegation.stdout;
    const what = `the ${job.form} report of the ${job.leg} delegation that created ${this.#label(job)}`;
    if (job.form === 'machine-readable') {
      let doc;
      try {
        doc = JSON.parse(said);
      } catch {
        throw new Error(`${what} is not one JSON object, so it names no job: ${brief(said)}`);
      }
      if (!isObject(doc)) throw new Error(`${what} is not one JSON object, so it names no job: ${brief(said)}`);
      if (doc.id !== job.id) throw new Error(`${what} names ${describe(doc.id ?? null)}, not ${job.id}`);
      return;
    }
    if (!hasWholeWord(said, job.id)) {
      const found = said.match(/agy-[0-9a-z]+-[0-9a-f]{6}/)?.[0];
      throw new Error(`${what} names ${found ?? 'no job id'}, not ${job.id}: ${brief(said)}`);
    }
  }

  async confirmResultCarriesUsage(handle, conversationId) {
    const job = this.#job(handle);
    const result = await this.#invoke(this.#runtime, ['result', job.id, '--json']);
    const reading = this.#reading(job, { result, status: result, readable: null });
    const { name, doc, usage } = this.#usageOf(reading, 'result');
    if (doc.id !== job.id) throw new Error(`${name} reports the job ${describe(doc.id)}, not ${job.id}`);
    if (usage.conversationId !== conversationId) throw new Error(`${name} holds a usage of conversation ${describe(usage.conversationId)}, not ${conversationId}`);
  }

  craft({ id, leg = 'task', form = 'machine-readable', engine = null, delegation = null }) {
    const n = this.#delegations + 1;
    this.#delegations = n;
    const job = { n, id, leg, form, crafted: { engine }, delegation, exited: Promise.resolve(delegation) };
    const handle = Object.freeze({ id });
    this.#handles.set(handle, job);
    return handle;
  }

  craftReading(handle, { result, status = result, readable = '' }) {
    const job = this.#job(handle);
    const run = (value) => ({ stdout: typeof value === 'string' ? value : JSON.stringify(value), stderr: '', code: 0 });
    return this.#reading(job, { result: run(result), status: run(status), readable: run(readable) });
  }

  async close() {
    if (!this.#work) return;
    const engines = this.#standInPids();
    for (const pid of engines.filter(alive)) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {}
    }
    const until = Date.now() + DEADLINE.close;
    while (engines.some(alive) && Date.now() < until) await sleep(POLL_MS);
    for (const pid of engines.filter(alive)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
    const settleBy = Date.now() + DEADLINE.close;
    for (const job of this.#jobs) {
      while (Date.now() < settleBy && !TERMINAL.has(await this.#state(job))) await sleep(POLL_MS * 2);
    }
    for (const child of this.#children) child.kill('SIGKILL');
    const living = engines.filter(alive);
    rmSync(this.#work, { recursive: true, force: true });
    this.#work = null;
    if (living.length > 0) throw new InstrumentError(`stand-in engines outlived the scenario: pid ${living.join(', ')}`);
  }
}

export async function createUsageDriver({ repoRoot }) {
  return new UsageDriver(repoRoot).setUp();
}

export function createOracleDriver({ repoRoot }) {
  return new UsageDriver(repoRoot);
}
