import { test } from 'vitest';
import { loadScaledMs } from './fixtures/loadBudget';
import { GHOST_ROWS, ghostLaw } from './helpers/scriptEliteLaws';
import { playBoth } from './helpers/scriptEliteWorld';

// HOST-AUDIT HA18 (lane pine-elites): the Ghost Stag's law as an in-step encounter brain (the TS reference) plays
// Pine's own fight tick for tick in a room of the pinned Pine Hollow: the lead keeps after him, he flees, fades, comes
// back around the lead (Pine's draws and ground) and fades again; saves of both rooms stand under the brain. Pine r39
// (`elites` on) ships no guest: its own room runs its `pine.elites` brain.
const law = { rows: GHOST_ROWS, program: (params: Readonly<Record<string, number>>) => ghostLaw({ lairX: params['lairX'] ?? 0, lairZ: params['lairZ'] ?? 0,
  lairRadius: params['lairRadius'] ?? 0, awareRadius: params['awareRadius'] ?? 0, bound: params['bound'] ?? 0, leashRadius: params['leashRadius'] ?? 0 }) };

test('Ghost Stag: the brain plays the shipped fight, and both saves stand under it', async () => {
  await playBoth({ id: 'ghost-stag', offset: 8, ticks: 900, saves: [300, 600], stood: 200, blows: 0, modes: [2, 3, 4], chase: 30 }, law);
}, loadScaledMs(120_000));
