import { expect, test } from 'vitest';
import { howlerReference, type HowlerRows } from './helpers/howlerLawReference';
import { howlerWorld } from './helpers/howlerWorld';

// HOST-AUDIT HA18 (lane elites-3): Nalati's Kokbori in a room, from its product, run by her old kernel (StalkerBrain's
// howler) and by the same law as a lent brain (test/helpers/howlerLawReference.ts), tick for tick: every body (her pack
// too), her row, the streams, the player and every word said; the brain's world saved mid-fight and stood again plays on
// alike (test/helpers/howlerWorld.ts). One play a test (the J295 file budget); the leash and the breaks are -world-saves.
const reference = (rows: HowlerRows) => () => howlerReference(rows);

test('HA18 howler: Kokbori run by her brain howls as the old law does, saved mid-howl and stood again', async () => {
  const story = await howlerWorld(reference, 'howl');
  expect(story.howls).toBeGreaterThan(1);
  expect(story.closed).toBeGreaterThan(0);
  expect(story.broken).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);

test('HA18 howler: her phase two, the pack regrouped, her hunt and bites, saved mid-fight and stood again', async () => {
  const story = await howlerWorld(reference, 'hunt');
  expect(story.regrouped).toBe(1);
  expect(story.bites).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);
