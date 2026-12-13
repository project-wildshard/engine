import { expect, test } from 'vitest';
import type { OpenArenaFightSnapshot } from '../src/shared/game/boss/openArenaFight';
import { packTitan, titanLawBrain, titanLawState, titanTieView, unpackTitan } from './helpers/titanLawBrain';
import { DATA, arenaRow, brainSide, compare, play, side, threshold } from './helpers/titanLawSides';

// HOST-AUDIT HA18 (lane titan): the Storm Titan's law compare on the old side, the law's packed state and the threshold
// pilot on both sides. The sides are test/helpers/titanLawSides.ts; the brain and AS compares are the sibling files.

test('HA18 titan: the pilot reaches every part of the old fight, and the same seed plays it again', () => {
  const a = play(side(11), {}), all = a.join('\n');
  const parts = ['fight 1', 'fight 2', 'spawn r0', 'fell r0', 'contact spear', 'contact chain', 'contact fire', 'throw', 'steed', 'raise', 'trample', 'open-arena.tell', 'HIS HEART IS OPEN', 'the dome breaks'];
  expect(parts.filter(part => !all.includes(part))).toEqual([]);
  compare(a, play(side(11), {}));
}, 120_000);

test('HA18 titan: a fight saved and restored mid-fight plays on as the unbroken one', () => {
  // two riders still riding (phase II), and the grass burning (phase III)
  const unbroken = play(side(11), {});
  compare(unbroken, play(side(11), { saveAt: 5500 }));
  compare(unbroken, play(side(11), { saveAt: 6700 }));
}, 120_000);

test('HA18 titan: a deliberate break turns the compare red', () => {
  const a = play(side(11), {}), b = play(side(11, { breakContact: true }), {});
  expect(a.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
}, 120_000);

test('HA18 titan: the law\'s state packs into the brain\'s memory and back, mid-fight (phase II and III)', () => {
  const brain = titanLawBrain(DATA, arenaRow.geometry);
  for (const at of [5500, 6700]) {
    const s = side(11), held = s.saveLoad;
    let packed = 0;
    Object.assign(s, { saveLoad: () => {
      const law = titanLawState(JSON.parse(JSON.stringify(s.snapshot?.())) as OpenArenaFightSnapshot), memory = packTitan(brain, law);
      expect(memory).toHaveLength(brain.memory.length);
      expect(memory.every(Number.isFinite)).toBe(true);
      expect(unpackTitan(brain, memory)).toEqual(law);
      packed++; held();
    } });
    play(s, { saveAt: at, seconds: at / 60 + 30 });
    expect(packed).toBe(1);
  }
}, 120_000);

test('HA18 titan: the threshold (the tie press and the boundary\'s answer) plays alike on both sides, saved and restored', () => {
  const law = threshold(side(11)), all = law.join('\n');
  // every tie line, every prompt label, both disarms, the wall's hold and hurt, the clear's sky and records
  const parts = [...DATA.tieLines.map(line => `toast ${line}`), ...[DATA.lines.tie, DATA.lines.tieOnFoot, DATA.lines.tieQuiet].map(label => `${label} ;`),
    'arm ;', 'disarm', 'hold', 'contact wall', 'sky', 'kill', 'feat', `${titanTieView(DATA)}(2)`];
  expect(parts.filter(part => !all.includes(part))).toEqual([]);
  compare(law, threshold(side(11), { saveAt: 200 }));
  compare(law, threshold(brainSide(11)));
  // tied and armed; then mid-fight, on foot at the wall
  compare(law, threshold(brainSide(11), { saveAt: 200 }));
  compare(law, threshold(brainSide(11), { saveAt: 340 }));
}, 120_000);

test('HA18 titan: a deliberate break of the threshold on the brain side turns it red', () => {
  const law = threshold(side(11)), broken = brainSide(11), tie = broken.tie;
  Object.assign(broken, { tie: (standing: boolean) => { tie(!standing); } });
  const b = threshold(broken);
  expect(law.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
}, 120_000);
