// oxlint-disable-next-line import/no-nodejs-modules -- The declared simulation runs the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { SCRIPT_EVENTS, SCRIPT_READS } from '@wildshard/format/scriptAbiIds';
import { emptyShardfile } from '../src/shared/host/author';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { createShardfileSim } from '../src/server/game/shard/simulation';
import { decisionRuntime } from '../src/server/game/shardfile/decisions';
import { hostWeatherShare } from '../src/server/game/weather/wire';

// HOST-AUDIT HA18/HA20 (format 0.96.0): the four world reads a decision row may name, and the three senses events it may hear.
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));

test('the ABI names the world reads and the senses events at the format\'s ids', () => {
  expect([SCRIPT_READS.worldLight, SCRIPT_READS.waterLevel, SCRIPT_READS.weatherShare, SCRIPT_READS.night]).toEqual([27, 28, 29, 30]);
  expect([SCRIPT_EVENTS['senses.noticed'], SCRIPT_EVENTS['senses.seen'], SCRIPT_EVENTS['senses.lost']]).toEqual([21, 22, 23]);
});

test('a host with no clock, sky or water reads full light, day, no weather and no water', () => {
  const sim = createShardfileSim(emptyShardfile({ slug: 'world-reads', name: 'World reads', author: 'Test', seed: 3, revision: 1 }), new Map(), { rapier });
  try {
    const world = decisionRuntime(sim.host).world;
    expect(world?.light({ x: 0, y: 0, z: 0 })).toBe(1);
    expect(world?.night()).toBe(false);
    expect(world?.waterLevel()).toBe(0);
    expect(world?.weatherShare('storm')).toBe(0);
    expect(hostWeatherShare(sim.host, 'storm')).toBe(0);
  } finally { sim.dispose(); }
});
