import { expect, test } from 'vitest';
import { driveQuestChain, openChainWorld, type ChainDrive } from '../src/test/game/questChain';

// HOST-AUDIT HA19 (lane quest-chain): the same zone built with `quests` off (WS_QUESTS_OFF) and on (WS_QUESTS_ON), driven
// on the same chain: the legs plan the same, run in the same order, and every leg leaves the quest where the other build
// left it on the same tick. The day's legs; quest-chain-compare-night-product.test.ts drives to the end. CI has no builds.
const ON = process.env['WS_QUESTS_ON'], OFF = process.env['WS_QUESTS_OFF'];

async function drive(directory: string): Promise<ChainDrive> {
  const { live, product } = await openChainWorld(directory);
  try { return await driveQuestChain(live, product, { until: 'den' }); } finally { live.dispose(); }
}
test.skipIf(ON === undefined || OFF === undefined)('HA19 chain: quests off and on run the day\'s legs tick for tick', { timeout: 60_000 }, async () => {
  const off = await drive(OFF ?? ''), on = await drive(ON ?? '');
  expect(on.legs).toEqual(off.legs);
  expect(on.records).toEqual(off.records);
  expect(off.records.at(-1)?.current).toBe('stag');
});
