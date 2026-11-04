import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';

import { InstrumentError } from '../lib/feature-runner.mjs';
import {
  FOCUS_TEXT,
  JOB_STATES,
  ORACLE_RELEASE,
  READING_FORMS,
  RECORD_WATCH_MS,
  SET_ASIDE_PLACEHOLDERS,
  STAND_IN_SETTINGS,
  USAGE_CASES,
  WAITING_OBSERVED_MS,
} from '../lib/fr004-driver-contract.mjs';
import { alive, findExecutable, git, walkFiles, writeLauncher } from './fr001-delegation-driver.mjs';
import { readEngineRecords } from './fr001-engine-record.mjs';
import { AGENTS_DIR, PLUGIN_DATA_ENV, PLUGIN_ROOT, RUNTIME_ENTRY } from './fr001-plugin-layout.mjs';
import { releasePath, SCRIPTED_KIND } from './fr003-scripted-engine.mjs';
import { stillRunningLine } from './fr004-stand-in-runtime.mjs';

const SYSTEM_DIRS = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];
const SESSION_SETTING = /^(CLAUDE|CODEX)_/;
const TERMINAL = new Set(JOB_STATES.filter((state) => state !== 'running'));
const DEADLINE = Object.freeze({ delegation: 60_000, read: 15_000, hold: 30_000, release: 10_000, jobEnd: 30_000, terminalWatch: 30_000, usageCase: 60_000, close: 5_000 });
const QUIET_MS = 500;
const POLL_MS = 50;
const DEFINITION = `${AGENTS_DIR}/agy-delegate.md`;
const STILL_RUNNING_MARK = /^agy: job .* still running after /;
const PLACEHOLDER = /<([A-Za-z0-9_-]+)>/g;
const USAGE_CASE_SCRIPT = Object.freeze([
  Object.freeze({ kind: 'init', model: 'requested' }),
  Object.freeze({ kind: 'result', status: 'SUCCESS', usage: null, findings: 'valid' }),
  Object.freeze({ kind: 'exit', code: 0 }),
]);

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

function brief(text, size = 200) {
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

function without(object, names) {
  return Object.fromEntries(Object.entries(object).filter(([key]) => !names.includes(key)));
}

function parseObject(text, what) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error(`${what} is not one JSON object: ${JSON.stringify(brief(text))}`);
  }
  if (!isObject(doc)) throw new Error(`${what} is not one JSON object: ${JSON.stringify(brief(text))}`);
  return doc;
}

function lines(text) {
  return String(text).replace(/\n$/, '').split('\n');
}

function firstDifference(a, b) {
  const left = String(a).split('\n');
  const right = String(b).split('\n');
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    if (left[i] !== right[i]) return { line: i + 1, left: left[i] ?? '(none)', right: right[i] ?? '(none)' };
  }
  return null;
}

function mintJobId() {
  return `agy-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
}

function templatesIn(text) {
  const found = [];
  let inBlock = false;
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) {
      inBlock = !inBlock;
      continue;
    }
    const candidates = inBlock ? [line.trimStart()] : [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    for (const candidate of candidates) if (candidate.startsWith('agy: job ') && candidate.includes(' still running after ')) found.push(candidate);
  }
  return found;
}

function fillTemplate(template, id, boundMs) {
  const first = /^agy: job <([A-Za-z0-9_-]+)>/.exec(template)?.[1];
  return template.replace(PLACEHOLDER, (_, name) => (name === first ? id : String(boundMs)));
}

export function setAsideValues(doc) {
  const values = [];
  const add = (key, value) => {
    if (value !== undefined && value !== null) values.push({ key, value });
  };
  add('id', doc.id);
  add('createdAt', doc.createdAt);
  add('endedAt', doc.endedAt);
  add('pid', doc.pid);
  add('conversation.id', doc.conversation?.id);
  add('conversation.file', doc.conversation?.file);
  add('usage.conversationId', doc.usage?.conversationId);
  const argv = Array.isArray(doc.argv) ? doc.argv : [];
  add('promptDigest', argv.find((item) => typeof item === 'string' && item.startsWith('sha256:')));
  const schemaAt = argv.indexOf('--json-schema');
  add('schemaPath', schemaAt === -1 ? undefined : argv[schemaAt + 1]);
  return values;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const KEYED_MEMBERS = Object.freeze({ createdAt: 'createdAt', endedAt: 'endedAt', 'usage.conversationId': 'conversationId' });

export function replaceSetAside(text, values, form) {
  let out = String(text);
  if (form === 'machine-readable') {
    for (const value of values.filter((item) => Object.hasOwn(KEYED_MEMBERS, item.key) && typeof item.value === 'string')) {
      out = out.replace(new RegExp(`("${KEYED_MEMBERS[value.key]}":\\s*)${escapeRegExp(JSON.stringify(value.value))}`, 'g'), `$1"${SET_ASIDE_PLACEHOLDERS[value.key]}"`);
    }
  }
  const pid = values.find((value) => value.key === 'pid');
  if (pid && form === 'machine-readable') out = out.replace(new RegExp(`("pid":\\s*)${escapeRegExp(String(pid.value))}(?![0-9])`, 'g'), `$1${SET_ASIDE_PLACEHOLDERS.pid}`);
  if (pid && form === 'readable') out = out.replace(new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(String(pid.value))}(?![A-Za-z0-9_])`, 'g'), SET_ASIDE_PLACEHOLDERS.pid);
  const strings = values
    .filter((value) => value.key !== 'pid')
    .map((value) => ({ key: value.key, text: form === 'machine-readable' ? JSON.stringify(String(value.value)).slice(1, -1) : String(value.value) }))
    .filter((value) => value.text !== '')
    .sort((a, b) => b.text.length - a.text.length);
  for (const value of strings) out = out.split(value.text).join(SET_ASIDE_PLACEHOLDERS[value.key]);
  return out;
}

class BoundedWaitDriver {
  #repoRoot;
  #runtime;
  #definition;
  #work = null;
  #observations;
  #data;
  #home;
  #repo;
  #oracleRuntime = null;
  #usageBin = null;
  #handles = new WeakMap();
  #waits = new WeakMap();
  #readings = new WeakSet();
  #snapshots = new WeakSet();
  #pairs = new WeakMap();
  #jobs = [];
  #children = new Set();
  #delegations = 0;

  constructor(repoRoot, { definition } = {}) {
    this.#repoRoot = repoRoot;
    this.#runtime = join(repoRoot, RUNTIME_ENTRY);
    this.#definition = definition ?? join(repoRoot, DEFINITION);
  }

  setUp() {
    if (!existsSync(this.#runtime)) throw new InstrumentError(`the plugin ships no runtime to delegate through: ${RUNTIME_ENTRY} does not exist`);
    this.#work = mkdtempSync(join(realpathSync(tmpdir()), 'fr004-'));
    this.#observations = join(this.#work, 'observations');
    this.#data = join(this.#work, 'plugin-data');
    this.#home = join(this.#work, 'home');
    this.#repo = join(this.#work, 'repository');
    for (const dir of [this.#observations, this.#data, this.#home, this.#repo]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(this.#repo, 'README.md'), '# Fixture\n\nA repository whose delegated runs wait under a bound.\n');
    for (const args of [['init', '-q', '-b', 'master'], ['add', '--', 'README.md'], ['-c', 'user.name=FR-004 fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '-m', 'Fixture']]) {
      const out = git(this.#repo, args);
      if (out.status !== 0) throw new InstrumentError(`could not create the fixture repository: git ${args.at(-1)} said ${brief(out.stderr)}`);
    }
    this.#usageBin = writeLauncher(this.#work, 'fr003-scripted-engine.mjs', 'scriptedStandIn', { script: USAGE_CASE_SCRIPT, observations: this.#observations, conversationId: null, quote: false, tag: 'fr004-reading' });
    return this;
  }

  #safePath(extra = []) {
    const dirs = [dirname(process.execPath), ...SYSTEM_DIRS];
    const stray = findExecutable('agy', dirs.join(delimiter));
    if (stray) throw new InstrumentError(`cannot keep the installed Antigravity off the search path: ${stray} is on the minimal path`);
    return [...extra, ...dirs].join(delimiter);
  }

  #env(path) {
    const env = {};
    for (const [name, value] of Object.entries(process.env)) if (!SESSION_SETTING.test(name) && name !== 'NODE_OPTIONS' && !name.startsWith('GIT_')) env[name] = value;
    env.PATH = path;
    env.HOME = this.#home;
    env.PWD = this.#repo;
    env[PLUGIN_DATA_ENV] = this.#data;
    return env;
  }

  #readingEnv() {
    return this.#env(this.#safePath([this.#usageBin]));
  }

  #start(runtime, args, { env = this.#readingEnv(), deadline = DEADLINE.read, onExit } = {}) {
    const out = [];
    const err = [];
    const run = { argv: args, startedAt: Date.now(), exitedAt: null, code: null, signal: null, timedOut: false, stdout: '', stderr: '', closed: false };
    const child = spawn(process.execPath, [runtime, ...args], { cwd: this.#repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
    run.child = child;
    run.pid = child.pid;
    this.#children.add(child);
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    run.partial = () => ({ stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    run.started = new Promise((done) => {
      child.once('spawn', done);
      child.once('error', done);
    });
    const timer = deadline ? setTimeout(() => {
      run.timedOut = true;
      child.kill('SIGKILL');
    }, deadline) : null;
    run.exited = new Promise((done) => {
      let settled = false;
      const settle = (error) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.#children.delete(child);
        run.stdout = Buffer.concat(out).toString('utf8');
        run.stderr = Buffer.concat(err).toString('utf8') + (error ? error.message : '');
        run.closed = true;
        done(run);
      };
      child.on('error', (error) => {
        run.exitedAt ??= Date.now();
        settle(error);
      });
      child.on('exit', (code, signal) => {
        run.exitedAt = Date.now();
        run.code = code;
        run.signal = signal;
        onExit?.(run);
        child.once('close', () => settle());
        setTimeout(() => settle(), 2000).unref();
      });
    });
    return run;
  }

  async #invoke(args, options) {
    return this.#start(this.#runtime, args, options).exited;
  }

  #oracleRuntimeEntry() {
    if (this.#oracleRuntime) return this.#oracleRuntime;
    const dir = join(this.#work, 'oracle-release');
    mkdirSync(dir);
    const archive = join(this.#work, 'oracle-release.tar');
    const out = git(this.#repoRoot, ['archive', '--format=tar', '-o', archive, ORACLE_RELEASE, '--', PLUGIN_ROOT]);
    if (out.status !== 0) throw new InstrumentError(`could not extract ${ORACLE_RELEASE} from git: ${brief(out.stderr)}`);
    const tar = spawnSync('tar', ['-xf', archive, '-C', dir], { encoding: 'utf8' });
    if (tar.status !== 0) throw new InstrumentError(`could not unpack ${ORACLE_RELEASE}: ${brief(tar.stderr)}`);
    const runtime = join(dir, RUNTIME_ENTRY);
    if (!existsSync(runtime)) throw new InstrumentError(`${ORACLE_RELEASE} holds no runtime at ${RUNTIME_ENTRY}`);
    this.#oracleRuntime = runtime;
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
    if (job.crafted) return job.crafted.engine ?? null;
    if (!job.tag) return null;
    return readEngineRecords(this.#observations).find((record) => record.kind === SCRIPTED_KIND && record.tag === job.tag) ?? null;
  }

  #engineAliveNow(job) {
    if (job.crafted) return job.crafted.engineAliveNow === true;
    const engine = this.#engineRecord(job);
    return Boolean(engine && !engine.exitedAt && alive(engine.pid));
  }

  async #listIds() {
    const run = await this.#invoke(['status', '--all', '--json']);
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

  #holdingAt(job, step) {
    const engine = this.#engineRecord(job);
    return engine && engine.holding === step && alive(engine.pid) ? engine : null;
  }

  async delegate(request) {
    const n = this.#delegations + 1;
    this.#delegations = n;
    if (request.leg !== 'task' && request.leg !== 'review') throw new InstrumentError(`the driver knows no leg called ${request.leg}`);
    if (request.release !== 'current' && request.release !== ORACLE_RELEASE) throw new InstrumentError(`the driver knows no release called ${request.release}`);
    const resumed = request.resume ? this.#job(request.resume) : null;
    const runtime = request.release === ORACLE_RELEASE ? this.#oracleRuntimeEntry() : this.#runtime;
    const tag = `fr004-${n}-${randomBytes(4).toString('hex')}`;
    const script = request.script;
    const conversationId = request.conversationId ?? randomUUID();
    const bin = script[0]?.kind === 'absent'
      ? null
      : writeLauncher(this.#work, 'fr003-scripted-engine.mjs', 'scriptedStandIn', { script, observations: this.#observations, conversationId, quote: false, tag });
    const env = this.#env(this.#safePath(bin ? [bin] : []));
    const args = [
      request.leg,
      ...(request.background ? ['--background'] : []),
      ...(resumed ? ['--resume', resumed.id] : []),
      '--model', STAND_IN_SETTINGS.model,
      '--effort', STAND_IN_SETTINGS.effort,
      ...(request.maxWaitMs !== undefined ? ['--max-wait-ms', String(request.maxWaitMs)] : []),
      ...(request.form === 'machine-readable' ? ['--json'] : []),
      '--',
      FOCUS_TEXT,
    ];
    const before = await this.#listIds();
    const job = { n, id: null, tag, script, leg: request.leg, background: request.background === true, form: request.form, runtime, notReturned: false, releasedAt: null, terminalAt: null, createdAtMs: null };
    job.run = this.#start(runtime, args, {
      env,
      deadline: null,
      onExit: (run) => {
        const engine = this.#engineRecord(job);
        run.engineAliveAtExit = Boolean(engine && !engine.exitedAt && alive(engine.pid));
      },
    });
    const firstHold = this.#holdSteps(job)[0];
    const until = Date.now() + DEADLINE.delegation;
    for (;;) {
      if (job.run.exitedAt !== null) break;
      if (firstHold !== undefined && this.#holdingAt(job, firstHold)) break;
      if (Date.now() > until) throw new Error(`the ${request.leg} delegation #${n} neither returned nor reached its engine's first hold within ${DEADLINE.delegation / 1000}s (exhaustion)`);
      await sleep(POLL_MS);
    }
    if (job.run.exitedAt !== null) await job.run.exited;
    const added = [...(await this.#listIds())].filter((id) => !before.has(id));
    if (added.length !== 1) {
      const said = job.run.closed ? ` (exit ${job.run.code}): ${brief(job.run.stderr || job.run.stdout)}` : '';
      throw new InstrumentError(`the listing shows ${added.length} new jobs after the ${request.leg} delegation #${n}, not one${said}`);
    }
    job.id = added[0];
    const handle = Object.freeze({ id: job.id });
    this.#handles.set(handle, job);
    this.#jobs.push(job);
    return handle;
  }

  async #createdAtMs(job) {
    if (job.createdAtMs !== null) return job.createdAtMs;
    const doc = parseObject((await this.#invoke(['status', job.id, '--json'])).stdout, `\`status ${job.id} --json\` of ${this.#label(job)}`);
    const at = Date.parse(doc.createdAt);
    if (!Number.isFinite(at)) throw new Error(`${this.#label(job)} records no creation instant: ${JSON.stringify(doc.createdAt)}`);
    job.createdAtMs = at;
    return at;
  }

  async awaitDelegationExit(handle, withinMsOfRecord) {
    const job = this.#job(handle);
    const until = (await this.#createdAtMs(job)) + withinMsOfRecord;
    while (job.run.exitedAt === null && Date.now() < until) await sleep(POLL_MS / 5);
    if (job.run.exitedAt === null) {
      job.notReturned = true;
      return;
    }
    await job.run.exited;
  }

  async #finish(handle) {
    const job = this.#job(handle);
    if (job.script.some((step) => step.kind === 'hold' && step.until === 'cancel')) {
      await this.awaitEngineHold(handle);
      await this.cancel(handle);
    }
    await this.awaitJobEnd(handle);
  }

  async delegateBothReleases(request) {
    const runs = {};
    for (const form of READING_FORMS) {
      const conversationId = randomUUID();
      runs[form] = {};
      for (const release of ['current', ORACLE_RELEASE]) {
        const handle = await this.delegate({ leg: request.leg, background: false, form, script: request.script, resume: request.resume, conversationId, release });
        await this.#finish(handle);
        const job = this.#job(handle);
        await job.run.exited;
        runs[form][release] = { job, values: await this.#setAside(job) };
      }
    }
    const pair = Object.freeze({ leg: request.leg });
    this.#pairs.set(pair, runs);
    return pair;
  }

  async #setAside(job) {
    const run = await this.#invoke(['status', job.id, '--json']);
    return setAsideValues(parseObject(run.stdout, `\`status ${job.id} --json\` of ${this.#label(job)}`));
  }

  async #awaitQuietStore(until) {
    let last = walkFiles(this.#data).join('\n');
    let since = Date.now();
    while (Date.now() - since < QUIET_MS) {
      if (Date.now() > until) throw new Error(`the job store never went quiet for ${QUIET_MS}ms while the engine held (exhaustion)`);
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
    const until = Date.now() + DEADLINE.hold;
    for (;;) {
      const engine = this.#engineRecord(job);
      const left = new Set(engine?.left ?? []);
      const step = this.#holdSteps(job).find((hold) => !left.has(hold));
      if (step === undefined) throw new InstrumentError(`the engine of ${this.#label(job)} has left every hold of its script, so there is no further hold to wait for`);
      if (engine && engine.holding === step && alive(engine.pid)) break;
      if (engine?.exitedAt || (engine && !alive(engine.pid))) {
        throw new Error(`the engine of ${this.#label(job)} ended (${engine.terminatedBy ?? `exit ${engine.exitCode}`}) before it reached its hold at step ${step + 1}`);
      }
      if (!engine && TERMINAL.has(await this.#state(job))) throw new Error(`${this.#label(job)} ended without starting its engine, so it never held`);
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
    job.releasedAt = Date.now();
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
    job.releasedAt = Date.now();
    const run = await this.#start(job.runtime, ['cancel', job.id]).exited;
    if (run.timedOut) throw new Error(`the cancel of ${this.#label(job)} did not return within ${DEADLINE.read / 1000}s`);
  }

  #recordPath(job) {
    return join(this.#data, 'jobs', `${job.id}.json`);
  }

  #recordState(job) {
    try {
      return JSON.parse(readFileSync(this.#recordPath(job), 'utf8'))?.state ?? 'unstated';
    } catch {
      return 'unreadable';
    }
  }

  async #state(job) {
    const run = await this.#invoke(['status', job.id, '--json']);
    try {
      return JSON.parse(run.stdout)?.state ?? 'unstated';
    } catch {
      return 'unreadable';
    }
  }

  #lastActivity(job) {
    const times = [job.run.startedAt, job.releasedAt ?? 0];
    const engine = this.#engineRecord(job);
    if (engine) {
      times.push(engine.startedAt);
      for (const written of engine.written ?? []) times.push(written.at);
      const afterMs = job.script.find((step) => step.kind === 'init')?.afterMs;
      if (afterMs && (engine.written ?? []).length === 0) times.push(engine.startedAt + afterMs);
    }
    return Math.max(...times);
  }

  async awaitJobEnd(handle) {
    const job = this.#job(handle);
    for (;;) {
      const state = await this.#state(job);
      const exited = job.background || job.run.exitedAt !== null;
      if (TERMINAL.has(state) && exited) {
        if (!job.background) await job.run.exited;
        return;
      }
      if (Date.now() - this.#lastActivity(job) > DEADLINE.jobEnd) {
        throw new Error(`${this.#label(job)} reads ${state}${exited ? '' : ' and its delegation has not exited'} ${DEADLINE.jobEnd / 1000}s after its engine's last step was released or played (exhaustion)`);
      }
      await sleep(POLL_MS * 2);
    }
  }

  #reading(fields) {
    const reading = Object.freeze({ ...fields });
    this.#readings.add(reading);
    return reading;
  }

  #requireReading(reading) {
    if (!this.#readings.has(reading)) throw new InstrumentError('the scenario checks a reading this driver did not make');
    return reading;
  }

  delegationOf(handle) {
    const job = this.#job(handle);
    if (job.crafted?.reading) return job.crafted.reading;
    const run = job.run;
    const done = run.closed;
    const { stdout, stderr } = done ? run : run.partial();
    return this.#reading({
      what: `the delegation of ${this.#label(job)}`,
      job,
      form: job.form,
      stdout,
      stderr,
      code: done ? run.code : null,
      startedAt: run.startedAt,
      exitedAt: run.exitedAt,
      returned: done && !job.notReturned && !run.timedOut,
    });
  }

  #mintUnknownId() {
    for (;;) {
      const id = mintJobId();
      if (!existsSync(join(this.#data, 'jobs', `${id}.json`))) return id;
    }
  }

  async beginWait(request) {
    const job = request.job === null ? null : this.#job(request.job);
    const id = job ? job.id : this.#mintUnknownId();
    const args = [
      'status', id, '--wait',
      ...(request.timeoutMs !== undefined ? ['--timeout-ms', String(request.timeoutMs)] : []),
      ...(request.form === 'machine-readable' ? ['--json'] : []),
    ];
    const run = this.#start(this.#runtime, args, { deadline: null });
    await run.started;
    const wait = Object.freeze({ id });
    this.#waits.set(wait, { run, id, job, form: request.form, notReturned: false, returnedBeforeEnd: false });
    return wait;
  }

  #wait(wait) {
    const state = this.#waits.get(wait);
    if (!state) throw new InstrumentError('the scenario names a waiting status this driver did not start');
    return state;
  }

  async awaitWait(wait, limitMs) {
    const state = this.#wait(wait);
    const remaining = state.run.startedAt + limitMs - Date.now();
    const outcome = await Promise.race([state.run.exited, sleep(Math.max(0, remaining)).then(() => null)]);
    if (!outcome) {
      state.notReturned = true;
      state.run.child.kill('SIGKILL');
      await state.run.exited;
    }
    const run = state.run;
    return this.#reading({
      what: `the waiting status of ${state.job ? this.#label(state.job) : `the unknown id ${state.id}`}`,
      job: state.job,
      id: state.id,
      form: state.form,
      stdout: run.stdout,
      stderr: run.stderr,
      code: run.code,
      startedAt: run.startedAt,
      exitedAt: run.exitedAt,
      returned: !state.notReturned,
      returnedBeforeEnd: state.returnedBeforeEnd,
    });
  }

  async readWaiting(request, limitMs) {
    return this.awaitWait(await this.beginWait(request), limitMs);
  }

  #watchTerminal(job) {
    return new Promise((done, fail) => {
      let finished = false;
      let watcher = null;
      const stop = () => {
        finished = true;
        clearInterval(timer);
        clearTimeout(limit);
        watcher?.close();
      };
      const check = () => {
        if (finished) return;
        if (TERMINAL.has(this.#recordState(job))) {
          const at = Date.now();
          stop();
          done(at);
        }
      };
      const timer = setInterval(check, RECORD_WATCH_MS);
      const limit = setTimeout(() => {
        stop();
        fail(new Error(`the record of ${this.#label(job)} did not read ended within ${DEADLINE.terminalWatch / 1000}s of its engine's release (exhaustion)`));
      }, DEADLINE.terminalWatch);
      try {
        watcher = watch(join(this.#data, 'jobs'), (_, name) => {
          if (!name || String(name).startsWith(job.id)) check();
        });
      } catch {}
      check();
    });
  }

  async releaseWhileWaiting(handle, wait) {
    const job = this.#job(handle);
    const state = this.#wait(wait);
    const observedUntil = state.run.startedAt + WAITING_OBSERVED_MS;
    await Promise.race([state.run.exited, sleep(Math.max(0, observedUntil - Date.now()))]);
    if (state.run.exitedAt !== null) state.returnedBeforeEnd = true;
    const terminal = this.#watchTerminal(job);
    terminal.catch(() => {});
    await this.releaseEngine(handle);
    job.terminalAt = await terminal;
  }

  async runUsageCase(request) {
    const template = USAGE_CASES[request.case];
    if (!template) throw new InstrumentError(`the driver contract has no usage case "${request.case}"`);
    const prior = this.#job(request.priorJob);
    const args = template.map((item) => item.replaceAll('<J0>', prior.id).replaceAll('<value>', request.value ?? ''));
    const run = await this.#invoke(args, { deadline: DEADLINE.usageCase });
    return this.#reading({ what: `the runtime asked for ${JSON.stringify(args)}`, job: null, form: 'readable', stdout: run.stdout, stderr: run.stderr, code: run.code, startedAt: run.startedAt, exitedAt: run.exitedAt, returned: !run.timedOut });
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

  async #oneShot(job, form) {
    if (job.crafted) return job.crafted.oneShot[form];
    const run = await this.#invoke(['status', job.id, ...(form === 'machine-readable' ? ['--json'] : [])]);
    return run.stdout;
  }

  #requireReturned(reading) {
    if (!reading.returned) throw new Error(`${reading.what} had not returned; it printed so far: ${JSON.stringify(brief(reading.stdout))}`);
  }

  async confirmHandedBack(reading, handle, boundMs) {
    this.#requireReading(reading);
    const job = this.#job(handle);
    this.#requireReturned(reading);
    const report = await this.#oneShot(job, 'readable');
    const head = `Antigravity ${job.leg} ${job.id}: running`;
    if (lines(report)[0] !== head) throw new Error(`${this.#label(job)} is not running: a one-shot status reads ${JSON.stringify(lines(report)[0])}, not ${JSON.stringify(head)}`);
    const line = stillRunningLine(job.id, boundMs);
    const expected = `${report}${line}\n`;
    if (reading.stdout === expected) return;
    const found = lines(reading.stdout).filter((text) => STILL_RUNNING_MARK.test(text));
    let why;
    if (!reading.stdout.startsWith(report)) why = `it does not begin with the running report of ${this.#label(job)}; first difference at line ${firstDifference(reading.stdout, report)?.line}: ${JSON.stringify(firstDifference(reading.stdout, report)?.left)}`;
    else if (found.length === 0) why = 'it ends without the still-running line';
    else if (found.length > 1) why = `it prints ${found.length} still-running lines`;
    else if (found[0] !== line) why = `its still-running line reads ${JSON.stringify(found[0])}, not ${JSON.stringify(line)}`;
    else why = `it prints ${JSON.stringify(brief(reading.stdout.slice(report.length), 300))} after the running report, not the still-running line alone`;
    throw new Error(`${reading.what} did not hand back ${this.#label(job)} still running after ${boundMs} ms: ${why}`);
  }

  async confirmExitStatus(reading, status) {
    this.#requireReading(reading);
    this.#requireReturned(reading);
    if (reading.code !== status) throw new Error(`${reading.what} exited ${reading.code}, not ${status}; stderr: ${JSON.stringify(brief(reading.stderr))}`);
  }

  async confirmReturnedWithinOfRecord(handle, ms) {
    const job = this.#job(handle);
    const reading = this.delegationOf(handle);
    if (!reading.returned) throw new Error(`the delegation of ${this.#label(job)} had not returned within ${ms} ms of the job's record being created`);
    const span = reading.exitedAt - (await this.#createdAtMs(job));
    if (span > ms) throw new Error(`the delegation of ${this.#label(job)} exited ${span} ms after the job's record was created, not within ${ms} ms`);
  }

  async confirmEngineAliveAtExitAndNow(handle) {
    const job = this.#job(handle);
    const run = job.crafted?.run ?? job.run;
    if (run.exitedAt === null) throw new Error(`the delegation of ${this.#label(job)} has not exited, so its engine cannot have been alive when it exited`);
    if (!run.engineAliveAtExit) throw new Error(`the engine of ${this.#label(job)} was not alive when its delegation exited`);
    if (!this.#engineAliveNow(job)) throw new Error(`the engine of ${this.#label(job)} was alive when its delegation exited, but is not alive now`);
  }

  async confirmEngineAlive(handle) {
    const job = this.#job(handle);
    if (!this.#engineAliveNow(job)) throw new Error(`the engine of ${this.#label(job)} is not alive`);
  }

  async confirmReportReads(reading, handle, state) {
    this.#requireReading(reading);
    const job = this.#job(handle);
    this.#requireReturned(reading);
    const head = `Antigravity ${job.leg} ${job.id}: ${state}`;
    const first = lines(reading.stdout)[0];
    if (first !== head) throw new Error(`${reading.what} begins ${JSON.stringify(first)}, not ${JSON.stringify(head)}`);
    const marked = lines(reading.stdout).find((text) => text.startsWith('agy: job ') && text.includes(' still running after '));
    if (marked !== undefined) throw new Error(`${reading.what} reads ${state} yet prints a still-running line: ${JSON.stringify(marked)}`);
  }

  #engineResult(job) {
    const engine = this.#engineRecord(job);
    return engine?.events?.filter((event) => event.event === 'result').at(-1)?.result ?? null;
  }

  async confirmResultCarriesFinalOutput(handle) {
    const job = this.#job(handle);
    const run = await this.#invoke(['result', job.id]);
    if (run.code !== 0) throw new Error(`\`result ${job.id}\` of ${this.#label(job)} exited ${run.code}: ${JSON.stringify(brief(run.stderr || run.stdout))}`);
    const result = this.#engineResult(job);
    if (!result) throw new InstrumentError(`the engine of ${this.#label(job)} recorded no result event, so there is no final output to trace`);
    if (job.leg === 'task') {
      const at = run.stdout.indexOf('\n\n');
      const body = at === -1 ? null : run.stdout.slice(at + 2).replace(/\n$/, '');
      if (body !== result.response) throw new Error(`\`result ${job.id}\` of ${this.#label(job)} carries the body ${JSON.stringify(brief(body ?? '(none)'))}, not the engine's final response ${JSON.stringify(result.response)}`);
      return;
    }
    const findings = result.structured_output?.findings;
    if (!Array.isArray(findings) || findings.length === 0) throw new InstrumentError(`the engine of ${this.#label(job)} emitted no finding, so the review's findings cannot be traced`);
    const out = lines(run.stdout);
    findings.forEach((finding, i) => {
      const n = i + 1;
      const at = out.findIndex((text, k) => text.startsWith(`${n}. `) && text.includes(finding.claim) && out[k + 1] === `   Evidence: ${finding.evidence}`);
      if (at === -1) throw new Error(`\`result ${job.id}\` of ${this.#label(job)} does not carry finding ${n} (${JSON.stringify(finding.claim)}) with its evidence: ${JSON.stringify(brief(run.stdout, 400))}`);
    });
  }

  async confirmDelegationMarkedStillRunning(handle, maxWaitMs) {
    const job = this.#job(handle);
    const reading = this.delegationOf(handle);
    const doc = parseObject(reading.stdout, `${reading.what}${reading.returned ? '' : ', which had not returned,'} printed what`);
    if (doc.stillRunning !== true) throw new Error(`the record ${reading.what} printed carries stillRunning ${JSON.stringify(doc.stillRunning)}, not true`);
    if (doc.maxWaitMs !== maxWaitMs) throw new Error(`the record ${reading.what} printed carries maxWaitMs ${JSON.stringify(doc.maxWaitMs)}, not ${maxWaitMs}; ${this.#label(job)}`);
  }

  async confirmFieldsAsBackgroundStart(handle, backgroundHandle) {
    const job = this.#job(handle);
    const reading = this.delegationOf(handle);
    const background = this.delegationOf(backgroundHandle);
    const doc = without(parseObject(reading.stdout, `what ${reading.what} printed`), ['stillRunning', 'maxWaitMs']);
    const start = parseObject(background.stdout, `what ${background.what} printed`);
    const names = Object.keys(doc);
    const expected = Object.keys(start);
    if (names.join(',') !== expected.join(',')) throw new Error(`the record ${reading.what} printed has the members ${names.join(', ')}, not the background start's ${expected.join(', ')}`);
    const now = parseObject(await this.#oneShot(job, 'machine-readable'), `a one-shot \`status ${job.id} --json\``);
    if (!deepEqual(doc, now)) {
      const differing = [...new Set([...Object.keys(doc), ...Object.keys(now)])].filter((key) => !deepEqual(doc[key], now[key]));
      throw new Error(`the record ${reading.what} printed differs from what a status of ${this.#label(job)} reads now, in ${differing.join(', ')}`);
    }
  }

  #pair(pair) {
    const runs = this.#pairs.get(pair);
    if (!runs) throw new InstrumentError('the scenario compares a pair of runs this driver did not make');
    return runs;
  }

  #compared(run, form) {
    const reading = run.reading ?? run.job.run;
    return { stdout: replaceSetAside(reading.stdout, run.values, form), stderr: replaceSetAside(reading.stderr, run.values, form), code: reading.code };
  }

  async confirmSameAsOracle(pair) {
    const runs = this.#pair(pair);
    for (const form of READING_FORMS) {
      const current = this.#compared(runs[form].current, form);
      const oracle = this.#compared(runs[form][ORACLE_RELEASE], form);
      for (const stream of ['stdout', 'stderr']) {
        const diff = firstDifference(current[stream], oracle[stream]);
        if (diff) throw new Error(`the ${form} run's ${stream} differs from ${ORACLE_RELEASE}'s at line ${diff.line}: this plugin ${JSON.stringify(diff.left)}, ${ORACLE_RELEASE} ${JSON.stringify(diff.right)}`);
      }
    }
  }

  async confirmSameExitAsOracle(pair) {
    const runs = this.#pair(pair);
    for (const form of READING_FORMS) {
      const current = this.#compared(runs[form].current, form);
      const oracle = this.#compared(runs[form][ORACLE_RELEASE], form);
      if (current.code !== oracle.code) throw new Error(`the ${form} run exited ${current.code}, but ${ORACLE_RELEASE} exited ${oracle.code}`);
    }
  }

  async confirmSameOutput(a, b) {
    const left = this.#job(a);
    const right = this.#job(b);
    const runs = [left, right].map((job) => ({ job, reading: this.delegationOf(job === left ? a : b) }));
    for (const run of runs) this.#requireReturned(run.reading);
    const [one, other] = await Promise.all(runs.map(async (run) => this.#compared({ ...run, values: await this.#setAside(run.job) }, run.job.form)));
    for (const stream of ['stdout', 'stderr']) {
      const diff = firstDifference(one[stream], other[stream]);
      if (diff) throw new Error(`the delegation of ${this.#label(left)} printed on ${stream} something other than the delegation of ${this.#label(right)}, at line ${diff.line}: ${JSON.stringify(diff.left)} against ${JSON.stringify(diff.right)}`);
    }
  }

  async #usageOf(job, command) {
    const run = await this.#invoke([command, job.id, '--json']);
    const doc = parseObject(run.stdout, `\`${command} ${job.id} --json\` of ${this.#label(job)}`);
    if (!isObject(doc.usage)) throw new Error(`\`${command} ${job.id} --json\` of ${this.#label(job)} holds no usage object`);
    return doc.usage;
  }

  async confirmUsageReported(handle) {
    const job = this.#job(handle);
    const usage = await this.#usageOf(job, 'result');
    if (usage.state !== 'reported') throw new Error(`the usage of ${this.#label(job)} reads ${JSON.stringify(usage.state)}, not reported`);
  }

  async confirmSameUsage(a, b) {
    const left = this.#job(a);
    const right = this.#job(b);
    for (const command of ['result', 'status']) {
      const one = await this.#usageOf(left, command);
      const other = await this.#usageOf(right, command);
      if (!deepEqual(one, other)) throw new Error(`\`${command} --json\` reads the usage ${JSON.stringify(one)} for ${this.#label(left)}, but ${JSON.stringify(other)} for ${this.#label(right)}`);
    }
  }

  async confirmReturnedBetween(reading, minMs, maxMs) {
    this.#requireReading(reading);
    this.#requireReturned(reading);
    const span = reading.exitedAt - reading.startedAt;
    if (span < minMs || span > maxMs) throw new Error(`${reading.what} returned ${span} ms after it started, not between ${minMs} and ${maxMs} ms (exit ${reading.code}; stderr ${JSON.stringify(brief(reading.stderr))})`);
  }

  async confirmReturnedWithinOfStart(reading, ms) {
    this.#requireReading(reading);
    this.#requireReturned(reading);
    const span = reading.exitedAt - reading.startedAt;
    if (span > ms) throw new Error(`${reading.what} returned ${span} ms after it started, not within ${ms} ms`);
  }

  async confirmReturnedWithinOfTerminal(wait, handle, ms) {
    this.#requireReading(wait);
    const job = this.#job(handle);
    this.#requireReturned(wait);
    if (wait.returnedBeforeEnd) throw new Error(`${wait.what} returned before ${this.#label(job)} ended (exit ${wait.code}; stdout ${JSON.stringify(brief(wait.stdout))}; stderr ${JSON.stringify(brief(wait.stderr))})`);
    if (job.terminalAt === null) throw new InstrumentError(`the driver recorded no instant at which the record of ${this.#label(job)} first read ended`);
    const earliestTerminal = job.terminalAt - RECORD_WATCH_MS;
    if (wait.exitedAt < earliestTerminal) throw new Error(`${wait.what} returned ${earliestTerminal - wait.exitedAt} ms before the earliest instant the record of ${this.#label(job)} can have first read ended (${RECORD_WATCH_MS} ms before the driver saw it end)`);
    const late = wait.exitedAt - job.terminalAt;
    if (late > ms) throw new Error(`${wait.what} returned ${late} ms after the record of ${this.#label(job)} first read ended, not within ${ms} ms`);
  }

  async confirmWaitMarkedStillRunning(wait, handle, timeoutMs) {
    this.#requireReading(wait);
    const job = this.#job(handle);
    this.#requireReturned(wait);
    const doc = parseObject(wait.stdout, `what ${wait.what} printed`);
    if (doc.stillRunning !== true) throw new Error(`the record ${wait.what} printed carries stillRunning ${JSON.stringify(doc.stillRunning)}, not true`);
    if (doc.timeoutMs !== timeoutMs) throw new Error(`the record ${wait.what} printed carries timeoutMs ${JSON.stringify(doc.timeoutMs)}, not ${timeoutMs}`);
    const now = parseObject(await this.#oneShot(job, 'machine-readable'), `a one-shot \`status ${job.id} --json\``);
    const rest = without(doc, ['stillRunning', 'timeoutMs']);
    if (JSON.stringify(rest) !== JSON.stringify(now)) throw new Error(`the record ${wait.what} printed, without its two marks, is not member for member and in order the record a status of ${this.#label(job)} reads now`);
  }

  async confirmSameAsOneShot(wait, handle) {
    this.#requireReading(wait);
    const job = this.#job(handle);
    this.#requireReturned(wait);
    const oneShot = await this.#oneShot(job, wait.form);
    if (wait.code !== 0) throw new Error(`${wait.what} exited ${wait.code}, not 0; stderr: ${JSON.stringify(brief(wait.stderr))}`);
    if (wait.stderr !== '') throw new Error(`${wait.what} printed on stderr: ${JSON.stringify(brief(wait.stderr))}`);
    const diff = firstDifference(wait.stdout, oneShot);
    if (diff) throw new Error(`${wait.what} printed something other than a one-shot status of ${this.#label(job)}, at line ${diff.line}: ${JSON.stringify(diff.left)} against ${JSON.stringify(diff.right)}`);
  }

  async confirmSaysNoJob(reading) {
    this.#requireReading(reading);
    this.#requireReturned(reading);
    if (reading.code !== 1) throw new Error(`${reading.what} exited ${reading.code}, not 1; stderr: ${JSON.stringify(brief(reading.stderr))}`);
    if (reading.stdout !== '') throw new Error(`${reading.what} printed on stdout: ${JSON.stringify(brief(reading.stdout))}`);
    const at = reading.stderr.indexOf('no Antigravity job');
    if (at === -1 || reading.stderr.indexOf(reading.id, at) === -1) throw new Error(`${reading.what} did not say there is no Antigravity job ${reading.id}: ${JSON.stringify(brief(reading.stderr))}`);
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
    if (problems.length > 0) throw new Error(`the job store changed: ${problems.join('; ')}`);
  }

  async confirmRefusedAsUsage(reading) {
    this.#requireReading(reading);
    this.#requireReturned(reading);
    if (reading.code !== 2) throw new Error(`${reading.what} exited ${reading.code}, not 2 (stdout ${JSON.stringify(brief(reading.stdout))}; stderr ${JSON.stringify(brief(reading.stderr))})`);
    if (reading.stdout !== '') throw new Error(`${reading.what} exited 2 but printed on stdout: ${JSON.stringify(brief(reading.stdout))}`);
    if (!/usage/i.test(reading.stderr)) throw new Error(`${reading.what} exited 2 without the word usage on stderr: ${JSON.stringify(brief(reading.stderr))}`);
  }

  async confirmLineMatchesTemplate(reading, handle, boundMs) {
    this.#requireReading(reading);
    const job = this.#job(handle);
    const text = existsSync(this.#definition) ? readFileSync(this.#definition, 'utf8') : '';
    const found = [...new Set(templatesIn(text))];
    if (found.length === 0) throw new Error(`the subagent definition ${DEFINITION} holds no still-running line template`);
    if (found.length > 1) throw new Error(`the subagent definition ${DEFINITION} holds ${found.length} different still-running line templates: ${found.map((item) => JSON.stringify(item)).join(', ')}`);
    const filled = fillTemplate(found[0], job.id, boundMs);
    const last = lines(reading.stdout).at(-1);
    if (last !== filled) throw new Error(`the last line ${reading.what} printed, ${JSON.stringify(last)}, is not the definition's template filled in: ${JSON.stringify(filled)}`);
    const line = stillRunningLine(job.id, boundMs);
    if (last !== line) throw new Error(`the last line ${reading.what} printed, ${JSON.stringify(last)}, is not the still-running line ${JSON.stringify(line)}`);
  }

  craftJob({ id, leg = 'task', form = 'readable', reading = null, run = null, oneShot = {}, engineAliveNow = false, createdAtMs = null, terminalAt = null }) {
    const n = this.#delegations + 1;
    this.#delegations = n;
    const job = { n, id, leg, form, script: [], crafted: { oneShot, engineAliveNow, run }, createdAtMs, terminalAt, notReturned: false };
    job.run = run ?? { exitedAt: null };
    const handle = Object.freeze({ id });
    this.#handles.set(handle, job);
    if (reading) job.crafted.reading = this.craftReading({ job: handle, ...reading });
    return handle;
  }

  craftReading({ job = null, what = 'the crafted reading', form = 'readable', stdout = '', stderr = '', code = 0, startedAt = 0, exitedAt = 0, returned = true, returnedBeforeEnd = false, id }) {
    const owner = job ? this.#job(job) : null;
    return this.#reading({ what, job: owner, id: id ?? owner?.id, form, stdout, stderr, code, startedAt, exitedAt, returned, returnedBeforeEnd });
  }

  craftPair(runs) {
    const pair = Object.freeze({ leg: 'task' });
    this.#pairs.set(pair, runs);
    return pair;
  }

  async close() {
    if (!this.#work) return;
    const until = Date.now() + DEADLINE.close;
    const standIns = () => readEngineRecords(this.#observations).filter((record) => record.kind === SCRIPTED_KIND);
    for (;;) {
      const holding = standIns().filter((engine) => engine.holding !== null && engine.holding !== undefined && !engine.exitedAt && alive(engine.pid));
      if (holding.length === 0 || Date.now() > until) break;
      for (const engine of holding) writeFileSync(releasePath(this.#observations, engine.pid, engine.holding), '');
      await sleep(POLL_MS);
    }
    const pids = standIns().map((engine) => engine.pid);
    while (pids.some(alive) && Date.now() < until) await sleep(POLL_MS);
    for (const pid of pids.filter(alive)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
    const childrenBy = Date.now() + DEADLINE.close;
    while (this.#children.size > 0 && Date.now() < childrenBy) await sleep(POLL_MS);
    for (const child of this.#children) child.kill('SIGKILL');
    const settleBy = Date.now() + DEADLINE.close;
    for (const job of this.#jobs) {
      while (Date.now() < settleBy && !TERMINAL.has(this.#recordState(job))) await sleep(POLL_MS);
    }
    const living = pids.filter(alive);
    rmSync(this.#work, { recursive: true, force: true });
    this.#work = null;
    if (living.length > 0) throw new InstrumentError(`stand-in engines outlived the scenario: pid ${living.join(', ')}`);
  }
}

export async function createBoundedWaitDriver({ repoRoot }) {
  return new BoundedWaitDriver(repoRoot).setUp();
}

export function createOracleDriver({ repoRoot, definition }) {
  return new BoundedWaitDriver(repoRoot, { definition });
}
