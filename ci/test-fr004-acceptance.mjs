//status: Approved
// sdlc-proves: FR-004
import { join } from 'node:path';

import { runFeature } from './lib/feature-runner.mjs';
import { BoundedWaitDsl, REPO_ROOT, SubagentDsl } from './lib/fr004-dsl.mjs';
import { boundedWaitSteps, subagentSteps } from './lib/fr004-steps.mjs';

const CONCURRENCY = Number(process.env.FR004_SCENARIO_CONCURRENCY ?? 8);
const ONLY_TAG = process.env.FR004_ONLY_TAG;
const SKIP_TAG = process.env.FR004_SKIP_TAG;

const counts = await runFeature({
  featurePath: join(REPO_ROOT, 'ci', 'features', 'FR-004-bounded-foreground-wait.feature'),
  bindings: [...boundedWaitSteps, ...subagentSteps],
  createWorld: (scenario) => (scenario.tags.includes('@live-subagent') ? SubagentDsl.create() : BoundedWaitDsl.create()),
  select: (scenario) => (!ONLY_TAG || scenario.tags.includes(ONLY_TAG)) && (!SKIP_TAG || !scenario.tags.includes(SKIP_TAG)),
  concurrency: CONCURRENCY,
});
process.exitCode = counts.failed + counts.errored === 0 ? 0 : 1;
