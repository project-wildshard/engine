import { expect, test } from 'vitest';
import { elitesWorld } from './helpers/elitesWorld';

// HOST-AUDIT HA17 (lane ha17-9): Nalati's elite roster stood by the `riding.elites` and `riding.elites-ready` rows and by
// the plan's `elites` (the pinned product's rows moved to server/world), tick for tick: every body, the streams, the
// player, argymaq's row and every word said, the whole save at 120 (test/helpers/elitesWorld.ts). J295 (lane
// stack-polish): the plan's world saved and stood again is elites-plan-stood.test.ts, the same play's other half.
test('HA17 elites: the plan\'s elites play the host rows tick for tick', async () => {
  const story = await elitesWorld(true, {}, { save: false });
  expect(story.ticks).toBe(180);
  // he warned and showed his lane, so the roster ran its elite
  expect(story.lanes).toBeGreaterThan(0);
  expect(story.said).toBeGreaterThan(0);
}, 60_000);
