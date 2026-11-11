import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';

import { InstrumentError } from '../lib/feature-runner.mjs';
import { ENGINES, LEGS } from '../lib/fr005-driver-contract.mjs';
import { alive, canonical, excerpt, findExecutable, git, walkFiles, writeLauncher } from './fr001-delegation-driver.mjs';
import { optionValue, readEngineRecords, readSteps } from './fr001-engine-record.mjs';
import { validate } from './fr001-json-schema.mjs';
import { DEFAULTS_DOC, FINDINGS_SCHEMA, PLUGIN_ROOT, RUNTIME_ENTRY, conversationStore } from './fr001-plugin-layout.mjs';

const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);
const USER_INPUT_STEP = 14;
const SYSTEM_DIRS = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];
const STAND_IN_BEHAVIOUR = 'completes-normally';
const TASK_TEXT = 'The add(a, b) function in math.mjs returns the wrong value. Fix it so that it returns the sum of a and b.';
const FIXTURE = Object.freeze({
  'math.mjs': 'export function add(a, b) {\n  return a - b;\n}\n',
  'strings.mjs': 'export function upper(s) {\n  return s.toUpperCase();\n}\n',
  'README.md': '# Fixture\n\nA small module pair used to exercise delegation.\n',
});
const DEADLINE = Object.freeze({
  'stand-in': Object.freeze({ invocation: 60_000, terminal: 60_000 }),
  installed: Object.freeze({ invocation: 600_000, terminal: 900_000 }),
  read: 30_000,
});
const POLL_MS = 200;
const ENGINE_SECTION = 'Engine settings';
const STATED = Object.freeze({ model: /Default model:\s*`([^`]*)`/, effort: /Default effort:\s*`([^`]*)`/ });
const NAMES_A_DEFAULT = /default model|default effort/i;
const DEFAULT_WORD = /\bdefault\b/i;
const GEMINI_ID = /\bgemini-[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?/i;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

function optionValues(argv, name) {
  const values = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === `--${name}`) values.push(argv[i + 1]);
    else if (argv[i].startsWith(`--${name}=`)) values.push(argv[i].slice(name.length + 3));
  }
  return values;
}

function shown(values) {
  return values.length === 0 ? 'none' : values.join(' and ');
}

function routingOf(args) {
  const end = args.indexOf('--');
  return end === -1 ? args : args.slice(0, end);
}

function countOption(args, flag) {
  return args.filter((token) => token === flag || token.startsWith(`${flag}=`)).length;
}

function readmeSections(lines) {
  const headings = [];
  let fenced = false;
  lines.forEach((line, i) => {
    if (FENCE.test(line)) fenced = !fenced;
    if (fenced) return;
    const heading = HEADING.exec(line);
    if (heading) headings.push({ index: i, level: heading[1].length, title: heading[2] });
  });
  return headings.map((heading, n) => {
    const next = headings.slice(n + 1).find((later) => later.level <= heading.level);
    return { ...heading, from: heading.index + 1, to: next ? next.index : lines.length };
  });
}

function statedValue(line) {
  return /`([^`]+)`/.exec(line)?.[1] ?? GEMINI_ID.exec(line)?.[0] ?? null;
}

function reportedConversation(engine) {
  for (const event of engine.events ?? []) {
    const id = event.conversation_id ?? event.result?.conversation_id;
    if (id) return id;
  }
  return null;
}

class FR005DefaultSettingsDriver {
  #repoRoot;
  #runtime;
  #work = null;
  #observations;
  #data;
  #home;
  #session = null;
  #setups = new Map();
  #readme = null;

  constructor(repoRoot) {
    this.#repoRoot = repoRoot;
    this.#runtime = join(repoRoot, RUNTIME_ENTRY);
  }

  #workDir() {
    if (this.#work) return this.#work;
    this.#work = mkdtempSync(join(realpathSync(tmpdir()), 'fr005-'));
    this.#observations = join(this.#work, 'observations');
    this.#data = join(this.#work, 'plugin-data');
    this.#home = join(this.#work, 'home');
    for (const dir of [this.#observations, this.#data, this.#home]) mkdirSync(dir, { recursive: true });
    return this.#work;
  }

  #sessionEnvironment() {
    if (this.#session) return this.#session;
    const id = randomUUID();
    const transcript = join(this.#workDir(), 'session', `${id}.jsonl`);
    mkdirSync(dirname(transcript), { recursive: true });
    writeFileSync(transcript, `${JSON.stringify({ type: 'user', sessionId: id, message: { role: 'user', content: 'delegate to Antigravity' } })}\n`);
    this.#session = {
      CLAUDE_PLUGIN_DATA: this.#data,
      CLAUDE_PLUGIN_ROOT: join(this.#repoRoot, PLUGIN_ROOT),
      CODEX_COMPANION_TRANSCRIPT_PATH: transcript,
      CODEX_COMPANION_SESSION_ID: id,
    };
    return this.#session;
  }

  #safePath(bin) {
    const dirs = [dirname(process.execPath), ...SYSTEM_DIRS];
    const stray = findExecutable('agy', dirs.join(delimiter));
    if (stray) throw new InstrumentError(`cannot keep the installed Antigravity away from the stand-in: ${stray} is on the minimal path`);
    return [bin, ...dirs].join(delimiter);
  }

  #engineSetup(engine) {
    if (!ENGINES.includes(engine)) throw new InstrumentError(`the driver knows no engine called "${engine}"`);
    if (this.#setups.has(engine)) return this.#setups.get(engine);
    const work = this.#workDir();
    let setup;
    if (engine === 'stand-in') {
      const bin = writeLauncher(work, 'fr001-stand-in-engine.mjs', 'standIn', { behaviour: STAND_IN_BEHAVIOUR, observations: this.#observations });
      setup = { path: this.#safePath(bin), home: this.#home };
    } else {
      const realEngine = findExecutable('agy', process.env.PATH ?? '');
      if (!realEngine) throw new InstrumentError('Antigravity (agy) is not on the search path of this session, so the installed engine cannot be observed');
      const bin = writeLauncher(work, 'fr001-engine-pass-through.mjs', 'passThrough', { realEngine, observations: this.#observations, store: conversationStore(process.env.HOME), tamper: null });
      setup = { path: [bin, process.env.PATH].join(delimiter), home: process.env.HOME };
    }
    this.#setups.set(engine, setup);
    return setup;
  }

  #env(setup, cwd) {
    const env = { ...process.env, PATH: setup.path, HOME: setup.home, PWD: cwd, ...this.#sessionEnvironment() };
    delete env.NODE_OPTIONS;
    return env;
  }

  #run(args, { env, cwd, deadline }) {
    return new Promise((done) => {
      const child = spawn(process.execPath, [this.#runtime, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
      const argv = child.spawnargs.slice(2);
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, deadline);
      child.on('error', (error) => {
        clearTimeout(timer);
        done({ argv, code: null, signal: null, stdout, stderr: `${stderr}${error.message}`, timedOut });
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        done({ argv, code, signal, stdout, stderr, timedOut });
      });
    });
  }

  #parse(run, what) {
    if (run.timedOut) throw new Error(`${what} did not finish on its own`);
    try {
      return JSON.parse(run.stdout);
    } catch {
      throw new Error(`${what} printed no readable report (exit ${run.code ?? run.signal}): ${excerpt(run.stdout || run.stderr)}`);
    }
  }

  #checkInvocation(args, settings) {
    const routing = routingOf(args);
    const expected = { '--model': Object.hasOwn(settings, 'model') ? 1 : 0, '--effort': Object.hasOwn(settings, 'effort') ? 1 : 0 };
    const wrong = Object.entries(expected).filter(([flag, count]) => countOption(routing, flag) !== count);
    if (wrong.length > 0) {
      throw new InstrumentError(`the runtime was started with ${JSON.stringify(args)}, which does not name ${wrong.map(([flag, count]) => `${flag} ${count === 1 ? 'exactly once' : 'not at all'}`).join(' and ')} as the request does, so the scenario would not test the fallback it names`);
    }
  }

  async createProject() {
    const dir = mkdtempSync(join(this.#workDir(), 'project-'));
    for (const [name, text] of Object.entries(FIXTURE)) writeFileSync(join(dir, name), text);
    for (const args of [['init', '-q', '-b', 'master'], ['add', '--', ...Object.keys(FIXTURE)], ['-c', 'user.name=FR-005 fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '-m', 'Fixture with a planted defect']]) {
      const out = git(dir, args);
      if (out.status !== 0) throw new InstrumentError(`could not create the fixture project: git ${args[0]} said ${excerpt(out.stderr)}`);
    }
    return { dir, before: null };
  }

  #tree(project) {
    const status = git(project.dir, ['status', '--porcelain', '--untracked-files=all', '--ignored']).stdout;
    const files = walkFiles(project.dir, (rel) => rel === '.git' || rel.startsWith('.git/')).filter((line) => !line.endsWith('/'));
    return { status, files };
  }

  async delegate(request) {
    const { project, leg, engine, settings = {}, resume } = request;
    if (!LEGS.includes(leg)) throw new InstrumentError(`the driver knows no leg called "${leg}"`);
    if (!project?.dir) throw new InstrumentError('the scenario delegates in a project this driver did not create');
    if (!existsSync(this.#runtime)) throw new InstrumentError(`the plugin ships no runtime to delegate through: ${RUNTIME_ENTRY} does not exist`);
    const setup = this.#engineSetup(engine);
    const args = [leg];
    if (resume) {
      if (!resume.id) throw new InstrumentError('the scenario resumes a job that has no id');
      args.push('--resume', resume.id);
    }
    if (Object.hasOwn(settings, 'model')) args.push('--model', settings.model);
    if (Object.hasOwn(settings, 'effort')) args.push('--effort', settings.effort);
    args.push('--json');
    if (leg === 'task') args.push('--', TASK_TEXT);
    project.before ??= this.#tree(project);
    const env = this.#env(setup, project.dir);
    const job = { id: null, project, leg, engine, env, from: Date.now(), until: null, crafted: null };
    const run = await this.#run(args, { env, cwd: project.dir, deadline: DEADLINE[engine].invocation });
    this.#checkInvocation(run.argv, settings);
    const report = this.#parse(run, `the ${leg} delegation`);
    if (!report?.id) throw new Error(`the ${leg} delegation reported no job id: ${excerpt(run.stdout)}`);
    job.id = report.id;
    await this.#readTerminal(job, 'status', DEADLINE[engine].terminal);
    job.until = Date.now();
    return job;
  }

  async #reading(job, kind) {
    if (job.crafted) return job.crafted[kind] ?? job.crafted.result;
    const run = await this.#run([kind, job.id, '--json'], { env: job.env, cwd: job.project.dir, deadline: DEADLINE.read });
    return this.#parse(run, `the ${kind} read of job ${job.id}`);
  }

  async #readTerminal(job, kind, deadline = DEADLINE.read) {
    const until = Date.now() + deadline;
    for (;;) {
      const report = await this.#reading(job, kind);
      if (TERMINAL.has(report?.state)) return report;
      if (Date.now() > until) throw new Error(`job ${job.id} still reads ${report?.state ?? 'nothing'} after ${Math.round(deadline / 1000)}s`);
      await sleep(POLL_MS);
    }
  }

  #enginesOf(job) {
    if (job.crafted) return job.crafted.engine ? [job.crafted.engine] : [];
    return readEngineRecords(this.#observations).filter((record) => record.startedAt >= job.from && (job.until === null || record.startedAt <= job.until));
  }

  #oneEngine(job) {
    const engines = this.#enginesOf(job);
    if (engines.length === 0) throw new Error(`job ${job.id} started no Antigravity process`);
    if (engines.length > 1) throw new Error(`job ${job.id} started ${engines.length} Antigravity processes, not one`);
    return engines[0];
  }

  #readmeText() {
    if (this.#readme !== null) return this.#readme;
    const path = join(this.#repoRoot, DEFAULTS_DOC);
    if (!existsSync(path)) throw new Error(`the plugin documents no default engine settings: ${DEFAULTS_DOC} does not exist`);
    return readFileSync(path, 'utf8');
  }

  async confirmDocumentedDefaults(settings) {
    const lines = this.#readmeText().split('\n');
    const problems = new Map();
    const section = readmeSections(lines).find((heading) => heading.title === ENGINE_SECTION);
    const accepted = new Set();
    if (!section) problems.set('section', `${DEFAULTS_DOC} has no section headed "${ENGINE_SECTION}"`);
    for (const setting of ['model', 'effort']) {
      if (!section) break;
      const stating = [];
      for (let i = section.from; i < section.to; i += 1) if (STATED[setting].test(lines[i])) stating.push(i);
      if (stating.length === 0) problems.set(`section-${setting}`, `the "${ENGINE_SECTION}" section states no default ${setting} as "Default ${setting}: \`...\`"`);
      if (stating.length > 1) for (const i of stating) problems.set(i + 1, `line ${i + 1} is one of ${stating.length} lines under "${ENGINE_SECTION}" stating the default ${setting}, here ${STATED[setting].exec(lines[i])[1]}`);
      if (stating.length === 1) {
        const [i] = stating;
        accepted.add(i);
        const value = STATED[setting].exec(lines[i])[1];
        if (value !== settings[setting]) problems.set(i + 1, `line ${i + 1} states the default ${setting} ${value}, not ${settings[setting]}`);
      }
    }
    lines.forEach((line, i) => {
      if (accepted.has(i) || problems.has(i + 1)) return;
      if (NAMES_A_DEFAULT.test(line) || (DEFAULT_WORD.test(line) && GEMINI_ID.test(line))) {
        problems.set(i + 1, `line ${i + 1} states another default, ${statedValue(line) ?? 'with no value'}: ${excerpt(line, 160)}`);
      }
    });
    if (problems.size > 0) {
      throw new Error(`${DEFAULTS_DOC} does not document exactly model ${settings.model} and effort ${settings.effort} as its defaults:\n       ${[...problems.values()].join('\n       ')}`);
    }
  }

  async confirmEngineAskedFor(job, settings) {
    const engine = this.#oneEngine(job);
    const models = optionValues(engine.argv, 'model');
    const efforts = optionValues(engine.argv, 'effort');
    const exact = models.length === 1 && models[0] === settings.model && efforts.length === 1 && efforts[0] === settings.effort;
    if (!exact) throw new Error(`Antigravity was asked for model ${shown(models)} and effort ${shown(efforts)}, not model ${settings.model} and effort ${settings.effort}`);
  }

  async confirmResultCarriesSettings(job, settings) {
    const report = await this.#reading(job, 'result');
    const carried = { model: report?.settings?.model, effort: report?.settings?.effort };
    if (carried.model !== settings.model || carried.effort !== settings.effort) {
      throw new Error(`job ${job.id}'s result carries model ${carried.model ?? 'none'} and effort ${carried.effort ?? 'none'}, not model ${settings.model} and effort ${settings.effort}`);
    }
  }

  async confirmEngineAskedToContinue(job, earlier) {
    const engine = this.#oneEngine(job);
    const theirs = reportedConversation(this.#oneEngine(earlier));
    if (!theirs) throw new Error(`the earlier job ${earlier.id}'s engine reported no conversation on its own event stream`);
    const asked = optionValues(engine.argv, 'conversation');
    if (asked.length !== 1 || asked[0] !== theirs) throw new Error(`Antigravity was asked to continue the conversation ${shown(asked)}, not the earlier job's conversation ${theirs}`);
  }

  #observedBefore(engine, conversationId) {
    if (engine.conversationBefore?.id === conversationId) return engine.conversationBefore.steps;
    return engine.storeBefore?.includes(`${conversationId}.db`) ? null : 0;
  }

  async confirmSucceededAndVerified(job) {
    const status = await this.#readTerminal(job, 'status');
    const report = await this.#readTerminal(job, 'result');
    const engine = this.#oneEngine(job);
    const problems = [];
    if (status.state !== 'succeeded') problems.push(`its status reads ${status.state}${status.reason ? ` because ${status.reason.code} ("${excerpt(status.reason.message, 300)}")` : ''}, not succeeded`);
    const proof = report.proof ?? {};
    if (proof.verification !== 'verified') problems.push(`its record reads ${canonical(report.proof)}, not verified`);
    const prompt = optionValue(engine.argv, 'print') ?? '';
    if (!prompt.includes(job.id)) problems.push(`the prompt Antigravity received does not carry the job's marker: ${excerpt(prompt, 200)}`);
    const id = report.conversation?.id;
    if (!id) problems.push('its result names no conversation');
    else {
      const expectedFile = join(conversationStore(job.env.HOME), `${id}.db`);
      if (!report.conversation.file || resolve(report.conversation.file) !== resolve(expectedFile)) problems.push(`it names the conversation file ${report.conversation.file}, not ${expectedFile}`);
      if (engine.storeBefore?.includes(`${id}.db`)) problems.push(`its conversation ${id} existed before the run`);
      if (proof.stepsBefore !== 0) problems.push(`it reports ${proof.stepsBefore} steps before its turn in a new conversation, not 0`);
      if (!existsSync(expectedFile)) problems.push(`the conversation file ${expectedFile} does not exist`);
      else {
        const steps = readSteps(expectedFile);
        const step = steps.find((candidate) => candidate.idx === proof.markedStepIdx);
        if (!step) problems.push(`its proof names step ${proof.markedStepIdx}, which the conversation file does not hold`);
        else if (step.step_type !== USER_INPUT_STEP) problems.push(`step ${step.idx} its proof names is of type ${step.step_type}, not a user-input step`);
        else if (!Buffer.from(step.step_payload ?? []).includes(job.id)) problems.push(`step ${step.idx} its proof names does not carry the job's id`);
        const before = this.#observedBefore(engine, id);
        if (proof.stepsBefore !== before) problems.push(`it reports ${proof.stepsBefore} steps before its turn, but the conversation held ${before ?? 'an unobserved number of'}`);
        if (proof.stepsAfter !== steps.length) problems.push(`it reports ${proof.stepsAfter} steps after its turn, but the conversation holds ${steps.length}`);
      }
    }
    if (problems.length > 0) throw new Error(`job ${job.id} is not succeeded and verified by the turn it ran in a new conversation:\n       ${problems.join('\n       ')}`);
  }

  async confirmModelConfirmedAs(job, model) {
    const report = await this.#readTerminal(job, 'result');
    const engine = this.#oneEngine(job);
    const ran = report.engine?.model ?? null;
    const confirmation = report.engine?.modelConfirmation ?? null;
    const init = engine.events?.find((event) => event.event === 'init')?.init?.model ?? null;
    if (ran !== model || confirmation !== 'confirmed' || init !== model) {
      throw new Error(`job ${job.id}'s result names the engine model ${ran ?? 'none'} marked ${confirmation ?? 'nothing'}, and the engine's own init event reported ${init ?? 'no model'}; expected ${model} confirmed by the engine`);
    }
  }

  async confirmEffortUnconfirmedAs(job, effort) {
    const report = await this.#readTerminal(job, 'result');
    const requested = report.settings?.effort ?? null;
    const confirmation = report.engine?.effortConfirmation ?? null;
    if (requested !== effort || confirmation !== 'unconfirmed') {
      throw new Error(`job ${job.id}'s result reads effort ${requested ?? 'none'} marked ${confirmation ?? 'nothing'}, not ${effort} unconfirmed by the engine`);
    }
  }

  async confirmFindingsSatisfySchema(job) {
    const report = await this.#readTerminal(job, 'result');
    const path = join(this.#repoRoot, FINDINGS_SCHEMA);
    if (!existsSync(path)) throw new Error(`the plugin ships no findings schema: ${FINDINGS_SCHEMA} does not exist`);
    const errors = validate(JSON.parse(readFileSync(path, 'utf8')), report.findings);
    if (errors.length > 0) throw new Error(`job ${job.id}'s findings break the shipped schema:\n       ${errors.join('\n       ')}`);
  }

  async confirmProjectUnchanged(project) {
    if (!project.before) throw new InstrumentError('the scenario checks the project before delegating anything in it');
    const now = this.#tree(project);
    if (now.status !== project.before.status) throw new Error(`the project's git status changed:\n${excerpt(project.before.status)}\n       became\n${excerpt(now.status)}`);
    if (canonical(now.files) !== canonical(project.before.files)) {
      const added = now.files.filter((line) => !project.before.files.includes(line));
      const removed = project.before.files.filter((line) => !now.files.includes(line));
      throw new Error(`the project's files changed: now ${added.join(', ') || 'nothing new'}; no longer ${removed.join(', ') || 'nothing'}`);
    }
  }

  craft({ id, engine = null, result = null, status = null }) {
    return { id, crafted: { engine, result, status } };
  }

  useReadme(text) {
    this.#readme = text;
  }

  async close() {
    if (!this.#work) return;
    const pids = readEngineRecords(this.#observations).flatMap((engine) => [engine.pid, engine.realPid]).filter(Boolean);
    const deadline = Date.now() + 3000;
    while (pids.some(alive) && Date.now() < deadline) await sleep(POLL_MS);
    for (const pid of pids.filter(alive)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
    rmSync(this.#work, { recursive: true, force: true });
    this.#work = null;
  }
}

export async function createDefaultSettingsDriver({ repoRoot }) {
  return new FR005DefaultSettingsDriver(repoRoot);
}
