import { expect, test } from 'vitest';
import { brainSide, compare, play, side } from './helpers/titanLawSides';

// HOST-AUDIT HA18 (lane titan): the wipe pilot on both sides, and a break on the brain side turning red.

test('HA18 titan: the wipe pilot (the riders ride and dissolve, the whirlwinds and the lanes strike) plays alike on both sides', () => {
  const law = play(side(11), { wipe: true, seconds: 200 }), all = law.join('\n');
  expect(['wiped', 'dissolve', 'contact wind', 'contact whirl'].filter(part => !all.includes(part))).toEqual([]);
  compare(law, play(brainSide(11), { wipe: true, seconds: 200 }));
}, 300_000);

test('HA18 titan: a deliberate break on the brain side turns the compare red', () => {
  const a = play(side(11), {}), b = play(brainSide(11, { breakContact: true }), {});
  expect(a.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
}, 300_000);
