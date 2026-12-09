// HOST-AUDIT HA29 (G26 with G21): the native start reads `world/waypoints`' start post. The format's `ha29-spawn-posts`
// repair writes that post from `world/spawn` (and each encounter's respawn as its retry post), so on every pinned product
// the start the engine reads after the repair is the spawn it read before, and each retry post stands where the
// encounter's own respawn does: a shard that rebuilds onto posts starts and retries where it did.
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's sections.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { FORMAT_MIGRATIONS } from '@wildshard/format/formatMigrations';
import { sectionWaypoints } from '../src/shared/game/shardfile/waypoints';
import { builtFolder } from '../src/test/game/builtFolder';

interface PinRow { readonly slug: string }
interface Spawn { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }
interface EncounterRow { readonly id: string; readonly respawn?: { readonly at: readonly [number, number, number]; readonly yaw: number } }
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const repair = FORMAT_MIGRATIONS.find(step => step.id === 'ha29-spawn-posts');
const READS = ['world/spawn', 'combat/encounters', 'world/waypoints', 'world/tags'] as const;
/** One turn about zero: the same facing. */
const facing = (yaw: number): number => yaw - Math.PI * 2 * Math.round(yaw / (Math.PI * 2));

test('a repaired product starts and retries where it did (HA29)', () => {
  expect(repair).toBeDefined();
  const pins = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards, checked: string[] = [];
  for (const pin of pins) {
    const folder = builtFolder(pin.slug), all = new Map<string, unknown>();
    if (!existsSync(join(folder, 'sections'))) continue;
    for (const name of READS) { const path = join(folder, 'sections', `${name}.json`); if (existsSync(path)) all.set(name, read(path)); }
    const spawn = (all.get('world/spawn') as { spawn?: Spawn } | undefined)?.spawn;
    if (spawn === undefined) continue;
    const shard = { index: read(join(folder, 'shard.json')) as Record<string, unknown>, sections: all, mounts: new Map<string, unknown>() };
    if (repair?.repairs?.(shard) === true) repair.apply(shard);
    const places = sectionWaypoints(spawn, all), start = places.start();
    expect([start.x, start.y, start.z], pin.slug).toEqual([spawn.x, spawn.y, spawn.z]);
    expect(start.yaw, pin.slug).toBeCloseTo(facing(spawn.yaw), 9);
    for (const row of (all.get('combat/encounters') as { encounters?: readonly EncounterRow[] } | undefined)?.encounters ?? []) {
      if (row.respawn === undefined) continue;
      const post = places.encounterRespawn(row.id)?.pose;
      expect(post, `${pin.slug} ${row.id}`).toBeDefined();
      expect([post?.x, post?.y, post?.z], `${pin.slug} ${row.id}`).toEqual([...row.respawn.at]);
    }
    checked.push(pin.slug);
  }
  expect(checked.length).toBeGreaterThan(0);
});
