import { expect, test } from 'vitest';
import { groupsWorld, raidDelayLast } from './helpers/groupsWorld';

// HOST-AUDIT HA17 (lane ha17-6): a runner that stands Nalati's group rows out of order (the raid's delay drawn after the
// lair herd's setup, not before it) is caught at once (test/helpers/groupsWorld.ts).
test('HA17 groups: a runner that draws the raid delay last is caught', async () => {
  await expect(groupsWorld(raidDelayLast, {}, { ticks: 20, savedAt: 1000 })).rejects.toThrow(/tick \d+/u);
}, 60_000);
