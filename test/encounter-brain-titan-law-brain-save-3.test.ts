import { test } from 'vitest';
import { brainSide, compare, play, side } from './helpers/titanLawSides';

// HOST-AUDIT HA18 (lane titan): the brain side saved at tick 6700 (phase III) and restored plays the old fight line for
// line (split from encounter-brain-titan-law-brain.test.ts for the 60 s per-file budget, lane f114).

test('HA18 titan: the brain side saved and restored in phase III plays the old fight line for line', () => {
  compare(play(side(11), {}), play(brainSide(11), { saveAt: 6700 }));
}, 300_000);
