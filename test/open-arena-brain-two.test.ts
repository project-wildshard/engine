import { expect, test } from 'vitest';
import { BOT, pilot, side, titanData, toTheReward } from './fixtures/titanRoom';

// HOST-AUDIT HA18: the Storm Titan's room with a second player standing in the ring (split from open-arena-brain-room).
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
