import { expect, test } from 'vitest';
import { groupsWorld, sameRows } from './helpers/groupsWorld';

// HOST-AUDIT HA17 (lane ha17-6): Nalati's packs and herds stood by the `riding.groups` host's row and by the plan's group
// runner (lent to the pinned product), tick for tick: every body, the streams, the player, every word said and every
// group's own continuation; the runner's world saved mid-sneak and stood again (test/helpers/groupsWorld.ts).
// J295: one play a file.
test('HA17 groups: the runner plays the host row tick for tick, saved and stood again', async () => {
  const story = await groupsWorld(sameRows);
  expect(story.ticks).toBe(140);
  // Nalati's two herds and one pack stood, and the stallion's herd moved under the sneak
  expect(story.herds).toBe(2);
  expect(story.packs).toBe(1);
  expect(story.changed).toBeGreaterThan(0);
  expect(story.moved).toBeGreaterThan(0);
}, 60_000);
