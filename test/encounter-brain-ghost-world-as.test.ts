import { test } from 'vitest';
import { loadScaledMs } from './fixtures/loadBudget';
import { pineElitesLaw } from './helpers/scriptElitesFold';
import { PINE_ELITE_PLAYS } from './helpers/scriptElitePlays';
import { playBoth } from './helpers/scriptEliteWorld';

// HOST-AUDIT HA18 (lane pine-elites-3): the AS twin. The law as Pine writes it (behaviour/pineElites.as, all four laws in
// one module, test/helpers/scriptElitesFold.ts), compiled over the pinned Pine's own params and lent in the guest's
// place, plays the guest tick for tick in a room of the pinned Pine Hollow: flee, fade and the comeback's draws and ground. A save of the guest's room (an old
// save) and one of the brain's both stand under it. Its TS reference holds the same play (-world.test.ts).
test('The Ghost Stag\'s AS law (the pine.elites fold) plays his guest, and both saves stand under it', async () => {
  await playBoth(PINE_ELITE_PLAYS.ghost, await pineElitesLaw('ghost-stag'));
}, loadScaledMs(120_000));
