import { expect, test } from 'vitest';
import { herdReference } from './helpers/herdLawReference';
import { counted, herdWorld } from './helpers/herdWorld';

// HOST-AUDIT HA18 (lane elites-4): Nalati's argymaq in a room, from its product, run by his old projection and by the
// same law as a lent brain (test/helpers/herdLawReference.ts), tick for tick: every body (his herd too), his row, the
// streams, the player and every word said; the brain's world saved mid-fight and stood again plays on alike
// (test/helpers/herdWorld.ts).
// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 herd: his phase two leads the herd off, saved mid-run', async () => {
  const seen = { leads: 0 };
  const story = await herdWorld(() => counted(herdReference(), seen), 'beaten', {}, false, { stop: 760 });
  expect(story.phase2).toBe(true);
  expect(seen.leads).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);
