import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { EngineRecord, hasOption, optionValue } from './fr001-engine-record.mjs';
import { BROKEN_FINDINGS, OTHER_MODEL, quoted, quotingFindings, STAND_IN_RESPONSE, VALID_FINDINGS } from './fr001-stand-in-engine.mjs';

export const SCRIPTED_KIND = 'fr003-scripted-stand-in';
const RELEASE_POLL_MS = 25;

export function releasePath(observations, pid, step) {
  return join(observations, `release-${pid}-${step}`);
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

function writeLine(line) {
  return new Promise((done) => process.stdout.write(`${line}\n`, done));
}

export async function scriptedStandIn({ script, observations, conversationId, quote, tag }) {
  const argv = process.argv.slice(2);
  const record = new EngineRecord(observations, { kind: SCRIPTED_KIND, tag, script, holding: null, left: [], written: [] });
  const written = [];
  const left = [];
  const end = (fields, code) => {
    record.update({ exitedAt: Date.now(), ...fields });
    process.stdout.write('', () => process.exit(code));
  };
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => end({ terminatedBy: signal }, 128 + ({ SIGHUP: 1, SIGINT: 2, SIGTERM: 15 })[signal]));
  if (!hasOption(argv, 'print')) {
    process.stderr.write(`the FR-003 stand-in answers only print-mode runs, not: ${argv.join(' ')}\n`);
    return end({ exitCode: 2 }, 2);
  }

  const conversation = optionValue(argv, 'conversation') ?? conversationId ?? randomUUID();
  const requested = optionValue(argv, 'model');
  const review = hasOption(argv, 'json-schema');
  const prompt = optionValue(argv, 'print') ?? '';
  let stepIndex = 0;

  const emit = async (step, event) => {
    const line = JSON.stringify(event);
    await writeLine(line);
    record.event(line);
    written.push({ step, at: Date.now(), event: event.event });
    record.update({ written });
  };
  const stepUpdate = (fields) => ({ event: 'step_update', step_update: { conversation_id: conversation, step_index: stepIndex++, state: 'DONE', ...fields } });

  for (const [i, step] of script.entries()) {
    if (step.kind === 'exit-before-model' || step.kind === 'exit') return end({ exitCode: step.code }, step.code);
    if (step.kind === 'init') {
      if (step.afterMs) await sleep(Math.max(0, performance.timeOrigin + step.afterMs - Date.now()));
      const model = step.model === 'other' ? OTHER_MODEL : requested;
      await emit(i, { event: 'init', conversation_id: conversation, init: { model, cwd: process.cwd(), tools: [], permission_mode: review ? 'plan' : 'request-review' } });
      await emit(i, stepUpdate({ step_type: 'user_input' }));
    } else if (step.kind === 'call') {
      await emit(i, stepUpdate({ step_type: 'agent_response', text_delta: '\n', duration_seconds: 0.1, usage: { ...step.usage } }));
    } else if (step.kind === 'no-call-usage') {
      await emit(i, stepUpdate({ step_type: 'agent_response', text_delta: '\n', duration_seconds: 0.1 }));
    } else if (step.kind === 'result') {
      const result = {
        conversation_id: conversation,
        status: step.status,
        response: quote ? `${STAND_IN_RESPONSE} ${quoted(prompt)}` : STAND_IN_RESPONSE,
        duration_seconds: 0.1,
        num_turns: 1,
      };
      if (step.usage) result.usage = { ...step.usage };
      if (review) result.structured_output = step.findings === 'broken' ? BROKEN_FINDINGS : quote ? quotingFindings(prompt) : VALID_FINDINGS;
      await emit(i, { event: 'result', result });
    } else if (step.kind === 'hold') {
      record.update({ holding: i, heldSince: Date.now() });
      const release = releasePath(observations, process.pid, i);
      while (!existsSync(release)) await sleep(RELEASE_POLL_MS);
      left.push(i);
      record.update({ holding: null, left });
    } else {
      process.stderr.write(`the FR-003 stand-in has no step of kind ${step.kind}\n`);
      return end({ exitCode: 2 }, 2);
    }
  }
  return end({ exitCode: 0 }, 0);
}
