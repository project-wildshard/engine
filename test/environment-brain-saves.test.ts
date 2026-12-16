import { expect, test } from 'vitest';
import { environmentReference } from './helpers/environmentLawReference';
import { environmentWorld } from './helpers/environmentWorld';

// HOST-AUDIT HA17 (lane ha17-5): a room the `riding.environment` host saved stands under the environment's brain and
// plays on as the host's own world does (test/helpers/environmentWorld.ts). The wind is the start value only: the weather writes it from the first tick.
// J295: one play a file (lane int-polish split the trillionth-off case into environment-brain-saves-off.test.ts).
test('HA17 environment: the host row\'s own save stands under the brain', async () => {
  const story = await environmentWorld(() => environmentReference(), {}, { across: true });
  expect(story.ticks).toBe(180);
}, 60_000);
