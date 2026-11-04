import { readFileSync } from 'node:fs';

import { DEFAULT_BOUND_MS, parseDelegation, parseStatus } from './lib/args.mjs';
import { startInBackground } from './lib/background.mjs';
import { cancelJob } from './lib/cancel.mjs';
import { DEFAULT_SETTINGS, failJob, prepareRun, runEngine } from './lib/engine.mjs';
import { awaitTerminal, claimRunner, conversationToContinue, createJob, isJobId, isTerminal, readJob } from './lib/jobs.mjs';
import { listJobs, newestJob } from './lib/listing.mjs';
import { renderJob, renderListing, renderStillRunning } from './lib/render.mjs';
import { reviewPrompt } from './lib/review.mjs';
import { renderSetup, setup } from './lib/setup.mjs';

const USAGE = [
  'usage: agy-companion.mjs --version',
  '       agy-companion.mjs setup [--json]',
  '       agy-companion.mjs review [--background|--wait] [--fresh|--resume <job-id>] [--model <model>] [--effort <effort>] [--max-wait-ms <ms>] [--json] [--] [focus]',
  '       agy-companion.mjs task [--background|--wait] [--fresh|--resume <job-id>] [--model <model>] [--effort <effort>] [--max-wait-ms <ms>] [--json] [--] <task text>',
  '       agy-companion.mjs status [--all] [--json]',
  '       agy-companion.mjs result [--json]',
  '       agy-companion.mjs status <job-id> [--wait [--timeout-ms <ms>]] [--json]',
  '       agy-companion.mjs result|cancel <job-id> [--json]',
  '',
].join('\n');

function usage() {
  process.stderr.write(USAGE);
  process.exitCode = 2;
}

async function delegate(kind, argv) {
  const parsed = parseDelegation(argv);
  if (!parsed || (kind === 'task' && parsed.text.trim() === '')) return usage();
  if ((parsed.options.fresh && parsed.options.resume !== undefined) || (parsed.options.background && (parsed.options.wait || parsed.options['max-wait-ms'] !== undefined))) return usage();
  const settings = { model: parsed.options.model ?? DEFAULT_SETTINGS.model, effort: parsed.options.effort ?? DEFAULT_SETTINGS.effort };
  const prompt = kind === 'review' ? await reviewPrompt(process.cwd(), parsed.text.trim()) : parsed.text;
  const job = createJob({ kind, settings, cwd: process.cwd() });
  const resumed = parsed.options.resume;
  const conversationId = resumed === undefined ? null : conversationToContinue(resumed);
  const background = parsed.options.background === true;
  const maxWaitMs = parsed.options['max-wait-ms'] ?? DEFAULT_BOUND_MS;
  const json = parsed.options.json === true;
  const finished = resumed !== undefined && !conversationId
    ? failJob(job, 'no-conversation-to-continue', `job ${resumed} has no recorded conversation to continue`)
    : await start(job, prompt, conversationId, background, maxWaitMs);
  process.stdout.write(background || isTerminal(finished)
    ? renderJob(finished, { json })
    : renderStillRunning(finished, { json, mark: 'maxWaitMs', ms: maxWaitMs }));
}

async function start(job, prompt, conversationId, background, maxWaitMs) {
  const enginePrompt = prepareRun(job, prompt, conversationId);
  const { record, settled } = await startInBackground(job, enginePrompt);
  if (!background) return awaitTerminal(job.id, Date.parse(job.createdAt) + maxWaitMs);
  if (!settled) process.exitCode = 1;
  return record;
}

async function promptFromStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function runJob([id, ...extra]) {
  if (!isJobId(id) || extra.length > 0) return usage();
  const prompt = await promptFromStdin();
  if (!claimRunner(id)) return;
  await runEngine(readJob(id), prompt);
}

async function latestResult(flags) {
  const job = await newestJob({ cwd: process.cwd() });
  if (!job) {
    process.stderr.write('No agy jobs in this workspace.\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(renderJob(job, { json: flags.length > 0, body: true }));
}

async function read(command, [id, ...flags]) {
  const started = Date.now();
  const options = command === 'status' ? parseStatus(flags) : flags.every((flag) => flag === '--json') && { json: flags.length > 0 };
  if (!id || !options || (command === 'status' && id.startsWith('--'))) return usage();
  const { record: job, settled } = command === 'cancel'
    ? await cancelJob(id)
    : { record: options.wait ? await awaitTerminal(id, started + options.timeoutMs) : readJob(id), settled: true };
  if (!job) {
    process.stderr.write(`no Antigravity job ${id}\n`);
    process.exitCode = 1;
    return;
  }
  if (!settled) process.exitCode = 1;
  process.stdout.write(options.wait && !isTerminal(job)
    ? renderStillRunning(job, { json: options.json, mark: 'timeoutMs', ms: options.timeoutMs })
    : renderJob(job, { json: options.json, body: command === 'result' }));
}

const [command, ...rest] = process.argv.slice(2);

try {
  if (command === '--version') {
    const manifest = JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8'));
    process.stdout.write(`${manifest.version}\n`);
  } else if (command === 'setup' && rest.every((arg) => arg === '--json')) {
    const report = await setup();
    process.stdout.write(rest.length > 0 ? `${JSON.stringify(report, null, 2)}\n` : renderSetup(report));
    if (!report.engine.installed) process.exitCode = 1;
  } else if (command === 'review' || command === 'task') {
    await delegate(command, rest);
  } else if (command === 'run-job') {
    await runJob(rest);
  } else if (command === 'status' && rest.every((arg) => arg === '--all' || arg === '--json')) {
    const all = rest.includes('--all');
    process.stdout.write(renderListing(await listJobs({ all, cwd: process.cwd() }), { json: rest.includes('--json'), all }));
  } else if (command === 'result' && rest.every((arg) => arg === '--json')) {
    await latestResult(rest);
  } else if (command === 'cancel' && rest.every((arg) => arg === '--json')) {
    process.stderr.write('cancel needs a job id; run status to list your agy jobs and their ids\n');
    process.exitCode = 2;
  } else if (command === 'status' || command === 'result' || command === 'cancel') {
    await read(command, rest);
  } else {
    usage();
  }
} catch (error) {
  process.stderr.write(`agy-companion: ${error.message}\n`);
  process.exitCode = 1;
}
