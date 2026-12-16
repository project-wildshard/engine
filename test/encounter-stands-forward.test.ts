import { expect, test } from 'vitest';
import { standsPlay } from './helpers/standsWorld';

// HOST-AUDIT HA18 (lane enc-home, format 0.120): the pinned Nalati with its fights stood from its encounters' stands
// (helpers/standsWorld.ts). Three plays, one a file: beside the sections' world tick for tick
// (encounter-stands-world), the sections' save stood under the stands (encounter-stands-forward) and the stands' save
// stood under the sections (encounter-stands-back), each playing on alike.
test('HA18 stands: the sections\' save stands under the stands and plays on alike', async () => {
  expect(await standsPlay('forward')).toBe(15);
}, 30_000);
