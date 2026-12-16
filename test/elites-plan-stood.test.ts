import { expect, test } from 'vitest';
import { elitesWorld } from './helpers/elitesWorld';

// HOST-AUDIT HA17 (lane ha17-9): the plan's elites world (the pinned product's rows moved to server/world) saved once
// argymaq shows his lane, stood again as saved, and playing on alike beside the `riding.elites` rows' world for 120 ticks
// (test/helpers/elitesWorld.ts). J295 (lane stack-polish): the tick-for-tick half of this play is elites-plan-world.
test('HA17 elites: the plan\'s elites world, saved and stood again, plays on as the host rows', async () => {
  const story = await elitesWorld(true, {}, { compare: false });
  expect(story.ticks).toBe(180);
  // he warned and showed his lane before the save
  expect(story.lanes).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
}, 60_000);
