import { expect, test } from 'vitest';
import { herdReference } from './helpers/herdLawReference';
import { herdWorld } from './helpers/herdWorld';

// HOST-AUDIT HA18 (lane elites-4): Nalati's argymaq in a room, from its product, run by his old projection and by the
// same law as a lent brain (test/helpers/herdLawReference.ts), tick for tick: every body (his herd too), his row, the
// streams, the player and every word said; the brain's world saved mid-fight and stood again plays on alike
// (test/helpers/herdWorld.ts).
// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 herd: from his phase-two run on, he is beaten as the old projection is', async () => {
  expect((await herdWorld(() => herdReference(), 'beaten', {}, false, { start: 740, stop: 1340 })).beaten).toBe(true);
}, 120_000);
