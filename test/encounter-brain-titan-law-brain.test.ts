import { expect, test } from 'vitest';
import { brainSide, compare, play, side } from './helpers/titanLawSides';

// HOST-AUDIT HA18 (lane titan): the brain side plays the old fight line for line (test/helpers/titanLawSides.ts).

test('HA18 titan: the brain side plays the old fight line for line, saved and restored in phase II and III alike', () => {
  const unbroken = play(side(11), {}), brain = play(brainSide(11), {}), all = brain.join('\n');
  expect(brain.length).toBeGreaterThan(7000);
  expect(['fight 2', 'spawn r2', 'contact spear', 'contact chain', 'contact fire', 'throw', 'open-arena.tell'].filter(part => !all.includes(part))).toEqual([]);
  compare(unbroken, brain);
  compare(unbroken, play(brainSide(11), { saveAt: 5500 }));
  compare(unbroken, play(brainSide(11), { saveAt: 6700 }));
}, 300_000);
