import { expect, test } from 'vitest';
import { standsPlay } from './helpers/standsWorld';

// HOST-AUDIT HA18 (lane enc-home, format 0.120): the pinned Nalati with its fights stood from its encounters' stands
// (helpers/standsWorld.ts). Three plays, one a file: beside the sections' world tick for tick
// (encounter-stands-world), the sections' save stood under the stands (encounter-stands-forward) and the stands' save
// stood under the sections (encounter-stands-back), each playing on alike.
test('HA18 stands: Nalati\'s fights from their encounters play the sections\' tick for tick', async () => {
  expect(await standsPlay('beside')).toBe(30);
}, 30_000);
