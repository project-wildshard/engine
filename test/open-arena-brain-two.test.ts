import { expect, test } from 'vitest';
import { BOT, pilot, side, titanData, toTheReward } from './fixtures/titanRoom';

// HOST-AUDIT HA18: the Storm Titan's room with a second player standing in the ring (split from open-arena-brain-room).
// Lane f114-tail: the herds beyond the ring hold still (`side`'s `still`), which halves a tick: CI ran this file 72 s.
test('HA18 titan room: two players, one fighting and one standing in the ring, to the win and each taking the reward', async () => {
  const data = await titanData(), brain = await side(data, undefined, true, true), a: string[] = [];
  try {
    const held = { blade: false };
    pilot(brain, 0, a, held); toTheReward(brain, a, 0, held);
    const takes = a.filter(row => row.startsWith('taken ')).map(row => row.slice(row.lastIndexOf(' items') + 6));
    expect(takes).toEqual([`${BOT}:naizagai,${BOT}:sky-marked-saddle`, '', expect.stringMatching(/:naizagai,.+:sky-marked-saddle$/)]);
    expect(a.at(-1)).toMatch(/"rewardTaken":true/);
    // the whole fight with the second player in it: every phase, the riders, to the win
    const fight = a.filter(row => row.startsWith('fight ') && row.includes(`/${BOT}@`));
    expect([...new Set(fight.map(row => row.split(' ')[3]))]).toEqual(['ph0', 'ph1', 'ph2']);
    expect(fight.some(row => / fight ph1 /.test(row) && / r[-\d]/.test(row))).toBe(true);
    expect(a.find(row => row.startsWith('fallen '))).toMatch(/^fallen \d+ victory /);
  } finally { brain.live.dispose(); }
}, 600_000);
