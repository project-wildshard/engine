import { expect, test } from 'vitest';
import type { Camp } from '@wildshard/format/population';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { emptyShardfile } from '../src/shared/host/author';
import { campedShard } from '../src/shared/game/shardfile/creatureCamps';
import { declaredBootSpawns } from '../src/server/game/riding/nativePopulation';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA15: a native roster adopts its declared placements by id. Once a shard gathers those rows into camps (a
// point per body, the id kept), the roster adopts the camps' points as it adopted the rows, and their camp group with them.
const stream = { version: 1 as const, state: 1, initial: 1, scrambledFork: false };
const boot = { roster: { layout: 'baked', adoption: [{ id: 'boar:2', stream, x: 0, z: 0, declared: true }, { id: 'boar:1', stream, x: 0, z: 0, declared: true }],
  centres: [], stream, wildStream: stream } };

function shard(): Shardfile {
  const source = emptyShardfile({ slug: 'roster-camp-fixture', name: 'Roster camp fixture', author: 'Test', seed: 7, revision: 1 });
  const native = SIM_LEVEL.entities[0]; if (native === undefined) throw new Error('Missing creature fixture');
  const variant = (id: string) => ({ id, label: id, rarity: 'common' as const, weight: 1, scale: [1, 1] as [number, number], hp: 40, mods: structuredClone(native.spec.mods) });
  // the roster takes only a species with a body layer; its contents are not read here
  source.rows.species = [{ id: 'boar', kind: 'boar', label: 'Boar', aggressive: false, lockable: true, dims: structuredClone(native.spec.dims),
    variants: [variant('base'), variant('grey')], body: {} } as unknown as Shardfile['rows']['species'][number]];
  source.creatures.population = { seed: 11, windup: { min: 0.05 } };
  const camp: Camp = { id: 'herd.0', species: 'boar', count: { min: 2, max: 2 }, brain: null, strike: null, area: { kind: 'disc', at: [0, 0], radius: 4 },
    points: [{ id: 'boar:1', at: [1, 0, 2], yaw: 0.5, variant: 'grey', scale: 1.1, seed: 0x80000000 }, { id: 'boar:2', at: [-3, 0, 1], yaw: 1, variant: 'base', scale: 1, seed: 0 }] };
  source.creatures.camps = [camp];
  return source;
}

test('HA15: the roster adopts a camp\'s points by id, as it adopted the rows', () => {
  const source = shard();
  expect(() => declaredBootSpawns(boot, source)).toThrow('Missing or repeated declared boot spawn boar:2');
  const adopted = declaredBootSpawns(boot, campedShard(source));
  expect([...adopted.keys()]).toEqual(['boar:2', 'boar:1']);
  expect(adopted.get('boar:1')).toEqual({ kind: 'boar', variant: 'grey', at: [1, 0, 2], yaw: 0.5, seed: 0.5, scale: 1.1 });
});

test('HA15: a row in some other group is still no plain placement', () => {
  const source = shard();
  source.creatures.camps = [];
  source.creatures.spawns = [{ id: 'boar:1', species: 'boar', variant: 'base', brain: null, strike: null, seed: 0, scale: 1, at: [0, 0, 0], yaw: 0, group: 'herd.0' },
    { id: 'boar:2', species: 'boar', variant: 'base', brain: null, strike: null, seed: 0, scale: 1, at: [0, 0, 0], yaw: 0 }];
  expect(() => declaredBootSpawns(boot, campedShard(source))).toThrow('Declared boot spawn boar:1 requires a body layer and only placement fields');
});
