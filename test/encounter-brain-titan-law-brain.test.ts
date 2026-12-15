import { expect, test } from 'vitest';
import { brainSide, compare, play, side } from './helpers/titanLawSides';

// HOST-AUDIT HA18 (lane titan): the brain side plays the old fight line for line (test/helpers/titanLawSides.ts).
// Its saved-and-restored runs are their own files (-save-2, -save-3): the three plays in one file ran 68 s on CI, over
// the 60 s per-file budget (J193, lane f114).

test('HA18 titan: the brain side plays the old fight line for line', () => {
  const unbroken = play(side(11), {}), brain = play(brainSide(11), {}), all = brain.join('\n');
  expect(brain.length).toBeGreaterThan(7000);
  expect(['fight 2', 'spawn r2', 'contact spear', 'contact chain', 'contact fire', 'throw', 'open-arena.tell'].filter(part => !all.includes(part))).toEqual([]);
  compare(unbroken, brain);
}, 300_000);
