// HOST-AUDIT HA17 (lane ha17): the player's trail on a native world's grass field stands from the page's own trail rows
// (look/post.json's painted grass `view`: `playerRadius` and `trail`), where the `riding.trample` host stood. A plan
// that still names the host keeps it; a save made under the host's step id restores into the declared trail.
// oxlint-disable-next-line import/no-nodejs-modules -- Real Rapier bytes.
import { readFileSync } from 'node:fs';
import { bindFlatTerrain } from '@wildshard/engine/test/terrain';
import { beforeEach, expect, test } from 'vitest';
import { createSimHost } from '../src/server/engine/sim';
import { restoreSimHost } from '../src/server/engine/sim/restore';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { snapshotSimHost } from '../src/shared/engine/sim/snapshot';
import { installTrampleTrail, TrampleField } from '../src/shared/game/systems/looks/trampleField';
import { declaredTrail, GRASS_TRAIL_STEP, installDeclaredTrail, standsDeclaredTrail } from '../src/server/game/shardfile/declaredTrailStep';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import paintedGrass from './fixtures/declared-trail/painted-grass-rows.json' with { type: 'json' };
import { SIM_LEVEL } from './fixtures/sim-level/level';

beforeEach(() => bindFlatTerrain({ heightAt: () => 0, waterLevel: () => -100,
  normalAt: () => [0, 1, 0], cabinMask: () => 0, pondMask: () => 0, streamAt: () => null }));

/** A shard's painted grass rows (a native world's), as its page reads them (playerRadius 0.55, trail 30 m/s, strength 1). */
const grassRows = (): unknown => paintedGrass;
function product(files: Readonly<Record<string, unknown>>, look?: unknown): ShardFolder {
  return { ...(look === undefined ? {} : { shardfile: { look } }), hasFile: (name: string) => Object.hasOwn(files, name),
    file: (name: string) => Promise.resolve(new TextEncoder().encode(JSON.stringify(files[name]))) } as unknown as ShardFolder;
}

test('HA17: the declared trail stands beside a roster whose plan names no riding.trample', () => {
  expect(standsDeclaredTrail(['riding.roster', 'riding.environment'])).toBe(true);
  expect(standsDeclaredTrail(['riding.roster', 'riding.trample', 'riding.environment'])).toBe(false);
  expect(standsDeclaredTrail(['held.arms'])).toBe(false);
});

test('HA17: the trail reads the page\'s own rows, and a page with no painted grass has none', async () => {
  await expect(declaredTrail(product({ 'look/post.json': { painted: { grass: { rows: grassRows() } } } })))
    .resolves.toEqual({ radius: 0.55, strength: 1, speedLimit: 30 });
  await expect(declaredTrail(product({ 'look/post.json': {} }))).resolves.toBeNull();
  await expect(declaredTrail(product({}))).resolves.toBeNull();
});

test('HA7 (ha7-4): the trail reads look.painted\'s rows when the look carries them, before look/post.json', async () => {
  const trail = { radius: 0.55, strength: 1, speedLimit: 30 };
  await expect(declaredTrail(product({}, { painted: { grass: { rows: grassRows() } } }))).resolves.toEqual(trail);
  await expect(declaredTrail(product({ 'look/post.json': {} }, { painted: { grass: { rows: grassRows() } } }))).resolves.toEqual(trail);
  await expect(declaredTrail(product({ 'look/post.json': { painted: { grass: { rows: grassRows() } } } }, { families: [] })))
    .resolves.toEqual(trail);
});

test('HA17: the declared trail flattens as the host did, and a save under the host\'s id restores into it', async () => {
  const rapier = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
  const level = { ...SIM_LEVEL, entities: [] }, rows = { radius: 0.55, strength: 1, speedLimit: 30 };
  const walk = (host: ReturnType<typeof createSimHost>, from: number, ticks: number): void => {
    const lead = [...host.players.values()][0];
    if (lead === undefined) throw new Error('Missing lead');
    for (let i = 0; i < ticks; i++) { lead.position.x = from + i * 0.05; lead.position.z = 3; host.step(); }
  };
  const old = createSimHost(level, { rapier }), oldMap = new TrampleField(), now = createSimHost(level, { rapier }), nowMap = new TrampleField();
  try {
    installTrampleTrail(old, oldMap, { id: 'nalati.trample', ...rows });
    installDeclaredTrail(now, nowMap, rows);
    expect(now.stepIds()).toContain(GRASS_TRAIL_STEP);
    walk(old, 0, 60); walk(now, 0, 60);
    expect(oldMap.snapshot().anyFlat).toBe(true);
    expect(nowMap.snapshot()).toEqual(oldMap.snapshot());
    const saved = snapshotSimHost(old), restoredMap = new TrampleField();
    const restored = restoreSimHost(level, { rapier }, saved, host => { installDeclaredTrail(host, restoredMap, rows, saved); });
    try {
      expect(restoredMap.snapshot()).toEqual(oldMap.snapshot());
      walk(old, 3, 40); walk(restored, 3, 40);
      expect(restoredMap.snapshot()).toEqual(oldMap.snapshot());
      expect(snapshotSimHost(restored).adapters.map(entry => entry.id)).toContain(GRASS_TRAIL_STEP);
    } finally { restored.dispose(); }
  } finally { old.dispose(); now.dispose(); }
});
