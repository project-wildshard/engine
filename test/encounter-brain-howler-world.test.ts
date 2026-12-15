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
test('HA18 howler: Kokbori run by her brain howls as the old law does, saved mid-howl and stood again', async () => {
  // her first howl closes at tick 254
  const story = await howlerWorld(reference, 'howl', {}, false, { stop: 430 });
  expect(story.howls).toBeGreaterThan(0);
  expect(story.closed).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);
