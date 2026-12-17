import { test } from 'vitest';
import { loadScaledMs } from './fixtures/loadBudget';
import { pineElitesLaw } from './helpers/scriptElitesFold';
import { PINE_ELITE_PLAYS } from './helpers/scriptElitePlays';
import { playBoth } from './helpers/scriptEliteWorld';

// HOST-AUDIT HA18 (lane pine-elites-3): the AS twin. The law as Pine writes it (behaviour/pineElites.as, all four laws
// in one module, test/helpers/scriptElitesFold.ts), compiled over the pinned Pine's own params and lent in its brain's
// place, plays Pine's own fight tick for tick in a room of the pinned Pine Hollow: circle and charges. A save of Pine's
// room and one of the law's both stand under it. Pine r39 (`elites` on) ships no guest: its own room runs its
// `pine.elites` brain. Its TS reference holds the same play (-world.test.ts).
test('Ironhide\'s AS law (the pine.elites fold) plays the shipped fight, and both saves stand under it', async () => {
  await playBoth(PINE_ELITE_PLAYS.ironhide, await pineElitesLaw('ironhide'));
}, loadScaledMs(120_000));
test('Ironhide: his AS law wanders as shipped, its draws the shipped stream; saved mid-wander', async () => {
  await playBoth(PINE_ELITE_PLAYS.ironhideWander, await pineElitesLaw('ironhide'));
}, loadScaledMs(120_000));
