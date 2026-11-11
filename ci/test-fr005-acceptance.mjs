//status: Approved
// sdlc-proves: FR-005
import { join } from 'node:path';

import { runFeature } from './lib/feature-runner.mjs';
import { DefaultSettingsDsl, REPO_ROOT, closeInstalledReview } from './lib/fr005-dsl.mjs';
import { defaultSettingsSteps } from './lib/fr005-steps.mjs';

const CONCURRENCY = Number(process.env.FR005_SCENARIO_CONCURRENCY ?? 8);
const ONLY_TAG = process.env.FR005_ONLY_TAG;
const SKIP_TAG = process.env.FR005_SKIP_TAG;

try {
  const counts = await runFeature({
    featurePath: join(REPO_ROOT, 'ci', 'features', 'FR-005-carbon-medium-default.feature'),
    bindings: defaultSettingsSteps,
    createWorld: () => DefaultSettingsDsl.create(),
    select: (scenario) => (!ONLY_TAG || scenario.tags.includes(ONLY_TAG)) && (!SKIP_TAG || !scenario.tags.includes(SKIP_TAG)),
    concurrency: CONCURRENCY,
  });
  process.exitCode = counts.failed + counts.errored === 0 ? 0 : 1;
} finally {
  await closeInstalledReview();
}
