import { expect, test } from 'vitest';
import { standsPlay } from './helpers/standsWorld';

// HOST-AUDIT HA18 (lane enc-home, format 0.120): the pinned Pine's save (server/boss's world) stood under the King's
// stand, playing on alike: an encounter's stand is never in the decision contract (decisions.ts), so a save made before
// a zone moved its fight host onto the row stands after (helpers/standsWorld.ts).
test('HA18 stands: Pine\'s save from server/boss stands under the King\'s stand and plays on alike', async () => {
  expect(await standsPlay('forward', 'pine-hollow')).toBe(15);
}, 30_000);
