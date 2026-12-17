import { test } from 'vitest';
import { loadScaledMs } from './fixtures/loadBudget';
import { BULL_ROWS, bullLaw } from './helpers/scriptEliteLaws';
import { playBoth } from './helpers/scriptEliteWorld';
import { PINE_ELITE_PLAYS } from './helpers/scriptElitePlays';

// HOST-AUDIT HA18 (lane pine-elites-2): the Imperial Bull's law as an in-step encounter brain (the TS reference), lent
// to all three of his bodies, plays Pine's own fight tick for tick in a room of the pinned Pine Hollow, as w3-ports'
// rivals play does: at dusk, the lead 3 m off and a blow on him every second, he bugles, calls his two rivals, who rise
// around the lead and fight; a save of Pine's room mid-fight and one of the brain's both stand under the brain. Pine
// r39 (`elites` on) ships no guest: its own room runs its `pine.elites` brain.
const law = { rows: BULL_ROWS, program: (params: Readonly<Record<string, number>>) => bullLaw({ lairX: params['lairX'] ?? 0, lairZ: params['lairZ'] ?? 0,
  lairRadius: params['lairRadius'] ?? 0, awareRadius: params['awareRadius'] ?? 0, main: params['main'] ?? 0, rival0: params['rival0'] ?? 0, bound: params['bound'] ?? 0 }) };

test('Imperial Bull: the brain plays the shipped fight and his rivals, and both saves stand under it', async () => {
  await playBoth(PINE_ELITE_PLAYS.bull, law);
}, loadScaledMs(120_000));
