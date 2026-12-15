import { expect, test } from 'vitest';
import { brainSide, play, side } from './helpers/titanLawSides';

// HOST-AUDIT HA18 (lane titan): a break on the brain side turns the compare red (split from
// encounter-brain-titan-law-wipe.test.ts for the 60 s per-file budget, lane f114).

test('HA18 titan: a deliberate break on the brain side turns the compare red', () => {
  const a = play(side(11), {}), b = play(brainSide(11, { breakContact: true }), {});
  expect(a.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
}, 300_000);
