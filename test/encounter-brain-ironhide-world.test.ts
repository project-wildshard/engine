import { test } from 'vitest';
import { loadScaledMs } from './fixtures/loadBudget';
import { IRONHIDE_ROWS, ironhideLaw } from './helpers/scriptEliteLaws';
import { playBoth } from './helpers/scriptEliteWorld';

// HOST-AUDIT HA18 (lane pine-elites): Old Ironhide's law as an in-step encounter brain (the TS reference) plays his guest
// tick for tick in a room of the pinned Pine Hollow: he wanders his lair (his guest's own draws), then circles the lead,
// charges and squeals; a save of the guest's room mid-fight and one of the brain's both stand under the brain.
const law = { rows: IRONHIDE_ROWS, program: (params: Readonly<Record<string, number>>) =>
  ironhideLaw({ lairX: params['lairX'] ?? 0, lairZ: params['lairZ'] ?? 0, lairRadius: params['lairRadius'] ?? 0, awareRadius: params['awareRadius'] ?? 0 }) };

test('Ironhide: the brain plays his guest, and both saves stand under it', async () => {
  await playBoth({ id: 'ironhide', offset: 6, ticks: 900, saves: [300, 600], stood: 200, blows: 2, modes: [2, 3] }, law);
}, loadScaledMs(120_000));

test('Ironhide: his wander draws as his guest drew, saved mid-wander', async () => {
  await playBoth({ id: 'ironhide', offset: 120, ticks: 900, saves: [450], stood: 150, blows: 0 }, law);
}, loadScaledMs(120_000));
