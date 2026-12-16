import { expect, test } from 'vitest';
import { environmentReference, NALATI_ENVIRONMENT } from './helpers/environmentLawReference';
import { environmentWorld } from './helpers/environmentWorld';

// HOST-AUDIT HA17 (lane ha17-5): a room the `riding.environment` host saved stands under the environment's brain and
// plays on as the host's own world does; and a brain a trillionth off the host's law is caught at once
// (test/helpers/environmentWorld.ts). The wind is the start value only: the weather writes it from the first tick.
test('HA17 environment: the host row\'s own save stands under the brain', async () => {
  const story = await environmentWorld(() => environmentReference(), {}, { across: true });
  expect(story.ticks).toBe(180);
}, 60_000);

test('HA17 environment: a brain a trillionth off the host\'s flatten is caught', async () => {
  await expect(environmentWorld(() => environmentReference({ ...NALATI_ENVIRONMENT, flatten: NALATI_ENVIRONMENT.flatten + 1e-12 }), {}, { ticks: 20, savedAt: 1000 }))
    .rejects.toThrow(/tick \d+/u);
}, 60_000);
