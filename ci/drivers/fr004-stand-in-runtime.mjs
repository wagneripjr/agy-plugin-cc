import { closeSync, mkdirSync, openSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_BOUND_MS, STAND_IN_RESPONSE, STAND_IN_RUNTIME_UNEXPECTED, STAND_IN_SETTINGS, STILL_RUNNING_TEMPLATE } from '../lib/fr004-driver-contract.mjs';

export function stillRunningLine(id, boundMs) {
  return STILL_RUNNING_TEMPLATE.replaceAll('<job-id>', id).replaceAll('<n>', String(boundMs));
}

export function renderStandInOutput(output, ids) {
  const lines = [
    `Antigravity task ${ids[output.job]}: ${output.state}`,
    `Requested: model ${STAND_IN_SETTINGS.model}, effort ${STAND_IN_SETTINGS.effort}`,
    `Engine model: ${STAND_IN_SETTINGS.model} (confirmed); effort unconfirmed`,
    output.state === 'running' ? 'Usage: pending' : 'Usage: unreported (result-without-usage)',
  ];
  if (output.response === 'plain') lines.push('', STAND_IN_RESPONSE);
  if (output.response === 'ending-with-still-running-line') lines.push('', `${STAND_IN_RESPONSE}\n${stillRunningLine(ids[output.responseLineFor], DEFAULT_BOUND_MS)}`);
  if (output.stillRunningFor) lines.push(stillRunningLine(ids[output.stillRunningFor], DEFAULT_BOUND_MS));
  return `${lines.join('\n')}\n`;
}

function claim(dir, name) {
  try {
    closeSync(openSync(join(dir, name), 'wx'));
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

function answer(argv, { script, ids, claims }) {
  const [command, id] = argv;
  const known = new Set(script.aliases.map((alias) => ids[alias]));
  if (command === 'task' && claim(claims, 'task')) return renderStandInOutput(script.task, ids);
  if (command === 'status' && argv.includes('--wait') && known.has(id)) {
    const next = script.waits.findIndex((_, i) => claim(claims, `wait-${i}`));
    if (next !== -1) return renderStandInOutput(script.waits[next], ids);
  }
  if (command === 'result' && script.result && id === ids[script.result.job] && claim(claims, 'result')) return renderStandInOutput(script.result, ids);
  return null;
}

export function standInRuntime({ observations, script, ids }) {
  const argv = process.argv.slice(2);
  const dir = join(observations, 'runtime');
  const claims = join(observations, 'claims');
  mkdirSync(dir, { recursive: true });
  mkdirSync(claims, { recursive: true });
  const path = join(dir, `${process.pid}.json`);
  const record = { pid: process.pid, ppid: process.ppid, startedAt: Date.now(), argv, stdout: '', exitCode: null };
  const flush = () => {
    writeFileSync(`${path}.tmp`, JSON.stringify(record));
    renameSync(`${path}.tmp`, path);
  };
  flush();
  const text = answer(argv, { script, ids, claims });
  const code = text === null ? 2 : 0;
  record.stdout = text ?? `${STAND_IN_RUNTIME_UNEXPECTED}\n`;
  record.exitCode = code;
  record.exitedAt = Date.now();
  flush();
  process.stdout.write(record.stdout, () => process.exit(code));
}
