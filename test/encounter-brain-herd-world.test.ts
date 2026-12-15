import { expect, test } from 'vitest';
import { herdReference } from './helpers/herdLawReference';
import { counted, herdWorld } from './helpers/herdWorld';

// HOST-AUDIT HA18 (lane elites-4): Nalati's argymaq in a room, from its product, run by his old projection and by the
// same law as a lent brain (test/helpers/herdLawReference.ts), tick for tick: every body (his herd too), his row, the
// streams, the player and every word said; the brain's world saved mid-fight and stood again plays on alike
// (test/helpers/herdWorld.ts). One play a test (the J295 file budget); the old save and the breaks are -world-saves.
test('HA18 herd: argymaq run by his brain displays and charges as the old projection does, saved mid-lane', async () => {
  const story = await herdWorld(() => herdReference(), 'display');
  expect(story.lanes).toBeGreaterThan(0);
  expect(story.signatures).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);

test('HA18 herd: his phase two leads the herd off, saved mid-run, then he is beaten', async () => {
  const seen = { leads: 0 };
  const story = await herdWorld(() => counted(herdReference(), seen), 'beaten');
  expect(story.phase2).toBe(true);
  expect(seen.leads).toBeGreaterThan(0);
  expect(story.beaten).toBe(true);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);
