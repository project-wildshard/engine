import { expect, test } from 'vitest';
import { loadScaledMs } from './fixtures/loadBudget';
import { BLACKPAW_ROWS, blackpawLaw, type BlackpawParams } from './helpers/scriptEliteLaws';
import { playBoth } from './helpers/scriptEliteWorld';

// HOST-AUDIT HA18 (lane pine-elites): Old Blackpaw's law as an in-step encounter brain (the TS reference) plays Pine's
// own fight tick for tick in a room of the pinned Pine Hollow: the lead stands at his den, he bursts out, roars,
// charges and swipes; a save of Pine's room mid-fight and one of the brain's both stand under the brain. Pine r39
// (`elites` on) ships no guest: its own room runs its `pine.elites` brain.
const law = (skew = 0) => ({ rows: BLACKPAW_ROWS, program: (params: Readonly<Record<string, number>>) => {
  const p: BlackpawParams = { mouthX: params['mouthX'] ?? 0, mouthZ: params['mouthZ'] ?? 0, burstX: (params['burstX'] ?? 0) + skew, burstZ: params['burstZ'] ?? 0 };
  return blackpawLaw(p);
} });
const play = { id: 'blackpaw', offset: 3, ticks: 900, saves: [300, 600], stood: 200, blows: 5, modes: [3, 4, 6] } as const;

test('Blackpaw: the brain plays the shipped fight, and both saves stand under it', async () => {
  await playBoth(play, law());
}, loadScaledMs(120_000));

test('Blackpaw: a burst a nanometre off goes red', async () => {
  await expect(playBoth({ ...play, ticks: 300, saves: [] }, law(1e-9))).rejects.toThrow(/blackpaw tick/u);
}, loadScaledMs(120_000));
