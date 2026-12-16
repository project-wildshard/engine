import { expect, test } from 'vitest';
import { standsPlay } from './helpers/standsWorld';

// HOST-AUDIT HA18 (lane enc-home, format 0.120): the pinned Pine with the Antler King's ground fight stood from his
// encounter's stand, beside the server/boss section's world tick for tick (helpers/standsWorld.ts). His fight itself, and
// the tick-900 save, are w3-ports.sh's on the built zone.
test('HA18 stands: Pine\'s King from his encounter plays server/boss\'s tick for tick', async () => {
  expect(await standsPlay('beside', 'pine-hollow')).toBe(30);
}, 30_000);
