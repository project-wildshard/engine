import { expect, test } from 'vitest';
import { driveQuestChain, openChainWorld } from '../src/test/game/questChain';

// HOST-AUDIT HA19 (lane dw-quests-2): a zone's whole main chain on its built product, every leg the driver plans from the
// product's rows, to the quest's completion. It runs where a build is named (WS_QUEST_CHAIN_COMPLETE, a built folder or a
// pinned product, e.g. the engine's out/driftwood-isle); CI has none. Pine's day and night halves are their own tests.
const BUILT = process.env['WS_QUEST_CHAIN_COMPLETE'];

test.skipIf(BUILT === undefined)('HA19 chain: every planned leg raises its flag and the quest completes', { timeout: 60_000 }, async () => {
  const { live, product } = await openChainWorld(BUILT ?? '');
  try {
    const drive = await driveQuestChain(live, product);
    const steps = [...new Set(drive.records.map(row => row.leg.step))];
    expect(steps.slice(0, 1)).toEqual(['start']);
    expect(drive.records.filter(row => row.leg.kind !== 'acquire').every(row => row.flags.includes(row.leg.flag))).toBe(true);
    expect(drive.records.at(-1)?.complete).toBe(true);
    expect(drive.complete).toBe(true);
    console.info(JSON.stringify({ ticks: drive.records.at(-1)?.tick, legs: drive.records.map(row => `${row.leg.step}/${row.leg.kind}:${row.leg.target}@${String(row.tick)}`) }));
  } finally { live.dispose(); }
});
