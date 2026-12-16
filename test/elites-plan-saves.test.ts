import { expect, test } from 'vitest';
import { elitesWorld } from './helpers/elitesWorld';

// HOST-AUDIT HA17 (lane ha17-9): a room saved under the `riding.elites` rows stands under the plan's `elites` and plays on
// alike (test/helpers/elitesWorld.ts). J295 (lane stack-polish): the rows' and the plan's worlds tick for tick is
// elites-plan-world (the same play), and a world naming its elites twice is elites-plan-twice.
test('HA17 elites: the rows\' save stands under the plan\'s elites', async () => {
  const story = await elitesWorld(true, {}, { across: true, compare: false });
  expect(story.ticks).toBe(180);
  expect(story.savedAt).toBeGreaterThan(0);
}, 60_000);
