import { expect, test } from 'vitest';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import type { SimHost } from '@wildshard/engine/sim';
import { pouncerReference, type PouncerRows } from './helpers/pouncerLawReference';
import { pouncerWorld } from './helpers/pouncerWorld';

// HOST-AUDIT HA18 (lane elites-2): Nalati's Aqbars in a room, from its product, run by his old kernel (StalkerBrain's
// pouncer) and by the same law as a lent brain (test/helpers/pouncerLawReference.ts), tick for tick: every body, his
// row, the streams, the player and every word said; the brain's world saved mid-fight and stood again plays on alike
// (test/helpers/pouncerWorld.ts).
const reference = (wrap: (program: BrainProgram) => BrainProgram = program => program) => (rows: PouncerRows) => (host: SimHost) =>
  wrap(pouncerReference(rows, (x, z) => host.groundHeightAt(x, z)));

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 pouncer: his swipes, phase two and a ledge retreat, saved mid-fight and stood again', async () => {
  const story = await pouncerWorld(reference(), 'swipe', {}, false, { stop: 660 });
  expect(story.swipes).toBeGreaterThan(0);
  expect(story.phase2).toBe(true);
  expect(story.perched).toBe(true);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);
