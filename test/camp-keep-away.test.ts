// oxlint-disable-next-line import/no-nodejs-modules -- The declared simulation runs the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Camp } from '@wildshard/format/population';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { emptyShardfile } from '../src/shared/host/author';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { createShardfileSim, prepareShardfileSimRestore } from '../src/server/game/shard/simulation';
import { snapshotSimHost } from '../src/shared/engine/sim/snapshot';
import { campKeepAway } from '../src/server/game/shardfile/campKeepAway';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA15: a camp's `keepAway` (one zone's old hares, seated out of a viewer's sight, never in a walker's path):
// a calm body no player sees, nearer a player than `near`, moves to a free named place no player sees, at least `near`
// from every player and within `far`. A body in view stays.
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));

function shard(keepAway: object | undefined): Shardfile {
  const source = emptyShardfile({ slug: 'keep-fixture', name: 'Keep fixture', author: 'Test', seed: 7, revision: 1 });
  const native = SIM_LEVEL.entities[0]; if (native === undefined) throw new Error('Missing creature fixture');
  source.rows.species = [{ id: 'hare', kind: 'boar', label: 'Hare', aggressive: false, lockable: true, dims: structuredClone(native.spec.dims),
    variants: [{ id: 'base', label: 'base', rarity: 'common', weight: 1, scale: [1, 1], hp: 1, mods: structuredClone(native.spec.mods) }] }];
  source.creatures.population = { seed: 11, windup: { min: 0.4 } };
  // the player stands at the origin facing -z: ahead (z -20) is seen, behind (z 20) is not
  const camp = { id: 'meadow', species: 'hare', count: { min: 2, max: 2 }, brain: null, strike: null, area: { kind: 'disc', at: [0, 0], radius: 120 },
    points: [{ at: [0, 0, -20], id: 'meadow.ahead' }, { at: [0, 0, 20], id: 'meadow.behind' }],
    ...(keepAway === undefined ? {} : { keepAway }) } as Camp;
  source.creatures.camps = [camp];
  return source;
}
const KEEP = { near: 40, far: 95, places: [[0, 0, 30], [0, 0, 70], [80, 0, 0], [0, 0, -50]] };
const at = (sim: { readonly host: ReturnType<typeof createShardfileSim>['host'] }, id: string): [number, number] => {
  const body = sim.host.entities.get(id); if (body === undefined) throw new Error(`Missing ${id}`);
  return [Math.round(body.position.x), Math.round(body.position.z)];
};

test('HA15: keep-away reads whole or refuses', () => {
  const camp = shard(KEEP).creatures.camps?.[0]; if (camp === undefined) throw new Error('Missing camp');
  expect(campKeepAway(camp)).toEqual(KEEP);
  expect(campKeepAway({ ...camp, keepAway: undefined } as unknown as Camp)).toBeNull();
  expect(() => campKeepAway({ ...camp, keepAway: { ...KEEP, far: 10 } } as unknown as Camp)).toThrow(/keepAway/u);
  expect(() => campKeepAway({ ...camp, keepAway: { ...KEEP, places: [] } } as unknown as Camp)).toThrow(/keepAway/u);
});

test('HA15: an unseen body near a player moves to a free unseen place; a seen one stays', () => {
  const plain = createShardfileSim(shard(undefined), new Map(), { rapier }), kept = createShardfileSim(shard(KEEP), new Map(), { rapier });
  try {
    for (let i = 0; i < 130; i++) { plain.host.step(); kept.host.step(); }
    expect(at(plain, 'meadow.behind')).toEqual([0, 20]);
    expect(at(kept, 'meadow.ahead'), 'seen: it stays').toEqual([0, -20]);
    // (0, 30) is within `near`, and (0, -50) is ahead in view: only (0, 70) and (80, 0) are open
    expect([[0, 70], [80, 0]]).toContainEqual(at(kept, 'meadow.behind'));
  } finally { plain.dispose(); kept.dispose(); }
});

test('HA15: a restored room keeps away exactly as the first', () => {
  const source = shard(KEEP), first = createShardfileSim(source, new Map(), { rapier }), resumed = prepareShardfileSimRestore(source, new Map(), { rapier });
  try {
    for (let i = 0; i < 30; i++) first.host.step();
    resumed.restore(snapshotSimHost(first.host));
    for (let i = 0; i < 100; i++) { first.host.step(); resumed.host.step(); }
    expect(at(resumed, 'meadow.behind')).toEqual(at(first, 'meadow.behind'));
    expect(resumed.host.entities.get('meadow.behind')?.snapshot()).toEqual(first.host.entities.get('meadow.behind')?.snapshot());
  } finally { first.dispose(); resumed.host.dispose(); }
});
