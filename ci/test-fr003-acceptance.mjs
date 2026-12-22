//status: Approved
// sdlc-proves: FR-003
// sdlc-proves: BUG-005
import { join } from 'node:path';

import { runFeature } from './lib/feature-runner.mjs';
import { REPO_ROOT, UsageDsl } from './lib/fr003-dsl.mjs';
import { usageSteps } from './lib/fr003-steps.mjs';

const CONCURRENCY = Number(process.env.FR003_SCENARIO_CONCURRENCY ?? 8);
const ONLY_TAG = process.env.FR003_ONLY_TAG;
const SKIP_TAG = process.env.FR003_SKIP_TAG;

const counts = await runFeature({
  featurePath: join(REPO_ROOT, 'ci', 'features', 'FR-003-job-records-reported-usage.feature'),
  bindings: usageSteps,
  createWorld: () => UsageDsl.create(),
  select: (scenario) => (!ONLY_TAG || scenario.tags.includes(ONLY_TAG)) && (!SKIP_TAG || !scenario.tags.includes(SKIP_TAG)),
  concurrency: CONCURRENCY,
});
process.exitCode = counts.failed + counts.errored === 0 ? 0 : 1;
