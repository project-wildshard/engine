import { expect, test } from 'vitest';
import { brainSide, compare, play, side } from './helpers/titanLawSides';

// HOST-AUDIT HA18 (lane titan): the wipe pilot on both sides. The deliberate break is its own file (-break): the two in
// one file ran 70 s on CI, over the 60 s per-file budget (J193, lane f114).

test('HA18 titan: the wipe pilot (the riders ride and dissolve, the whirlwinds and the lanes strike) plays alike on both sides', () => {
  const law = play(side(11), { wipe: true, seconds: 200 }), all = law.join('\n');
  expect(['wiped', 'dissolve', 'contact wind', 'contact whirl'].filter(part => !all.includes(part))).toEqual([]);
  compare(law, play(brainSide(11), { wipe: true, seconds: 200 }));
}, 300_000);
