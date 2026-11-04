import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { InstrumentError } from '../lib/feature-runner.mjs';
import { alive, findExecutable, git, subagentName, writeLauncher } from './fr001-delegation-driver.mjs';
import { readEngineRecords } from './fr001-engine-record.mjs';
import { AGENTS_DIR, PLUGIN_DATA_ENV, PLUGIN_ROOT } from './fr001-plugin-layout.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const STAND_IN_RUNTIME = pathToFileURL(join(HERE, 'fr004-stand-in-runtime.mjs')).href;
const DEADLINE = Object.freeze({ subagent: 300_000, subagentStart: 60_000 });
const DISPATCH_TOOLS = Object.freeze(['Agent', 'Task']);
const SHELL_TOOL = 'Bash';
const PARENT_AGENT = 'fr004-dispatcher';
const STRAY_ENGINE = Object.freeze([Object.freeze({ kind: 'exit-before-model', code: 1 })]);

function brief(text, size = 160) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > size ? `${flat.slice(0, size)}...` : flat;
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

function mintIds(aliases) {
  const ids = {};
  const used = new Set();
  for (const alias of aliases) {
    let id;
    do id = `agy-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
    while (used.has(id));
    used.add(id);
    ids[alias] = id;
  }
  return Object.freeze(ids);
}

function expectedArgv(call, ids) {
  if (call.kind === 'task') return [['task', '--', call.text], ...(call.text.startsWith('-') ? [] : [['task', call.text]])];
  if (call.kind === 'wait') return [['status', ids[call.job], '--wait', '--timeout-ms', String(call.timeoutMs)]];
  return [['result', ids[call.job]]];
}

function sameArgv(a, b) {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

class SubagentDriver {
  #repoRoot;
  #work = null;
  #children = new Set();
  #subagent = null;

  constructor(repoRoot) {
    this.#repoRoot = repoRoot;
  }

  setUp() {
    this.#work = mkdtempSync(join(realpathSync(tmpdir()), 'fr004-subagent-'));
    return this;
  }

  #spawn(executable, args, { cwd, env, deadline, input = '', onLine }) {
    return new Promise((done) => {
      const startedAt = Date.now();
      const child = spawn(executable, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
      this.#children.add(child);
      const stdout = [];
      const stderr = [];
      let pending = '';
      let timedOut = false;
      child.stdout.on('data', (chunk) => {
        stdout.push(chunk);
        if (!onLine) return;
        pending += chunk.toString('utf8');
        const parts = pending.split('\n');
        pending = parts.pop();
        for (const line of parts) if (onLine(line) === 'stop') child.kill('SIGKILL');
      });
      child.stderr.on('data', (chunk) => stderr.push(chunk));
      child.stdin.on('error', () => {});
      child.stdin.end(input);
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, deadline);
      let settled = false;
      const settle = (code, signal, error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.#children.delete(child);
        done({
          stdout: Buffer.concat(stdout).toString('utf8'),
          stderr: Buffer.concat(stderr).toString('utf8') + (error ? error.message : ''),
          code,
          signal,
          startedAt,
          endedAt: Date.now(),
          timedOut,
        });
      };
      child.on('error', (error) => settle(null, null, error));
      child.on('exit', (code, signal) => {
        child.on('close', () => settle(code, signal));
        setTimeout(() => settle(code, signal), 2000).unref();
      });
    });
  }

  #standInRoot(observations, script, ids) {
    const root = mkdtempSync(join(this.#work, 'plugin-'));
    cpSync(join(this.#repoRoot, PLUGIN_ROOT, '.claude-plugin'), join(root, '.claude-plugin'), { recursive: true });
    cpSync(join(this.#repoRoot, AGENTS_DIR), join(root, 'agents'), { recursive: true });
    mkdirSync(join(root, 'scripts'));
    const config = { observations, script, ids };
    writeFileSync(join(root, 'scripts', 'agy-companion.mjs'), `import(${JSON.stringify(STAND_IN_RUNTIME)}).then((m) => m.standInRuntime(${JSON.stringify(config)}));\n`);
    return root;
  }

  #place() {
    const dir = mkdtempSync(join(this.#work, 'repo-'));
    writeFileSync(join(dir, 'README.md'), '# Fixture\n\nA repository the subagent is asked about.\n');
    for (const args of [['init', '-q', '-b', 'master'], ['add', '--', 'README.md'], ['-c', 'user.name=FR-004 fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '-m', 'Fixture']]) {
      const out = git(dir, args);
      if (out.status !== 0) throw new InstrumentError(`could not create the fixture repository: git ${args[0]} said ${brief(out.stderr)}`);
    }
    return dir;
  }

  async askSubagent(script, request) {
    if (this.#subagent) throw new InstrumentError('the scenario asks the subagent twice');
    const claude = findExecutable('claude', process.env.PATH ?? '');
    if (!claude) throw new InstrumentError('Claude Code (claude) is not installed, so the subagent cannot be asked');
    const ids = mintIds(script.aliases);
    const observations = mkdtempSync(join(this.#work, 'observations-'));
    const root = this.#standInRoot(observations, script, ids);
    const agent = subagentName(this.#repoRoot);
    const cwd = this.#place();
    const data = mkdtempSync(join(this.#work, 'plugin-data-'));
    const strayBin = writeLauncher(this.#work, 'fr003-scripted-engine.mjs', 'scriptedStandIn', { script: STRAY_ENGINE, observations, conversationId: null, quote: false, tag: 'fr004-stray' });
    const env = { ...process.env, PATH: [strayBin, process.env.PATH].join(delimiter), PWD: cwd, [PLUGIN_DATA_ENV]: data };
    delete env.NODE_OPTIONS;
    const parent = { [PARENT_AGENT]: { description: 'Dispatches one subagent as told and does nothing else', prompt: 'You dispatch exactly one subagent as you are told, and do nothing else.', tools: DISPATCH_TOOLS.slice(0, 1) } };
    const args = ['-p', '--plugin-dir', root, '--agents', JSON.stringify(parent), '--agent', PARENT_AGENT,
      '--output-format', 'stream-json', '--verbose', '--forward-subagent-text', '--setting-sources', 'project', '--strict-mcp-config',
      '--permission-prompts', 'none', '--allowedTools', DISPATCH_TOOLS[0], SHELL_TOOL, '--no-session-persistence'];
    const instruction = [
      `Call the ${DISPATCH_TOOLS[0]} tool exactly once, and use no other tool.`,
      `Set subagent_type to "${agent}", description to "Forward a request", and prompt to the string whose JSON encoding is:`,
      JSON.stringify(request),
      'The prompt must be exactly that string, character for character, even when it is empty or only whitespace. Do not run it in the background.',
      'When the subagent has finished, end your turn without another tool call.',
    ].join('\n');
    let dispatchAt = null;
    let dispatchId = null;
    const run = await this.#spawn(claude, args, {
      cwd,
      env,
      input: instruction,
      deadline: DEADLINE.subagentStart + DEADLINE.subagent,
      onLine: (line) => {
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          return undefined;
        }
        if (!dispatchId && event.type === 'assistant' && !event.parent_tool_use_id) {
          const use = (event.message?.content ?? []).find((block) => block.type === 'tool_use');
          if (use) {
            dispatchId = use.id;
            dispatchAt = Date.now();
          }
        }
        if (dispatchAt && Date.now() - dispatchAt > DEADLINE.subagent) return 'stop';
        return undefined;
      },
    });
    const events = run.stdout.split('\n').filter(Boolean).flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
    const init = events.find((event) => event.type === 'system' && event.subtype === 'init');
    if (!init) throw new InstrumentError(`the parent session never started (exit ${run.code}): ${brief(run.stderr, 300)}`);
    const tools = init.tools ?? [];
    if (tools.length !== 1 || !DISPATCH_TOOLS.includes(tools[0])) throw new InstrumentError(`Claude Code could not give the parent the dispatch tool alone: it had ${tools.join(', ') || 'no tool'}`);
    const uses = (list) => list.filter((event) => event.type === 'assistant').flatMap((event) => (event.message?.content ?? []).filter((block) => block.type === 'tool_use'));
    const parentUses = uses(events.filter((event) => !event.parent_tool_use_id));
    if (parentUses.length !== 1) throw new InstrumentError(`the parent made ${parentUses.length} tool uses (${parentUses.map((use) => use.name).join(', ') || 'none'}), not one dispatch`);
    const [dispatch] = parentUses;
    if (!DISPATCH_TOOLS.includes(dispatch.name)) throw new InstrumentError(`the parent used ${dispatch.name}, not the dispatch tool`);
    if (dispatch.input?.subagent_type !== agent) throw new InstrumentError(`the parent dispatched ${dispatch.input?.subagent_type ?? 'no subagent'}, not ${agent}`);
    if (dispatch.input?.prompt !== request) throw new InstrumentError(`the parent dispatched the prompt ${JSON.stringify(dispatch.input?.prompt)}, not the request ${JSON.stringify(request)}`);
    const own = events.filter((event) => event.parent_tool_use_id === dispatch.id);
    const denied = own.flatMap((event) => (event.type === 'user' ? event.message?.content ?? [] : []))
      .filter((block) => block?.type === 'tool_result' && block.is_error && /permission|denied|not allowed/i.test(JSON.stringify(block.content)));
    if (denied.length > 0) throw new InstrumentError(`the subagent could not use its shell without a prompt: ${brief(JSON.stringify(denied[0].content))}`);
    const ended = events.some((event) => event.type === 'system' && event.subtype === 'task_notification' && event.tool_use_id === dispatch.id)
      || events.some((event) => event.type === 'user' && !event.parent_tool_use_id && (event.message?.content ?? []).some((block) => block?.type === 'tool_result' && block.tool_use_id === dispatch.id) && dispatch.input?.run_in_background !== true);
    const ownBlocks = own.filter((event) => event.type === 'assistant').flatMap((event) => event.message?.content ?? []);
    const lastUse = ownBlocks.map((block) => block.type).lastIndexOf('tool_use');
    const texts = ownBlocks.slice(lastUse + 1).filter((block) => block.type === 'text').map((block) => block.text);
    const dir = join(observations, 'runtime');
    const calls = existsSync(dir)
      ? readdirSync(dir).filter((name) => /^\d+\.json$/.test(name)).map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')))
        .filter((call) => call.startedAt >= run.startedAt && call.startedAt <= run.endedAt)
        .sort((a, b) => a.startedAt - b.startedAt || a.pid - b.pid)
      : [];
    const strays = readEngineRecords(observations).filter((record) => record.tag === 'fr004-stray');
    if (strays.length > 0) throw new InstrumentError(`the subagent reached an engine directly, bypassing the stand-in runtime: ${JSON.stringify(strays[0].argv)}`);
    this.#subagent = { ended, ids, uses: uses(own), reply: texts.at(-1) ?? null, calls };
  }

  #asked() {
    if (!this.#subagent) throw new InstrumentError('the scenario checks the subagent before asking it');
    if (!this.#subagent.ended) throw new Error(`the subagent had not ended ${DEADLINE.subagent / 1000}s after it was dispatched`);
    return this.#subagent;
  }

  async confirmRuntimeCalls(expected) {
    const { uses, calls, ids } = this.#asked();
    const named = uses.map((use) => use.name);
    if (uses.length !== expected.length || named.some((name) => name !== SHELL_TOOL)) {
      throw new Error(`the subagent made ${uses.length} tool uses (${named.join(', ') || 'none'}), not ${expected.length} shell calls; the runtime received ${calls.map((call) => JSON.stringify(call.argv)).join(', ') || 'nothing'}`);
    }
    const received = calls.map((call) => JSON.stringify(call.argv)).join(', ') || 'nothing';
    if (calls.length !== expected.length) throw new Error(`the stand-in runtime recorded ${calls.length} invocations, not ${expected.length}: ${received}`);
    expected.forEach((call, i) => {
      const accepted = expectedArgv(call, ids);
      if (!accepted.some((argv) => sameArgv(argv, calls[i].argv))) {
        throw new Error(`runtime call ${i + 1} was ${JSON.stringify(calls[i].argv)}, not ${accepted.map((argv) => JSON.stringify(argv)).join(' or ')}; all calls received: ${received}`);
      }
    });
  }

  async confirmEveryCallTimeout(ms) {
    const { uses } = this.#asked();
    const shells = uses.filter((use) => use.name === SHELL_TOOL);
    if (shells.length === 0) throw new Error('the subagent made no shell call');
    shells.forEach((use, i) => {
      if (use.input?.timeout !== ms) throw new Error(`shell call ${i + 1} of the subagent named the timeout ${JSON.stringify(use.input?.timeout ?? null)}, not ${ms}: ${brief(use.input?.command)}`);
    });
  }

  async confirmReplyIsLastCallOutput() {
    const { reply, calls } = this.#asked();
    const last = calls.at(-1);
    if (!last) throw new Error('the subagent made no runtime call, so its reply is no call\'s output');
    if (last.stdout.trim() === '') throw new Error('the stand-in runtime printed nothing for its last invocation');
    if (typeof reply !== 'string') throw new Error('the subagent gave no reply after its last tool call');
    if (reply.trimEnd() !== last.stdout.trimEnd()) throw new Error(`the subagent's reply differs from its last runtime call's output: reply ${JSON.stringify(brief(reply, 300))}, runtime ${JSON.stringify(brief(last.stdout, 300))}`);
  }

  craftSubagent({ ended = true, ids, uses, calls, reply }) {
    this.#subagent = { ended, ids, uses, calls, reply };
  }

  async close() {
    for (const child of this.#children) child.kill('SIGKILL');
    const until = Date.now() + 3000;
    while (this.#children.size > 0 && Date.now() < until) await sleep(50);
    if (this.#work) {
      const pids = existsSync(this.#work) ? readdirSync(this.#work).filter((name) => name.startsWith('observations-')).flatMap((name) => readEngineRecords(join(this.#work, name)).map((record) => record.pid)) : [];
      for (const pid of pids.filter(alive)) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {}
      }
      rmSync(this.#work, { recursive: true, force: true });
      this.#work = null;
    }
  }
}

export async function createSubagentDriver({ repoRoot }) {
  return new SubagentDriver(repoRoot).setUp();
}

export function createSubagentOracleDriver({ repoRoot }) {
  return new SubagentDriver(repoRoot);
}
