import { expect, test } from 'vitest';
import { driveQuestChain, openChainWorld } from '../src/test/game/questChain';

// HOST-AUDIT HA19 (lane quest-chain): a zone's main chain on its built product, to its end: the day's legs again (placed,
// a few hundred ticks), then the night's: the guide followed after dark, the fight won with a scripted weapon, the dawn
// watched. WS_QUEST_CHAIN names the built folder; CI has none.
const BUILT = process.env['WS_QUEST_CHAIN'];

test.skipIf(BUILT === undefined)('HA19 chain: the night\'s legs complete the chain', { timeout: 60_000 }, async () => {
  const { live, product } = await openChainWorld(BUILT ?? '');
  try {
    const drive = await driveQuestChain(live, product);
    const night = drive.records.filter(row => ['stag', 'king', 'dawn'].includes(row.leg.step)).map(row => `${row.leg.kind} ${row.leg.flag}`);
    expect(night).toEqual(['follow followed:stag', 'fight dead:king', 'clock seen:dawn']);
    expect(drive.complete).toBe(true);
    expect(drive.records.at(-1)?.current).toBeNull();
  } finally { live.dispose(); }
});
