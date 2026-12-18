import { expect, test } from 'vitest';
import { standsPlay } from './helpers/standsWorld';
import { patrolPageMoved } from './helpers/patrolPageMoved';

// HOST-AUDIT HA18 (lane nalati-r4): the pinned Nalati with its night and elites stood from its patrol's page plays beside
// the plan rows' world tick for tick, and each world's save stands under the other and plays on alike.
test('HA18 patrol page: the page\'s world plays the plan rows\' tick for tick', async () => {
  expect(await standsPlay('beside', 'nalati-grasslands', patrolPageMoved)).toBe(30);
}, 30_000);

test('HA18 patrol page: each world\'s save stands under the other and plays on alike', async () => {
  expect(await standsPlay('forward', 'nalati-grasslands', patrolPageMoved)).toBe(15);
  expect(await standsPlay('back', 'nalati-grasslands', patrolPageMoved)).toBe(15);
}, 30_000);
