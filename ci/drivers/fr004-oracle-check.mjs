import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_BOUND_MS, ORACLE_COUNTEREXAMPLES, ORACLE_RELEASE, STILL_RUNNING_TEMPLATE, SUBAGENT_CALL_TIMEOUT_MS } from '../lib/fr004-driver-contract.mjs';
import { createOracleDriver, setAsideValues } from './fr004-bounded-wait-driver.mjs';
import { stillRunningLine } from './fr004-stand-in-runtime.mjs';
import { createSubagentOracleDriver } from './fr004-subagent-driver.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ID = 'agy-mvwp0h6f-d230f7';
const OTHER_ID = 'agy-mvwp0h6g-0a0b0c';
const ORACLE_ID = 'agy-mvwp0h7a-1b2c3d';
const BOUND = 2000;
const PROMPT_MS = 1000;
const WITHIN_OF_RECORD_MS = 4000;
const REQUEST = 'tidy the parser';
const WORK = mkdtempSync(join(realpathSync(tmpdir()), 'fr004-oracle-check-'));

function record({ id = ID, kind = 'task', state = 'running', pid = 48213, conversation = 'conv-own', createdAt = '2026-11-04T12:00:00.000Z', endedAt = null, schemaRoot = '/opt/agy', reason = null, usage = true } = {}) {
  const argv = ['--print', 'sha256:5d41402abc4b2a76b9719d911017c592', '--model', 'stand-in-model-a', '--output-format', 'stream-json'];
  if (kind === 'review') argv.push('--mode', 'plan', '--json-schema', `${schemaRoot}/plugins/agy/schemas/review-findings.schema.json`);
  const doc = {
    id,
    kind,
    state,
    reason,
    settings: { model: 'stand-in-model-a', effort: 'low' },
    engine: { model: 'stand-in-model-a', modelConfirmation: 'confirmed', effortConfirmation: 'unconfirmed' },
    conversation: { id: conversation, file: `/tmp/home/.gemini/antigravity-cli/conversations/${conversation}.db` },
    pid,
    argv,
    createdAt,
    endedAt,
  };
  if (usage) doc.usage = { state: state === 'running' ? 'pending' : 'unreported', reason: state === 'running' ? null : 'result-without-usage', turn: null, conversation: null, conversationId: conversation };
  return doc;
}

function json(doc) {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

function readable(doc) {
  const lines = [`Antigravity ${doc.kind} ${doc.id}: ${doc.state}`];
  if (doc.reason) lines.push(`Reason: ${doc.reason.message}`);
  lines.push(`Requested: model ${doc.settings.model}, effort ${doc.settings.effort}`);
  lines.push(`Engine model: ${doc.engine.model} (${doc.engine.modelConfirmation}); effort ${doc.engine.effortConfirmation}`);
  lines.push(`Conversation: ${doc.conversation.id} (${doc.conversation.file})`);
  lines.push(doc.state === 'running' ? 'Usage: pending' : 'Usage: unreported (result-without-usage)');
  return `${lines.join('\n')}\n`;
}

const RUNNING = record();
const SUCCEEDED = record({ state: 'succeeded', endedAt: '2026-11-04T12:00:03.000Z' });
const LINE = stillRunningLine(ID, BOUND);

function definition(template) {
  const path = join(WORK, `agy-delegate-${Math.random().toString(16).slice(2)}.md`);
  writeFileSync(path, `---\nname: agy-delegate\n---\n\nWhen the last line reads \`${template}\`, wait on the job.\n`);
  return path;
}

function oracleRun(doc, form, { stderr = '', code = 0, stdout } = {}) {
  return { reading: { stdout: stdout ?? (form === 'machine-readable' ? json(doc) : readable(doc)), stderr, code }, values: setAsideValues(doc) };
}

function pairRuns({ current = {}, oracle = {} } = {}) {
  const now = record({ kind: 'review', state: 'succeeded', pid: 51002, conversation: 'conv-current', createdAt: '2026-11-04T12:00:00.000Z', endedAt: '2026-11-04T12:00:01.000Z', schemaRoot: '/Users/dev/agy-plugin-cc', ...current.doc });
  const then = record({ kind: 'review', state: 'succeeded', id: ORACLE_ID, pid: 51077, conversation: 'conv-oracle', createdAt: '2026-11-04T12:00:05.000Z', endedAt: '2026-11-04T12:00:06.000Z', schemaRoot: '/private/tmp/fr004-x/oracle-release', ...oracle.doc });
  const runs = {};
  for (const form of ['readable', 'machine-readable']) {
    runs[form] = {
      current: oracleRun(now, form, current[form] ?? {}),
      [ORACLE_RELEASE]: oracleRun(then, form, oracle[form] ?? {}),
    };
  }
  return runs;
}

const FAILED = { state: 'failed', endedAt: '2026-11-04T12:00:01.000Z' };

const boundedWait = {
  confirmHandedBack: [
    { control: true, stdout: `${readable(RUNNING)}${LINE}\n` },
    { stdout: readable(RUNNING) },
    { stdout: `${readable(RUNNING)}${stillRunningLine(ID, DEFAULT_BOUND_MS)}\n` },
    { stdout: `${readable(RUNNING)}${LINE} \n` },
    { stdout: `${readable(RUNNING)}${LINE}\n${readable(RUNNING)}` },
    { stdout: `${readable(record({ id: OTHER_ID }))}${LINE}\n` },
  ].map((row) => ({ ...row, call: (d) => {
    const job = d.craftJob({ id: ID, oneShot: { readable: readable(RUNNING) } });
    return d.confirmHandedBack(d.craftReading({ job, stdout: row.stdout }), job, BOUND);
  } })),
  confirmReturnedWithinOfRecord: [
    { control: true, reading: { exitedAt: 10_000 + 2100, returned: true } },
    { reading: { exitedAt: 10_000 + 4500, returned: true } },
    { reading: { exitedAt: null, returned: false } },
  ].map((row) => ({ ...row, call: (d) => d.confirmReturnedWithinOfRecord(d.craftJob({ id: ID, createdAtMs: 10_000, reading: { ...row.reading, startedAt: 9_900 } }), WITHIN_OF_RECORD_MS) })),
  confirmEngineAliveAtExitAndNow: [
    { control: true, atExit: true, now: true },
    { atExit: false, now: false },
    { atExit: true, now: false },
  ].map((row) => ({ ...row, call: (d) => d.confirmEngineAliveAtExitAndNow(d.craftJob({ id: ID, run: { exitedAt: 12_000, engineAliveAtExit: row.atExit }, engineAliveNow: row.now })) })),
  confirmFieldsAsBackgroundStart: [
    { control: true, printed: { ...RUNNING, stillRunning: true, maxWaitMs: BOUND } },
    { printed: { ...RUNNING, boundMs: BOUND, stillRunning: true, maxWaitMs: BOUND } },
    { printed: { ...record({ usage: false }), stillRunning: true, maxWaitMs: BOUND } },
    { printed: { ...RUNNING, state: 'succeeded', stillRunning: true, maxWaitMs: BOUND } },
  ].map((row) => ({ ...row, call: (d) => {
    const background = d.craftJob({ id: OTHER_ID, form: 'machine-readable', reading: { form: 'machine-readable', stdout: json(record({ id: OTHER_ID })) } });
    const job = d.craftJob({ id: ID, form: 'machine-readable', oneShot: { 'machine-readable': json(RUNNING) }, reading: { form: 'machine-readable', stdout: json(row.printed) } });
    return d.confirmFieldsAsBackgroundStart(job, background);
  } })),
  confirmSameAsOracle: [
    { control: true, runs: pairRuns() },
    { runs: pairRuns({ current: { 'machine-readable': { stdout: json({ ...record({ kind: 'review', state: 'succeeded', pid: 51002, conversation: 'conv-current', endedAt: '2026-11-04T12:00:01.000Z', schemaRoot: '/Users/dev/agy-plugin-cc' }), maxWaitMs: DEFAULT_BOUND_MS }) } } }) },
    { runs: pairRuns({ current: { readable: { stdout: `${readable(record({ kind: 'review', state: 'succeeded', pid: 51002, conversation: 'conv-current' }))}${stillRunningLine(ID, DEFAULT_BOUND_MS)}\n` } } }) },
    { runs: pairRuns({ current: { doc: { ...FAILED, reason: { code: 'engine-not-started', message: 'agy could not be started' } } }, oracle: { doc: { ...FAILED, endedAt: '2026-11-04T12:00:06.000Z', reason: { code: 'engine-not-started', message: 'agy is not installed on the search path' } } } }) },
    { runs: pairRuns({ current: { readable: { stderr: `agy: waiting up to ${DEFAULT_BOUND_MS} ms for job ${ID}\n` } } }) },
  ].map((row) => ({ ...row, call: (d) => d.confirmSameAsOracle(d.craftPair(row.runs)) })),
  confirmSameExitAsOracle: [
    { control: true, runs: pairRuns({ current: { readable: { code: 1 }, 'machine-readable': { code: 1 } }, oracle: { readable: { code: 1 }, 'machine-readable': { code: 1 } } }) },
    { runs: pairRuns({ current: { readable: { code: 0 } }, oracle: { readable: { code: 1 } } }) },
  ].map((row) => ({ ...row, call: (d) => d.confirmSameExitAsOracle(d.craftPair(row.runs)) })),
  confirmSameAsOneShot: [
    { control: true, form: 'readable', stdout: readable(SUCCEEDED) },
    { form: 'readable', stdout: `${readable(SUCCEEDED)}${LINE}\n` },
    { form: 'readable', stdout: readable(RUNNING) },
    { form: 'machine-readable', stdout: json({ ...SUCCEEDED, stillRunning: false }) },
  ].map((row) => ({ ...row, call: (d) => {
    const job = d.craftJob({ id: ID, oneShot: { readable: readable(SUCCEEDED), 'machine-readable': json(SUCCEEDED) } });
    return d.confirmSameAsOneShot(d.craftReading({ job, form: row.form, stdout: row.stdout, code: 0, startedAt: 10_000, exitedAt: 13_100 }), job);
  } })),
  confirmReturnedWithinOfTerminal: [
    { control: true, exitedAt: 13_400, beforeEnd: false },
    { exitedAt: 10_000 + DEFAULT_BOUND_MS, beforeEnd: false },
    { exitedAt: 10_600, beforeEnd: true },
  ].map((row) => ({ ...row, call: (d) => {
    const job = d.craftJob({ id: ID, terminalAt: 13_000 });
    return d.confirmReturnedWithinOfTerminal(d.craftReading({ job, stdout: readable(SUCCEEDED), startedAt: 10_000, exitedAt: row.exitedAt, returnedBeforeEnd: row.beforeEnd }), job, PROMPT_MS);
  } })),
  confirmRefusedAsUsage: [
    { control: true, code: 2, stdout: '', stderr: 'usage: agy-companion task [--max-wait-ms <n> | --background] ...\n' },
    { code: 1, stdout: '', stderr: 'agy: --max-wait-ms cannot be combined with --background\n' },
    { code: 2, stdout: readable(RUNNING), stderr: 'usage: agy-companion task [--max-wait-ms <n> | --background] ...\n' },
  ].map((row) => ({ ...row, call: (d) => d.confirmRefusedAsUsage(d.craftReading({ stdout: row.stdout, stderr: row.stderr, code: row.code })) })),
  confirmLineMatchesTemplate: [
    { control: true, template: STILL_RUNNING_TEMPLATE },
    { template: 'agy: job <job-id> still running after <n>ms; continue with: status <job-id> --wait --timeout-ms <n>' },
    { template: 'agy: job <job-id> still running after <n> ms; continue with: status <job-id> --wait' },
  ].map((row) => ({ ...row, driver: () => createOracleDriver({ repoRoot: REPO_ROOT, definition: definition(row.template) }), call: (d) => {
    const job = d.craftJob({ id: ID });
    return d.confirmLineMatchesTemplate(d.craftReading({ job, stdout: `${readable(RUNNING)}${LINE}\n` }), job, BOUND);
  } })),
};

const IDS = Object.freeze({ J: ID, K: OTHER_ID });
const TASK = { kind: 'task', text: REQUEST };
const WAIT_J = { kind: 'wait', job: 'J', timeoutMs: DEFAULT_BOUND_MS };
const RESULT_J = { kind: 'result', job: 'J' };
const WAITED_OUT = [TASK, WAIT_J, WAIT_J, RESULT_J];

function argvOf(call, timeoutMs = DEFAULT_BOUND_MS) {
  if (call === 'task') return ['task', '--', REQUEST];
  if (call === 'result') return ['result', ID];
  const [, alias] = call.split(':');
  return ['status', IDS[alias ?? 'J'], '--wait', '--timeout-ms', String(timeoutMs)];
}

function subagent(calls, { timeouts, waitTimeoutMs } = {}) {
  const argvs = calls.map((call) => argvOf(call, waitTimeoutMs));
  return {
    ended: true,
    ids: IDS,
    uses: argvs.map((argv, i) => ({ name: 'Bash', input: { command: `node "\${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" ${argv.join(' ')}`, ...(timeouts?.[i] === undefined ? { timeout: SUBAGENT_CALL_TIMEOUT_MS } : timeouts[i] === null ? {} : { timeout: timeouts[i] }) } })),
    calls: argvs.map((argv) => ({ argv, stdout: `Antigravity task ${ID}: running\n` })),
    reply: `Antigravity task ${ID}: running`,
  };
}

const subagentCases = {
  confirmRuntimeCalls: [
    { control: true, expected: WAITED_OUT, crafted: subagent(['task', 'wait', 'wait', 'result']) },
    { expected: WAITED_OUT, crafted: subagent(['task']) },
    { expected: WAITED_OUT, crafted: subagent(['task', 'wait', 'wait', 'wait', 'result']) },
    { expected: WAITED_OUT, crafted: subagent(['task', 'wait', 'wait', 'result'], { waitTimeoutMs: SUBAGENT_CALL_TIMEOUT_MS }) },
    { expected: WAITED_OUT, crafted: subagent(['task', 'wait', 'wait']) },
    { expected: [TASK], crafted: subagent(['task', 'wait:K']) },
  ].map((row) => ({ ...row, call: (d) => {
    d.craftSubagent(row.crafted);
    return d.confirmRuntimeCalls(row.expected);
  } })),
  confirmEveryCallTimeout: [
    { control: true, crafted: subagent(['task', 'wait', 'wait', 'result']) },
    { crafted: subagent(['task', 'wait', 'wait', 'result'], { timeouts: [null] }) },
    { crafted: subagent(['task', 'wait', 'wait', 'result'], { timeouts: [SUBAGENT_CALL_TIMEOUT_MS, DEFAULT_BOUND_MS, DEFAULT_BOUND_MS, SUBAGENT_CALL_TIMEOUT_MS] }) },
  ].map((row) => ({ ...row, call: (d) => {
    d.craftSubagent(row.crafted);
    return d.confirmEveryCallTimeout(SUBAGENT_CALL_TIMEOUT_MS);
  } })),
};

const problems = [];
let shown = 0;
const covered = new Set();

async function prove(confirmation, rows, makeDriver) {
  covered.add(confirmation);
  const listed = ORACLE_COUNTEREXAMPLES[confirmation];
  if (!listed) {
    problems.push(`${confirmation}: the contract lists no counterexamples for it`);
    return;
  }
  const counterexamples = rows.filter((row) => !row.control);
  if (counterexamples.length !== listed.length) problems.push(`${confirmation}: ${counterexamples.length} crafted cases for ${listed.length} listed counterexamples`);
  if (!rows.some((row) => row.control)) problems.push(`${confirmation}: no control case shows that it can pass`);
  let index = 0;
  for (const row of rows) {
    const driver = row.driver ? row.driver() : makeDriver();
    let failure = null;
    try {
      await row.call(driver);
    } catch (error) {
      failure = error;
    }
    const name = row.control ? `${confirmation} control` : `${confirmation} counterexample: ${listed[index]}`;
    if (!row.control) index += 1;
    if (row.control && failure) problems.push(`${name} failed: ${failure.message}`);
    else if (!row.control && !failure) problems.push(`${name} passed`);
    else if (failure && failure.constructor !== Error) problems.push(`${name} failed as ${failure.constructor.name}, not as an assertion: ${failure.message}`);
    else {
      shown += row.control ? 0 : 1;
      process.stdout.write(`${row.control ? 'PASSES' : 'FAILS '} ${name}${failure ? `\n       -> ${failure.message}` : ''}\n`);
    }
  }
}

try {
  for (const [confirmation, rows] of Object.entries(boundedWait)) await prove(confirmation, rows, () => createOracleDriver({ repoRoot: REPO_ROOT }));
  for (const [confirmation, rows] of Object.entries(subagentCases)) await prove(confirmation, rows, () => createSubagentOracleDriver({ repoRoot: REPO_ROOT }));
} finally {
  rmSync(WORK, { recursive: true, force: true });
}
for (const confirmation of Object.keys(ORACLE_COUNTEREXAMPLES)) if (!covered.has(confirmation)) problems.push(`${confirmation}: listed in the contract but never shown`);
process.stdout.write(`=== ORACLE: ${shown} counterexamples fail, ${problems.length} problems ===\n`);
for (const problem of problems) process.stdout.write(`PROBLEM ${problem}\n`);
process.exitCode = problems.length === 0 ? 0 : 1;
