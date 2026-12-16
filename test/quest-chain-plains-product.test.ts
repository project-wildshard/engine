import { expect, test } from 'vitest';
import * as v from 'valibot';
import { driveQuestChain, openChainWorld, type ChainDrive } from '../src/test/game/questChain';
import { productChapterView } from '../src/shared/game/quest/tablePageParts';
import { plainsChainPilots } from './proof/plains/chainPilots';

// HOST-AUDIT HA19 (lane nal-quests): the plains zone's main chain (its chapter view's story, which the room's chapters
// run per player) driven on its product: talk, tame, carry, talk, to the quest's completion. It runs where a product is
// named (WS_PLAINS_CHAIN, a built folder or the engine's pinned out/nalati-grasslands); CI has none. With WS_QUESTS_OFF
// and WS_QUESTS_ON (the zone built with `quests` off and on), both drive the same legs to the same records, tick for tick.
const Carried = v.object({ home: v.object({ x: v.number(), z: v.number() }), goals: v.array(v.object({ x: v.number(), z: v.number() })) });
async function drive(directory: string): Promise<ChainDrive> {
  const { live, product } = await openChainWorld(directory);
  try {
    const carried = v.parse(Carried, (await productChapterView(product))?.carried);
    return await driveQuestChain(live, product, { pilots: plainsChainPilots(carried) });
  } finally { live.dispose(); }
}
const ON = process.env['WS_QUESTS_ON'], OFF = process.env['WS_QUESTS_OFF'], BUILT = process.env['WS_PLAINS_CHAIN'];

test.skipIf(BUILT === undefined)('HA19 chain, plains: every planned leg raises its flag and the chapter completes', { timeout: 60_000 }, async () => {
  const run = await drive(BUILT ?? '');
  expect(run.legs.map(leg => `${leg.step}/${leg.kind}:${leg.flag}`)).toEqual(['start/talk:talked:elder', 'tame/tame:tamed:horse', 'kokpar/carry:won:kokpar', 'home/talk:told:tulpar']);
  expect(run.records.every(row => row.flags.includes(row.leg.flag))).toBe(true);
  expect(run.complete).toBe(true);
  console.info(JSON.stringify({ legs: run.records.map(row => `${row.leg.step}/${row.leg.kind}@${String(row.tick)}`) }));
});

test.skipIf(ON === undefined || OFF === undefined)('HA19 chain, plains: quests off and on run the chain tick for tick', { timeout: 60_000 }, async () => {
  const off = await drive(OFF ?? ''), on = await drive(ON ?? '');
  expect(on.legs).toEqual(off.legs);
  expect(on.records).toEqual(off.records);
  expect(on.complete).toBe(true);
});
