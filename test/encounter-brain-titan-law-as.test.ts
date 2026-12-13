import { expect, test } from 'vitest';
import { brainSide, compare, play, side, threshold, type Side } from './helpers/titanLawSides';

// HA18 (lane titan-9): the AS program against the TS reference, as the reference was held against the old fight: line
// for line, saved in phase II and III, the wipe and the threshold pilots, and deliberate breaks turning red.
const asSide = (seed: number, opts: { readonly breakContact?: boolean; readonly breakGround?: boolean } = {}): Side => brainSide(seed, { ...opts, as: true });

test('HA18 titan: the AS program plays the old fight line for line, saved and restored in phase II and III alike', () => {
  const unbroken = play(side(11), {}), brain = play(asSide(11), {});
  expect(brain.length).toBeGreaterThan(7000);
  compare(unbroken, brain);
  compare(unbroken, play(asSide(11), { saveAt: 5500 }));
  compare(unbroken, play(asSide(11), { saveAt: 6700 }));
}, 600_000);

test('HA18 titan: the AS program plays the wipe pilot alike', () => {
  compare(play(side(11), { wipe: true, seconds: 200 }), play(asSide(11), { wipe: true, seconds: 200 }));
}, 600_000);

test('HA18 titan: the AS program plays the threshold alike, saved and restored', () => {
  const law = threshold(side(11));
  compare(law, threshold(asSide(11)));
  compare(law, threshold(asSide(11), { saveAt: 200 }));
  compare(law, threshold(asSide(11), { saveAt: 340 }));
}, 600_000);

test('HA18 titan: deliberate breaks on the AS side turn the compares red', () => {
  const a = play(side(11), {}), b = play(asSide(11, { breakContact: true }), {});
  expect(a.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
  // the ground the law asks under the spear's point and a charging rider is the host's answer, not a guess
  const g = play(asSide(11, { breakGround: true }), {});
  expect(a.findIndex((line, i) => line !== g[i])).toBeGreaterThan(0);
  const law = threshold(side(11)), broken = asSide(11), tie = broken.tie;
  Object.assign(broken, { tie: (standing: boolean) => { tie(!standing); } });
  const t = threshold(broken);
  expect(law.findIndex((line, i) => line !== t[i])).toBeGreaterThan(0);
}, 600_000);
