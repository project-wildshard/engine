import { expect, test } from 'vitest';
import { howlerReference, type HowlerRows } from './helpers/howlerLawReference';
import { howlerWorld } from './helpers/howlerWorld';

// HOST-AUDIT HA18 (lane elites-3): Nalati's Kokbori in a room, from its product, run by her old kernel (StalkerBrain's
// howler) and by the same law as a lent brain (test/helpers/howlerLawReference.ts), tick for tick: every body (her pack
// too), her row, the streams, the player and every word said; the brain's world saved mid-fight and stood again plays
// on alike (test/helpers/howlerWorld.ts).
const reference = (rows: HowlerRows) => () => howlerReference(rows);

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 howler: her phase two, the pack regrouped, her hunt and bites, saved mid-fight and stood again', async () => {
  const story = await howlerWorld(reference, 'hunt', {}, false, { stop: 720 });
  expect(story.regrouped).toBe(1);
  expect(story.bites).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);
