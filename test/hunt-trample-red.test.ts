import { expect, test } from 'vitest';
import { huntTrampleReference } from './helpers/huntTrampleReference';
import { huntWorld } from './helpers/huntWorld';

// HOST-AUDIT HA17 (lane ha17-7): a trample law that pushes the grass across a body's heading, not along it, is caught
// (the trail's state in the save, test/helpers/huntWorld.ts). The trail keeps its strength in steps, so a 1e-12 harder
// press is not a different world; its lean is.
test('HA17 hunt: a trample law a hair off is caught', async () => {
  await expect(huntWorld(() => huntTrampleReference(undefined, true), { ticks: 120, savedAt: 1000 })).rejects.toThrow(/save at 120|tick \d+/u);
}, 60_000);
