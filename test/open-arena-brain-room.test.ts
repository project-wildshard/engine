import { expect, test } from 'vitest';
import { pilot, side, titanData, toTheReward } from './fixtures/titanRoom';

// HOST-AUDIT HA18 (lanes titan-5 to titan-11): the Storm Titan's room, its brain encounter fought to the win and the
// reward. The second player is open-arena-brain-two.test.ts; the saves are open-arena-brain-save*.test.ts.
test('HA18 titan room: the brain encounter to the win and the reward, the page hearing its words', async () => {
  const data = await titanData(), brain = await side(data), a: string[] = [];
  try {
    const held = { blade: false };
    pilot(brain, 6000, a, held); toTheReward(brain, a, 6000, held);
    expect(a.filter(row => / fight ph[12] /.test(row)).length).toBeGreaterThan(0);
    expect(a.find(row => row.startsWith('taken '))).toMatch(/items.+naizagai/);
    expect(a.at(-1)).toMatch(/"defeated":true,"rewardTaken":true/);
    for (const word of ['open-arena.look(1,', 'open-arena.whirl(', 'open-arena.cells(']) expect(a.some(row => row.includes(word))).toBe(true);
  } finally { brain.live.dispose(); }
}, 600_000);
