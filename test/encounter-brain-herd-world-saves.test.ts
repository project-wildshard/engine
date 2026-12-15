import { expect, test } from 'vitest';
import { herdReference } from './helpers/herdLawReference';
import { herdWorld } from './helpers/herdWorld';

// HOST-AUDIT HA18 (lane elites-4): Nalati's argymaq in a room, run by his old projection and by his law as a lent brain
// (test/helpers/herdLawReference.ts), tick for tick (test/helpers/herdWorld.ts).

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 herd: a room the old projection saved mid-lane stands under the brain', async () => {
  expect((await herdWorld(() => herdReference(), 'display', {}, true, { stop: 780 })).savedAt).toBeGreaterThan(0);
}, 120_000);
