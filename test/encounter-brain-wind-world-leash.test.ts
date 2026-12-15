import { expect, test } from 'vitest';
import { windReference } from './helpers/windLawReference';
import { windWorld } from './helpers/windWorld';

// HOST-AUDIT HA18 (lane elites): Nalati's wind elite in a room, from its product, flown by its old law (DiverBrain's
// wind pattern) and by the same law as a lent brain (test/helpers/windLawReference.ts), tick for tick through a storm's
// fight: every body, Qyran's row, the streams, the player and every word said; the brain's world saved mid-fight and
// stood again plays on alike (test/helpers/windWorld.ts).
// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 wind: run far off, he leashes home; back, and he falls, as the old law', async () => {
  const story = await windWorld(rows => () => windReference(rows), {}, false, {}, 'leash');
  expect(story.leashed).toBe(true);
  expect(story.fell).toBe(true);
}, 300_000);
