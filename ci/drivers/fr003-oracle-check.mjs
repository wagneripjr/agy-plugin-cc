import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ORACLE_COUNTEREXAMPLES } from '../lib/fr003-driver-contract.mjs';
import { createOracleDriver } from './fr003-usage-driver.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ID = 'agy-mvwp0h6f-d230f7';
const OTHER_ID = 'agy-mvwp0h6g-0a0b0c';
const CREATED = '2026-10-31T12:00:00.000Z';
const CALL_1 = { input_tokens: 1300, output_tokens: 260, thinking_tokens: 20, cache_read_tokens: 900, total_tokens: 1560 };
const CALL_2 = { input_tokens: 1450, output_tokens: 140, thinking_tokens: 15, cache_read_tokens: 1250, total_tokens: 1590 };
const TURN = { input_tokens: 2750, output_tokens: 400, thinking_tokens: 35, cache_read_tokens: 2150, total_tokens: 3150 };
const RESUMED = { input_tokens: 3750, output_tokens: 600, thinking_tokens: 65, cache_read_tokens: 2150, total_tokens: 4350 };
const NO_THINKING = { input_tokens: 2750, output_tokens: 400, cache_read_tokens: 2150, total_tokens: 3150 };
const LINEAR_J4 = { input_tokens: 2000, output_tokens: 180, thinking_tokens: 50, cache_read_tokens: 1600, total_tokens: 2180 };
const LINEAR_J4_RESULT = { input_tokens: 6100, output_tokens: 650, thinking_tokens: 110, cache_read_tokens: 3800, total_tokens: 6750 };
const LINEAR_J1_RESULT = { input_tokens: 1000, output_tokens: 200, thinking_tokens: 30, cache_read_tokens: 0, total_tokens: 1200 };
const UNRECORDED_TURN = { input_tokens: 1300, output_tokens: 260, thinking_tokens: 20, cache_read_tokens: 900, total_tokens: 1560 };
const UNRECORDED_RESULT = { input_tokens: 2300, output_tokens: 460, thinking_tokens: 50, cache_read_tokens: 900, total_tokens: 2760 };

function minus(a, b) {
  return Object.fromEntries(Object.entries(a).map(([key, value]) => [key, value - (b[key] ?? 0)]));
}

function usage(fields = {}) {
  return { state: 'reported', reason: null, turn: TURN, conversation: TURN, conversationId: 'conv-own', model: 'stand-in-model-a', effort: 'low', effortConfirmed: false, ...fields };
}

function doc(usageObject, extra = {}) {
  const document = {
    id: ID,
    kind: 'task',
    state: 'succeeded',
    reason: null,
    settings: { model: 'stand-in-model-a', effort: 'low' },
    conversation: { id: 'conv-own', file: `/tmp/home/.gemini/antigravity-cli/conversations/conv-own.db` },
    createdAt: CREATED,
    endedAt: CREATED,
    ...extra,
  };
  if (usageObject !== undefined) document.usage = usageObject;
  return document;
}

function engine({ resumed = false, calls = [CALL_1, CALL_2], result = TURN } = {}) {
  const events = [
    { event: 'init', conversation_id: 'conv-own', init: { model: 'stand-in-model-a' } },
    ...calls.map((call) => ({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'DONE', usage: call } })),
    { event: 'result', result: { conversation_id: 'conv-own', status: 'SUCCESS', response: 'Stand-in engine finished the delegated work.', ...(result ? { usage: result } : {}) } },
  ];
  return { argv: ['--print', 'prompt', '--model', 'stand-in-model-a', ...(resumed ? ['--conversation', 'conv-own'] : [])], events };
}

function readable(lines) {
  return `Antigravity task ${ID}: succeeded\nRequested: model stand-in-model-a, effort low\nConversation: conv-own (/tmp/home/.gemini/antigravity-cli/conversations/conv-own.db)\n${lines.join('\n')}\n`;
}

const CORRECT_READABLE = readable(['Usage: reported', 'Turn: input_tokens 2750, output_tokens 400, thinking_tokens 35, cache_read_tokens 2150, total_tokens 3150']);

const cases = {
  confirmTurn: [
    { control: true, job: { engine: engine({ resumed: true, result: RESUMED }) }, result: doc(usage({ conversation: RESUMED })), args: [TURN] },
    { job: { engine: engine({ resumed: true, result: RESUMED }) }, result: doc(usage({ turn: RESUMED, conversation: RESUMED })), args: [TURN] },
    { job: { engine: engine({ resumed: true, calls: [LINEAR_J4], result: LINEAR_J4_RESULT }) }, result: doc(usage({ turn: minus(LINEAR_J4_RESULT, LINEAR_J1_RESULT), conversation: LINEAR_J4_RESULT })), args: [LINEAR_J4] },
    { job: { engine: engine({ result: NO_THINKING }) }, result: doc(usage({ turn: { ...NO_THINKING, thinking_tokens: 0 }, conversation: NO_THINKING })), args: [NO_THINKING] },
    { job: { engine: engine() }, result: doc(usage({ turn: { ...TURN, input_and_cache_read_tokens: 4900 } })), args: [TURN] },
    { job: { engine: engine({ resumed: true, calls: [UNRECORDED_TURN], result: UNRECORDED_RESULT }) }, result: doc(usage({ turn: minus(UNRECORDED_RESULT, {}), conversation: UNRECORDED_RESULT })), args: [UNRECORDED_TURN] },
  ],
  confirmUsageState: [
    { control: true, result: doc(usage({ state: 'pending', turn: null, conversation: null })), args: ['pending', null] },
    { result: doc(usage({ state: 'pending', turn: CALL_1, conversation: null })), args: ['pending', null] },
    { result: doc(usage({ state: 'pending', turn: null, conversation: TURN })), args: ['pending', null] },
    { result: doc(usage({ state: 'unreported', reason: 'ended-before-result', turn: null, conversation: null })), args: ['unreported', 'cancelled-before-result'] },
    { result: doc(usage({ state: 'unreported', reason: 'ended-before-result', turn: null, conversation: null })), status: doc(undefined), args: ['unreported', 'ended-before-result'] },
    { result: doc({ ...usage({ state: 'pending', turn: null, conversation: null }), callsSoFar: CALL_1 }), args: ['pending', null] },
    { result: doc({ ...usage(), cost: 0.0123 }), args: ['reported', null] },
    { result: doc({ ...usage({ state: 'unreported', reason: 'ended-before-result', turn: null, conversation: null }), calls: 1 }), args: ['unreported', 'ended-before-result'] },
  ],
  confirmNoZero: [
    { control: true, result: doc(usage({ state: 'unreported', reason: 'ended-before-result', turn: null, conversation: null })), args: [] },
    { result: doc(usage({ state: 'unreported', reason: 'ended-before-result', turn: { input_tokens: 0, output_tokens: 0, total_tokens: 0 }, conversation: null })), args: [] },
    { result: doc({ ...usage({ state: 'unreported', reason: 'ended-before-result', turn: null, conversation: null }), tokens: 0 }), args: [] },
  ],
  confirmOnlyReportedFigures: [
    { control: true, job: { engine: engine() }, result: doc(usage()), args: ['job'] },
    { job: { engine: engine() }, result: doc({ ...usage(), allCategories: 8885 }), args: ['job'] },
    { job: { engine: engine() }, result: doc({ ...usage(), dollars: 0.04 }), args: ['job'] },
    { job: { engine: engine() }, result: doc(usage({ conversation: NO_THINKING })), args: ['job'] },
  ],
  confirmReadablePrintsTurn: [
    { control: true, result: doc(usage()), readable: CORRECT_READABLE, args: [] },
    { result: doc(usage()), readable: readable(['Turn: input_tokens 400, output_tokens 2750, thinking_tokens 35, cache_read_tokens 2150, total_tokens 3150']), args: [] },
    { result: doc(usage()), readable: readable(['Turn: input_tokens 2,750, output_tokens 400, thinking_tokens 35, cache_read_tokens 2,150, total_tokens 3,150']), args: [] },
    { result: doc(usage({ state: 'unreported', reason: 'result-without-usage', turn: null, conversation: null })), readable: readable(['Usage: unreported (result-without-usage)']), args: [] },
  ],
  confirmReadableNumbersHeld: [
    { control: true, job: { engine: engine() }, result: doc(usage()), readable: CORRECT_READABLE, args: ['job'] },
    { job: { engine: engine() }, result: doc(usage()), readable: readable(['Turn: input_tokens 2750, cache_read_tokens 2150, input plus cache read 4900']), args: ['job'] },
    { job: { engine: engine() }, result: doc(usage(), { conversation: { id: 'conv-49001', file: '/tmp/conv-49001.db' } }), readable: readable(['Turn: input_tokens 2750, cache_read_tokens 2150, input plus cache read 4900']), args: ['job'] },
    { job: { engine: engine() }, result: doc(usage(), { attempts: 4900 }), readable: readable(['Turn: input_tokens 2750, cache_read_tokens 2150, input plus cache read 4900']), args: ['job'] },
    { job: { engine: engine({ resumed: true, result: RESUMED }) }, result: doc(usage({ conversation: RESUMED })), readable: readable(['Turn: input_tokens 2750; with the conversation so far 6500']), args: ['job'] },
    { job: { engine: engine() }, result: doc(usage()), readable: readable(['Turn: input_tokens 2750, about 4242 in all']), args: ['job'] },
  ],
  confirmReportNamesJob: [
    { control: true, job: { form: 'readable', delegation: { stdout: `Antigravity task ${ID}: running\n` } }, args: [] },
    { job: { form: 'readable', delegation: { stdout: 'Antigravity task started in the background.\n' } }, args: [] },
    { job: { form: 'machine-readable', delegation: { stdout: JSON.stringify({ id: OTHER_ID, state: 'running' }) } }, args: [] },
  ],
};

const driver = createOracleDriver({ repoRoot: REPO_ROOT });
const problems = [];
let shown = 0;
for (const [confirmation, rows] of Object.entries(cases)) {
  const listed = ORACLE_COUNTEREXAMPLES[confirmation];
  const counterexamples = rows.filter((row) => !row.control);
  if (counterexamples.length !== listed.length) problems.push(`${confirmation}: ${counterexamples.length} crafted cases for ${listed.length} listed counterexamples`);
  let index = 0;
  for (const row of rows) {
    const handle = driver.craft({ id: ID, leg: 'task', form: row.job?.form, engine: row.job?.engine ?? engine(), delegation: row.job?.delegation ?? null });
    const reading = row.result ? driver.craftReading(handle, { result: row.result, status: row.status ?? row.result, readable: row.readable ?? CORRECT_READABLE }) : null;
    const args = row.args.map((arg) => (arg === 'job' ? handle : arg));
    const call = confirmation === 'confirmReportNamesJob' ? () => driver[confirmation](handle) : () => driver[confirmation](reading, ...args);
    let failure = null;
    try {
      await call();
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
process.stdout.write(`=== ORACLE: ${shown} counterexamples fail, ${problems.length} problems ===\n`);
for (const problem of problems) process.stdout.write(`PROBLEM ${problem}\n`);
process.exitCode = problems.length === 0 ? 0 : 1;
