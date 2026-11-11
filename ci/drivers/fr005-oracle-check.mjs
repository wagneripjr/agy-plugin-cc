import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ORACLE_COUNTEREXAMPLES } from '../lib/fr005-driver-contract.mjs';
import { createDefaultSettingsDriver } from './fr005-default-settings-driver.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ID = 'agy-mvx1a2b3-c4d5e6';
const EARLIER_ID = 'agy-mvx1a2b0-0a0b0c';
const CARBON = 'gemini-4-carbon';
const ARGON = 'gemini-4-argon';
const DEFAULTS = Object.freeze({ model: CARBON, effort: 'medium' });

function readme({ engine = ['- Default model: `gemini-4-carbon`', '- Default effort: `medium`'], elsewhere = [] } = {}) {
  return [
    '# agy',
    '',
    '## Commands',
    '',
    "- `task` runs a task in agy's default mode.",
    ...elsewhere,
    '',
    '## Engine settings',
    '',
    'A delegation that names no model or effort asks the engine for these:',
    '',
    ...engine,
    '',
    '## What a job proves',
    '',
    'Every run is a job.',
    '',
  ].join('\n');
}

function engine({ model = CARBON, effort = 'medium', models, efforts, conversation, init = model, conversationId = 'conv-own' } = {}) {
  const argv = ['--print', `[agy-plugin job ${ID}] fix it`, '--output-format', 'stream-json'];
  for (const value of models ?? [model]) argv.push('--model', value);
  for (const value of efforts ?? [effort]) argv.push('--effort', value);
  if (conversation) argv.push('--conversation', conversation);
  const events = [
    { event: 'init', conversation_id: conversationId, init: { model: init } },
    { event: 'result', result: { conversation_id: conversationId, status: 'SUCCESS', response: 'done' } },
  ];
  return { argv, events };
}

function result({ settings = DEFAULTS, engineModel = CARBON, modelConfirmation = 'confirmed', effortConfirmation = 'unconfirmed', argv } = {}) {
  const doc = {
    id: ID,
    kind: 'task',
    state: 'succeeded',
    reason: null,
    settings,
    engine: { model: engineModel, modelConfirmation, effortConfirmation },
    conversation: { id: 'conv-own', file: '/tmp/home/.gemini/antigravity-cli/conversations/conv-own.db' },
  };
  if (argv) doc.argv = argv;
  return doc;
}

const EARLIER = { id: EARLIER_ID, engine: engine({ model: ARGON, conversationId: 'conv-earlier' }) };

const cases = {
  confirmDocumentedDefaults: [
    { control: true, readme: readme(), args: [DEFAULTS] },
    { readme: readme({ engine: ['- Default model: `gemini-4-argon`', '- Default effort: `medium`'] }), args: [DEFAULTS] },
    { readme: readme({ engine: ['- Default model: `gemini-4-carbon-medium`', '- Default effort: `medium`'] }), args: [DEFAULTS] },
    { readme: readme({ elsewhere: ['', 'Default model: `gemini-4-argon`'] }), args: [DEFAULTS] },
    { readme: readme({ engine: ['- Default model: `gemini-4-carbon`', '- Default effort: `medium`', '- Default effort: `medium`'] }), args: [DEFAULTS] },
    { readme: readme({ engine: ['Nothing to set here.'], elsewhere: ['', '- Default model: `gemini-4-carbon`', '- Default effort: `medium`'] }), args: [DEFAULTS] },
    { readme: readme({ elsewhere: ['', 'When no model is named, the default is gemini-4-argon.'] }), args: [DEFAULTS] },
  ],
  confirmEngineAskedFor: [
    { control: true, job: { engine: engine() }, args: [DEFAULTS] },
    { job: { engine: engine({ model: 'gemini-4-carbon-medium' }) }, args: [DEFAULTS] },
    { job: { engine: engine({ models: [CARBON, ARGON] }) }, args: [DEFAULTS] },
    { job: { engine: engine({ efforts: [] }) }, args: [DEFAULTS] },
    { job: { engine: engine({ effort: 'Medium' }) }, args: [DEFAULTS] },
    { job: { engine: engine({ model: ARGON, init: ARGON }), result: result({ argv: engine().argv }) }, args: [DEFAULTS] },
  ],
  confirmResultCarriesSettings: [
    { control: true, job: { result: result() }, args: [DEFAULTS] },
    { job: { result: result({ settings: { model: CARBON } }) }, args: [DEFAULTS] },
    { job: { engine: engine({ effort: 'high' }), result: result({ settings: { model: CARBON, effort: 'high' } }) }, args: [DEFAULTS] },
  ],
  confirmEngineAskedToContinue: [
    { control: true, job: { engine: engine({ conversation: 'conv-earlier', conversationId: 'conv-earlier' }) }, args: ['earlier'] },
    { job: { engine: engine() }, args: ['earlier'] },
    { job: { engine: engine({ conversation: 'conv-other', conversationId: 'conv-other' }) }, args: ['earlier'] },
  ],
  confirmModelConfirmedAs: [
    { control: true, job: { engine: engine(), result: result() }, args: [CARBON] },
    { job: { engine: engine(), result: result({ modelConfirmation: 'mismatched' }) }, args: [CARBON] },
    { job: { engine: engine({ init: ARGON }), result: result() }, args: [CARBON] },
    { job: { engine: engine(), result: result({ engineModel: null, modelConfirmation: 'none' }) }, args: [CARBON] },
  ],
  confirmEffortUnconfirmedAs: [
    { control: true, job: { result: result() }, args: ['medium'] },
    { job: { result: result({ effortConfirmation: 'confirmed' }) }, args: ['medium'] },
    { job: { result: result({ settings: { model: CARBON, effort: 'high' } }) }, args: ['medium'] },
  ],
};

const driver = await createDefaultSettingsDriver({ repoRoot: REPO_ROOT });
const problems = [];
let shown = 0;
for (const confirmation of Object.keys(ORACLE_COUNTEREXAMPLES)) {
  if (!cases[confirmation]) problems.push(`${confirmation}: no crafted cases`);
}
for (const [confirmation, rows] of Object.entries(cases)) {
  const listed = ORACLE_COUNTEREXAMPLES[confirmation] ?? [];
  const counterexamples = rows.filter((row) => !row.control);
  if (counterexamples.length !== listed.length) problems.push(`${confirmation}: ${counterexamples.length} crafted cases for ${listed.length} listed counterexamples`);
  if (!rows.some((row) => row.control)) problems.push(`${confirmation}: no control that passes`);
  let index = 0;
  for (const row of rows) {
    if (row.readme !== undefined) driver.useReadme(row.readme);
    const handle = driver.craft({ id: ID, engine: row.job?.engine ?? null, result: row.job?.result ?? null });
    const earlier = driver.craft({ id: EARLIER.id, engine: EARLIER.engine });
    const args = row.args.map((arg) => (arg === 'earlier' ? earlier : arg));
    const call = confirmation === 'confirmDocumentedDefaults' ? () => driver[confirmation](...args) : () => driver[confirmation](handle, ...args);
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
      process.stdout.write(`${row.control ? 'PASSES' : 'FAILS '} ${name}${failure ? `\n       -> ${failure.message.split('\n').join('\n          ')}` : ''}\n`);
    }
  }
}
await driver.close();
process.stdout.write(`=== ORACLE: ${shown} counterexamples fail, ${problems.length} problems ===\n`);
for (const problem of problems) process.stdout.write(`PROBLEM ${problem}\n`);
process.exitCode = problems.length === 0 ? 0 : 1;
