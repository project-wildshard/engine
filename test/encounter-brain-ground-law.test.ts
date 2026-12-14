import { expect, test } from 'vitest';
import { compare, lendReference, play } from './helpers/groundLawSides';

// HOST-AUDIT HA18 (lane pine-boss-2): Pine's Antler King on the old ground host, the pilot's reach, and a break of the
// brain side turning the compare red. The sides are test/helpers/groundLawSides.ts; the brain's compare is the sibling
// encounter-brain-ground-law-brain.test.ts.

test('HA18 pine: the old ground fight plays the pilot through every part to the win, and again alike', async () => {
  const a = await play(), all = a.join('\n');
  const parts = ['intro 0', 'fight 0', 'beat 1', 'fight 1', 'fight 2', 'victory 2', 'dormant 2', 'roaming.lane(0', 'roaming.lane(1', 'roaming.lane(2', 'roaming.ring(',
    'roaming.hazard(', 'roaming.add(1', 'roaming.add(0', 'roaming.tell(', 'roaming.tell.off(', 'roaming.burst(', 'roaming.struck(', 'roaming.room(', 'roaming.roar(',
    // the player struck by his sweep (24), the roots (20), a lantern (9) and a thrall's charge (14)
    'hp76', 'hp80', 'hp91', 'hp86'];
  expect(parts.filter(part => !all.includes(part))).toEqual([]);
  compare(a, await play());
}, 120_000);

test('HA18 pine: a deliberate break of the brain side (its lane runs half as fast again) turns the compare red', async () => {
  const old = await play({ ticks: 2600 }), back = lendReference({ breakLane: true });
  try {
    const b = await play({ ticks: 2600 });
    expect(old.findIndex((line, i) => line !== b[i])).toBeGreaterThan(0);
  } finally { back(); }
}, 120_000);
