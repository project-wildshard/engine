import { expect, test } from 'vitest';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import type { SimHost } from '@wildshard/engine/sim';
import { pouncerReference, type PouncerRows } from './helpers/pouncerLawReference';
import { pouncerWorld } from './helpers/pouncerWorld';

// HOST-AUDIT HA18 (lane elites-2): Nalati's Aqbars in a room, from its product, run by his old kernel (StalkerBrain's
// pouncer) and by the same law as a lent brain (test/helpers/pouncerLawReference.ts), tick for tick: every body, his
// row, the streams, the player and every word said; the brain's world saved mid-fight and stood again plays on alike
// (test/helpers/pouncerWorld.ts). One play a test (the J295 file budget); the breaks are their own file.
const reference = (wrap: (program: BrainProgram) => BrainProgram = program => program) => (rows: PouncerRows) => (host: SimHost) =>
  wrap(pouncerReference(rows, (x, z) => host.groundHeightAt(x, z)));

test('HA18 pouncer: Aqbars run by his brain tells and pounces as the old law does, saved mid-tell and stood again', async () => {
  const story = await pouncerWorld(reference(), 'pounce');
  expect(story.tells).toBeGreaterThan(1);
  expect(story.opened).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);

test('HA18 pouncer: his swipes, phase two and a ledge retreat, saved mid-fight and stood again', async () => {
  const story = await pouncerWorld(reference(), 'swipe');
  expect(story.swipes).toBeGreaterThan(0);
  expect(story.phase2).toBe(true);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);
