import { expect, test } from 'vitest';
import { driveQuestChain, openChainWorld } from '../src/test/game/questChain';

// HOST-AUDIT HA19 (lane quest-chain): a zone's main chain on its built product, the day's legs (the start's talk to the
// den's lantern). It runs where a build is named (WS_QUEST_CHAIN, a built folder, e.g. Pine's out/pine-hollow); CI has
// none. The night's legs are quest-chain-night-product.test.ts.
const BUILT = process.env['WS_QUEST_CHAIN'];

test.skipIf(BUILT === undefined)('HA19 chain: the day\'s legs complete, each step in the table\'s order', { timeout: 60_000 }, async () => {
  const { live, product } = await openChainWorld(BUILT ?? '');
  try {
    const drive = await driveQuestChain(live, product, { until: 'den' });
    const steps = [...new Set(drive.records.map(row => row.leg.step))];
    expect(steps).toEqual(['start', 'pond', 'ridge', 'zip', 'den']);
    expect(drive.records.every(row => row.flags.includes(row.leg.flag))).toBe(true);
    expect(drive.records.at(-1)?.current, 'the den done, the stag is next').toBe('stag');
  } finally { live.dispose(); }
});
