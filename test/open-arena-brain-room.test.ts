import { expect, test } from 'vitest';
import { BOT, pilot, side, titanData, toTheReward } from './fixtures/titanRoom';

// HOST-AUDIT HA18 (lanes titan-5 to titan-11): the Storm Titan's room, its brain encounter fought to the win and the
// reward, alone and with a second player in the ring. The save and reopen is open-arena-brain-save.test.ts.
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

test('HA18 titan room: two players, one fighting and one standing in the ring, to the win and each taking the reward', async () => {
  const data = await titanData(), brain = await side(data, undefined, true), a: string[] = [];
  try {
    const held = { blade: false };
    pilot(brain, 6000, a, held); toTheReward(brain, a, 6000, held);
    const takes = a.filter(row => row.startsWith('taken ')).map(row => row.slice(row.lastIndexOf(' items') + 6));
    expect(takes).toEqual([`${BOT}:naizagai,${BOT}:sky-marked-saddle`, '', expect.stringMatching(/:naizagai,.+:sky-marked-saddle$/)]);
    expect(a.at(-1)).toMatch(/"rewardTaken":true/);
  } finally { brain.live.dispose(); }
}, 600_000);
