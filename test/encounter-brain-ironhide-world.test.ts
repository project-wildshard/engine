import { test } from 'vitest';
import { loadScaledMs } from './fixtures/loadBudget';
import { IRONHIDE_ROWS, ironhideLaw } from './helpers/scriptEliteLaws';
import { playBoth } from './helpers/scriptEliteWorld';

// HOST-AUDIT HA18 (lane pine-elites): Old Ironhide's law as an in-step encounter brain (the TS reference) plays Pine's
// own fight tick for tick in a room of the pinned Pine Hollow: he wanders his lair (Pine's own draws), then circles the
// lead, charges and squeals; a save of Pine's room mid-fight and one of the brain's both stand under the brain. Pine
// r39 (`elites` on) ships no guest: its own room runs its `pine.elites` brain.
const law = { rows: IRONHIDE_ROWS, program: (params: Readonly<Record<string, number>>) =>
  ironhideLaw({ lairX: params['lairX'] ?? 0, lairZ: params['lairZ'] ?? 0, lairRadius: params['lairRadius'] ?? 0, awareRadius: params['awareRadius'] ?? 0 }) };

test('Ironhide: the brain plays the shipped fight, and both saves stand under it', async () => {
  await playBoth({ id: 'ironhide', offset: 6, ticks: 900, saves: [300, 600], stood: 200, blows: 2, modes: [2, 3] }, law);
}, loadScaledMs(120_000));

test('Ironhide: his wander draws as shipped, saved mid-wander', async () => {
  await playBoth({ id: 'ironhide', offset: 120, ticks: 900, saves: [450], stood: 150, blows: 0 }, law);
}, loadScaledMs(120_000));
