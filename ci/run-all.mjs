#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const suites = readdirSync(here).filter((name) => /^test-.*\.mjs$/.test(name)).sort();
const BANNER = /^=== RESULTS: (\d+) passed, (\d+) failed, (\d+) errored ===$/m;
const totals = { passed: 0, failed: 0, errored: 0 };
let broken = 0;

for (const suite of suites) {
  const run = spawnSync(process.execPath, [join(here, suite)], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  process.stdout.write(run.stdout ?? '');
  process.stderr.write(run.stderr ?? '');
  const banner = BANNER.exec(run.stdout ?? '');
  if (!banner || run.status !== 0) broken += 1;
  if (!banner) {
    process.stdout.write(`=== SUITE ${suite} printed no RESULTS banner (exit ${run.status ?? run.signal}) ===\n`);
    continue;
  }
  totals.passed += Number(banner[1]);
  totals.failed += Number(banner[2]);
  totals.errored += Number(banner[3]);
}

process.stdout.write(`=== SUITES: ${suites.length} run, ${broken} not green ===\n`);
process.stdout.write(`=== RESULTS: ${totals.passed} passed, ${totals.failed} failed, ${totals.errored} errored ===\n`);
process.exitCode = broken === 0 && totals.failed === 0 && totals.errored === 0 ? 0 : 1;
