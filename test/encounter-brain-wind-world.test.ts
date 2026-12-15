import { expect, test } from 'vitest';
import { windReference } from './helpers/windLawReference';
import { windWorld } from './helpers/windWorld';

// HOST-AUDIT HA18 (lane elites): Nalati's wind elite in a room, from its product, flown by its old law (DiverBrain's
// wind pattern) and by the same law as a lent brain (test/helpers/windLawReference.ts), tick for tick through a storm's
// fight: every body, Qyran's row, the streams, the player and every word said; the brain's world saved mid-fight and
// stood again plays on alike (test/helpers/windWorld.ts).
// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 wind: the room\'s wind elite flown by its brain tells, stoops and grounds as the old law does, saved mid-tell', async () => {
  // he grounds at tick 630
  const story = await windWorld(rows => () => windReference(rows), {}, false, { stop: 740 });
  expect(story.tells).toBeGreaterThan(0);
  expect(story.grounded).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
  console.info(JSON.stringify({ story: 'elites wind world', ...story }));
}, 300_000);
