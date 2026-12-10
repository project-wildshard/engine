// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is a shipped binary.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseRows } from '@wildshard/format/rows';
import type { Camp } from '@wildshard/format/population';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { Vector3 } from 'three';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { emptyShardfile } from '../src/shared/host/author';
import { createShardfileSim, prepareShardfileSimRestore } from '../src/server/game/shard/simulation';
import { snapshotSimHost } from '../src/shared/engine/sim/snapshot';
import { campedShard, campStreamOf } from '../src/shared/game/shardfile/creatureCamps';

// HOST-AUDIT Wave 2: a camp's own ai stream (format 0.110 `camps[].stream`). A camp saying `own` gives its bodies' brains a
// stream of its own (seeded from the room's seed and the camp id, saved in one adapter), so adding it moves no draw of the
// shared `ai` stream; a camp saying nothing (or `shared`) draws as before.
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
const HUNT = { hp: 10, sightRange: 18, sightRangeGraze: 12, sightCone: 1, hearStill: 2, hearCrouch: 4, hearWalk: 8, hearSprint: 16,
  noticeRate: 0.5, forgetRate: 0.2, alertAt: 0.3, boltAt: 1, freezeMin: 1, freezeMax: 2, relaxAfter: 3, panicDist: 5,
  runSpeed: 8, trotSpeed: 3, fleeMinTime: 1, fleeUntil: 40, fleeUntilMax: 50, fleeMaxTime: 8, lookBack: 2,
  waryTime: 0, waryBoost: 1, herdAlertRadius: 0, herdBoltDelayMin: 0, herdBoltDelayMax: 0, impactSpook: 0, impactAlert: 0,
  zig: { every: 0.27, stepsMin: 2, stepsMax: 4, spreadMin: -0.7, spreadMax: 0.7, steer: 0.2 } };

/** One authored hunt body near the player, and (with `stream` given, `null` for a camp without the field) a far camp of three. */
function shard(stream: 'own' | 'shared' | null | undefined): Shardfile {
  const base = emptyShardfile({ slug: 'stream', name: 'Stream', author: 'Test', revision: 1, seed: 7 });
  const rows = parseRows({ weather: [], days: [], compendiums: [], loot: [], looks: [], strikes: [], species: [{
    id: 'fixture.creature', kind: 'fixture.label', label: 'Fixture', aggressive: false, lockable: true,
    dims: { bodyY: 0.3, bodyHalfLen: 0.2, bodyRadius: 0.2, headRadius: 0.1, legLen: 0.2, feet: [], halfWidth: 0.15 },
    variants: [{ id: 'plain', label: 'Plain', rarity: 'common', weight: 1, scale: [1, 1], hp: 10,
      mods: { speed: 1, chargeDist: 1, damageTaken: 1, chargeDamage: 0, relentless: false } }],
    temperament: { brain: 'hunt', reaction: 'passive', leash: 500, assist: 0, home: { speed: 1, stop: 0 }, tuning: HUNT },
    senses: { notice: 9 },
  }] });
  const camp = { id: 'fixture.meadow', species: 'fixture.creature', count: { min: 3, max: 3 }, brain: null, strike: null,
    area: { kind: 'disc', at: [150, 150], radius: 20 }, ...(stream === null || stream === undefined ? {} : { stream }) } as Camp;
  return { ...base, spawn: { x: 0, y: 0, z: 0, yaw: 0 }, rows, creatures: { brains: [], groups: [], ...(stream === undefined ? {} : { camps: [camp] }),
    spawns: [{ id: 'fixture.lone', species: 'fixture.creature', variant: 'plain', brain: null, strike: null, at: [0, 0, 3] as [number, number, number], seed: 9, scale: 1, yaw: 0 }] } };
}

/** The lone body's path (to a millimetre) after a hit bolts it, and the stream names the room holds. */
function walk(source: Shardfile, steps = 600): { path: string[]; streams: string[] } {
  const sim = createShardfileSim(campedShard(source), new Map(), { rapier });
  try {
    const body = sim.host.entities.get('fixture.lone'); if (body === undefined) throw new Error('Missing body');
    const player = sim.host.nearestPlayer(body.position);
    sim.host.combat.hit({ source: player.health, sourceTags: player.health.tags, target: body.combatActor(), amount: 1, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
    const path: string[] = [];
    for (let i = 0; i < steps; i++) { sim.host.step(); if (i % 10 === 9) path.push(`${body.position.x.toFixed(3)},${body.position.z.toFixed(3)}`); }
    return { path, streams: snapshotSimHost(sim.host).adapters.map(row => row.id) };
  } finally { sim.dispose(); }
}

test('a camp body draws from its camp\'s own stream only when the camp says own', () => {
  const camped = (stream: 'own' | 'shared' | null): Shardfile => campedShard(shard(stream));
  expect(campStreamOf(camped('own'), 'fixture.meadow.1')).toBe('fixture.meadow');
  expect(campStreamOf(camped('shared'), 'fixture.meadow.1')).toBeNull();
  expect(campStreamOf(camped(null), 'fixture.meadow.1'), 'no field: the shared stream').toBeNull();
  expect(campStreamOf(camped('own'), 'fixture.lone'), 'an authored row').toBeNull();
});

test('an own-stream camp moves no draw of the shared stream; a camp without the field draws as it did', () => {
  const alone = walk(shard(undefined)), own = walk(shard('own')), plain = walk(shard(null)), shared = walk(shard('shared'));
  expect(alone.path.length).toBe(60);
  expect(new Set(alone.path).size, 'the body runs').toBeGreaterThan(10);
  expect(plain.path, 'a shared camp moves the lone body\'s draws').not.toEqual(alone.path);
  expect(own.path, 'the lone body runs as with no camp').toEqual(alone.path);
  expect(own.streams).toContain('camps.streams');
  expect(shared.path, 'shared is the default').toEqual(plain.path);
  expect(plain.streams, 'a camp without the field has no stream of its own').not.toContain('camps.streams');
});

test('a restored room resumes an own-stream camp exactly', () => {
  const source = campedShard(shard('own'));
  const first = createShardfileSim(source, new Map(), { rapier }), resumed = prepareShardfileSimRestore(source, new Map(), { rapier });
  try {
    const hit = (sim: { readonly host: typeof first.host }): void => {
      for (const id of ['fixture.lone', 'fixture.meadow.1']) {
        const body = sim.host.entities.get(id); if (body === undefined) throw new Error(`Missing ${id}`);
        const player = sim.host.nearestPlayer(body.position);
        sim.host.combat.hit({ source: player.health, sourceTags: player.health.tags, target: body.combatActor(), amount: 1, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
      }
    };
    hit(first);
    for (let i = 0; i < 90; i++) first.host.step();
    resumed.restore(snapshotSimHost(first.host));
    const sim = resumed;
    for (let i = 0; i < 240; i++) { first.host.step(); sim.host.step(); }
    for (const id of ['fixture.lone', 'fixture.meadow.1', 'fixture.meadow.2', 'fixture.meadow.3']) {
      const a = first.host.entities.get(id)?.position, b = sim.host.entities.get(id)?.position;
      expect(b?.toArray(), id).toEqual(a?.toArray());
    }
    expect(snapshotSimHost(sim.host).adapters).toEqual(snapshotSimHost(first.host).adapters);
    expect(sim.host.rng.snapshot()).toEqual(first.host.rng.snapshot());
  } finally { first.dispose(); resumed.host.dispose(); }
});

test('a room keeps its camps\' own streams in one saved adapter, made with the first; a room with none saves as before', () => {
  const adapters = (stream: 'own' | null): string[] => {
    const sim = createShardfileSim(campedShard(shard(stream)), new Map(), { rapier });
    try { for (let i = 0; i < 10; i++) sim.host.step(); return snapshotSimHost(sim.host).adapters.map(row => row.id); } finally { sim.dispose(); }
  };
  expect(adapters('own')).toContain('camps.streams');
  expect(adapters(null)).not.toContain('camps.streams');
  const sim = createShardfileSim(campedShard(shard('own')), new Map(), { rapier });
  try {
    const saved = snapshotSimHost(sim.host).adapters.find(row => row.id === 'camps.streams');
    expect(saved?.state).toEqual([['fixture.meadow', expect.anything()]]);
    expect(sim.host.rng.snapshot().streams.map(row => row.name), 'the named streams are as ever').not.toContain('camp:fixture.meadow');
  } finally { sim.dispose(); }
});
