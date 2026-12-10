// oxlint-disable-next-line import/no-nodejs-modules -- The declared simulation runs the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import type { Camp } from '@wildshard/format/population';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { emptyShardfile } from '../src/shared/host/author';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { createShardfileSim } from '../src/server/game/shard/simulation';
import { campOf, campSpawnRows, campedShard, campMoves } from '../src/shared/game/shardfile/creatureCamps';
import { countedShard } from '../src/server/game/shardfile/declaredSpawnCount';
import { spawnAbsent, spawnWorldHolds, type SpawnWorld } from '../src/server/game/shardfile/declaredSpawnWhen';
import { ScenePageIndex } from '../src/shared/game/shardfile/scenePages';
import { installCampShelter } from '../src/server/game/shardfile/campShelter';
import { UNDER_FIELD } from '../src/server/game/shardfile/campBurrow';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA15 (G8): camps stand as spawn rows, seeded, in their area; HA15's spawn conditions; HA12/HA13's page index.
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
type Spawn = Shardfile['creatures']['spawns'][number];

function shard(camps: Camp[], spawns: Partial<Spawn>[] = [], slots?: number): Shardfile {
  const source = emptyShardfile({ slug: 'camp-fixture', name: 'Camp fixture', author: 'Test', seed: 7, revision: 1 });
  const native = SIM_LEVEL.entities[0]; if (native === undefined) throw new Error('Missing creature fixture');
  const variant = (id: string) => ({ id, label: id, rarity: 'common' as const, weight: 1, scale: [1, 1] as [number, number], hp: 40, mods: structuredClone(native.spec.mods) });
  source.rows.species = [{ id: 'wolf', kind: 'boar', label: 'Wolf', aggressive: false, lockable: true, dims: structuredClone(native.spec.dims),
    variants: [variant('base'), variant('grey'), variant('white')] }];
  source.creatures.spawns = spawns.map((row, index) => ({ id: `wolf:${String(index + 1)}`, species: 'wolf', variant: 'base', brain: null, strike: null,
    seed: index + 1, scale: 1, at: [4, 0, 6], yaw: 0, ...row }));
  source.creatures.population = { seed: 11, windup: { min: 0.4 }, ...(slots === undefined ? {} : { slots }) };
  source.creatures.camps = camps;
  return source;
}
const camp = (row: Partial<Camp> & Pick<Camp, 'id' | 'area'>): Camp => ({ species: 'wolf', count: { min: 3, max: 3 }, brain: null, strike: null, ...row });

test('HA15: a camp stands a seeded count of bodies inside its disc or ring, the same every time', () => {
  const source = shard([camp({ id: 'den', area: { kind: 'disc', at: [10, -5], radius: 4 }, count: { min: 2, max: 5 } }),
    camp({ id: 'ring', area: { kind: 'ring', at: [0, 0], inner: 6, outer: 8 }, elevation: 2 })]);
  const { rows } = campSpawnRows(source, undefined), again = campSpawnRows(source, undefined).rows;
  expect(again).toEqual(rows);
  const den = rows.filter(row => row.id.startsWith('den.')), ring = rows.filter(row => row.id.startsWith('ring.'));
  expect(den.length).toBeGreaterThanOrEqual(2); expect(den.length).toBeLessThanOrEqual(5);
  expect(den.map(row => row.id)).toEqual(den.map((_, i) => `den.${String(i + 1)}`));
  for (const row of den) expect(Math.hypot(row.at[0] - 10, row.at[2] + 5)).toBeLessThanOrEqual(4);
  expect(ring).toHaveLength(3);
  for (const row of ring) { const r = Math.hypot(row.at[0], row.at[2]); expect(r).toBeGreaterThanOrEqual(6); expect(r).toBeLessThanOrEqual(8); expect(row.at[1]).toBe(2); }
  expect(new Set(rows.map(row => row.seed)).size, 'each body its own seed').toBe(rows.length);
  // a camp's own seed moves its layout; the population's seed moves one that names none
  const seeded = campSpawnRows(shard([camp({ id: 'den', area: { kind: 'disc', at: [10, -5], radius: 4 }, seed: 99 })]), undefined).rows;
  expect(seeded.map(row => row.at)).not.toEqual(campSpawnRows(shard([camp({ id: 'den', area: { kind: 'disc', at: [10, -5], radius: 4 } })]), undefined).rows.map(row => row.at));
});

test('HA15: variants, a sure rare roll, the slots cap, leash, respawn and when go on each body', () => {
  const rare = campSpawnRows(shard([camp({ id: 'den', area: { kind: 'disc', at: [0, 0], radius: 3 }, rare: [{ variant: 'white', chance: 1 }] })]), undefined).rows;
  expect(rare.map(row => row.variant)).toEqual(['white', 'white', 'white']);
  const picked = campSpawnRows(shard([camp({ id: 'den', area: { kind: 'disc', at: [0, 0], radius: 3 }, variants: ['grey'] })]), undefined).rows;
  expect(picked.map(row => row.variant)).toEqual(['grey', 'grey', 'grey']);
  const plain = campSpawnRows(shard([camp({ id: 'den', area: { kind: 'disc', at: [0, 0], radius: 3 } })]), undefined).rows;
  expect(plain.map(row => row.variant), "the species' first variant").toEqual(['base', 'base', 'base']);
  const capped = campSpawnRows(shard([camp({ id: 'a', area: { kind: 'disc', at: [0, 0], radius: 3 } }), camp({ id: 'b', area: { kind: 'disc', at: [9, 0], radius: 3 } })], [], 4), undefined).rows;
  expect(capped.map(row => row.id)).toEqual(['a.1', 'a.2', 'a.3', 'b.1']);
  const leash = { radius: 20, mode: 'reset' as const };
  const [row] = campSpawnRows(shard([camp({ id: 'den', area: { kind: 'disc', at: [0, 0], radius: 3 }, count: { min: 1, max: 1 }, leash, when: { night: true },
    respawn: { after: 30, scope: 'body', spread: 5, away: 12 }, tags: [] })]), undefined).rows;
  expect(row).toMatchObject({ leash, when: { night: true }, respawn: 30, respawnWhen: { spread: 5, away: 12 } });
  expect(() => campSpawnRows(shard([camp({ id: 'wolf', area: { kind: 'disc', at: [0, 0], radius: 3 } })], [{ id: 'wolf.1' }]), undefined)).toThrow(/shares a spawn row/u);
});

test('HA15: a volume camp stands inside its declared world/tags volume', () => {
  const tags = { tags: [{ id: 'den', meaning: 'a den' }], volumes: [{ id: 'hollow', tags: ['den'], shape: { kind: 'box', at: [20, 1, 20], half: [2, 1, 3], yaw: 0.5 } }] };
  const { rows } = campSpawnRows(shard([camp({ id: 'den', area: { kind: 'volume', volume: 'hollow' }, count: { min: 6, max: 6 } })]), tags);
  const cos = Math.cos(0.5), sin = Math.sin(0.5);
  for (const row of rows) {
    const dx = row.at[0] - 20, dz = row.at[2] - 20;
    expect(Math.abs(dx * cos - dz * sin)).toBeLessThanOrEqual(2.0001); expect(Math.abs(dx * sin + dz * cos)).toBeLessThanOrEqual(3.0001);
    expect(row.at[1]).toBe(1);
  }
  expect(() => campSpawnRows(shard([camp({ id: 'den', area: { kind: 'volume', volume: 'missing' } })]), tags)).toThrow(/undeclared volume/u);
});

test('HA15: the sim stands a camp\'s bodies, and the counted shard keeps them and their camp', () => {
  const source = shard([camp({ id: 'den', area: { kind: 'disc', at: [8, 8], radius: 3 }, moves: ['walk', 'burrow'] })], [{}]);
  const counted = countedShard(source);
  // a camp's bodies stand before the authored rows, as a roster stood its population before its scripted bodies
  expect(counted.creatures.spawns.map(row => row.id)).toEqual(['den.1', 'den.2', 'den.3', 'wolf:1']);
  expect(countedShard(counted), 'counting twice stands nothing twice').toBe(counted);
  expect(campedShard(campedShard(source))).toBe(campedShard(source));
  expect(campOf(counted, 'den.2')?.camp.id).toBe('den'); expect(campOf(counted, 'wolf:1')).toBeUndefined();
  expect(campMoves(counted, 'den.1')).toEqual(['walk', 'burrow']); expect(campMoves(counted, 'wolf:1')).toEqual(['walk']);
  const sim = createShardfileSim(source, new Map(), { rapier });
  try {
    for (const id of ['den.1', 'den.2', 'den.3']) { const body = sim.host.entities.get(id); expect(body?.alive).toBe(true); expect(body === undefined ? true : spawnAbsent(body)).toBe(false); }
  } finally { sim.dispose(); }
});

test('HA15: the new spawn conditions read the world phase, weather bands, water, cover, height and quest flags', () => {
  const state = { phase: 'day', night: false, rain: 0, depth: 0, covered: false, flags: new Set<string>() };
  const world: SpawnWorld = { phase: () => state.phase, night: () => state.night, channel: id => id === 'rain' ? state.rain : 0, depth: () => state.depth,
    covered: () => state.covered, flag: id => state.flags.has(id) };
  const row = { id: 'x', at: [0, 12, 0] } as unknown as Spawn;
  const holds = (when: NonNullable<Spawn['when']>): boolean => spawnWorldHolds(when, row, world);
  expect(holds({})).toBe(true);
  expect(holds({ night: true })).toBe(false); state.night = true; expect(holds({ night: true })).toBe(true); expect(holds({ night: false })).toBe(false);
  expect(holds({ phase: ['dusk', 'night'] })).toBe(false); state.phase = 'dusk'; expect(holds({ phase: ['dusk', 'night'] })).toBe(true);
  expect(holds({ weather: [{ channel: 'rain', min: 0.5 }] })).toBe(false); state.rain = 0.7; expect(holds({ weather: [{ channel: 'rain', min: 0.5, max: 0.8 }] })).toBe(true);
  expect(holds({ water: { min: 1 } })).toBe(false); state.depth = 2; expect(holds({ water: { min: 1, max: 3 } })).toBe(true);
  expect(holds({ indoor: true })).toBe(false); expect(holds({ indoor: false })).toBe(true); state.covered = true; expect(holds({ indoor: true })).toBe(true);
  expect(holds({ height: { min: 10, max: 20 } })).toBe(true); expect(holds({ height: { max: 5 } })).toBe(false);
  expect(holds({ flags: { set: ['gate.open'] } })).toBe(false); state.flags.add('gate.open');
  expect(holds({ flags: { set: ['gate.open'], clear: ['boss.dead'] } })).toBe(true); state.flags.add('boss.dead');
  expect(holds({ flags: { clear: ['boss.dead'] } })).toBe(false);
});

test('HA12/HA13: the page index answers page, layer, cover, interior weather, exits, backdrops, colliders and shadows', () => {
  const pages = new ScenePageIndex({
    layers: [{ id: 'surface', floor: { min: -10, max: 100 } }, { id: 'deep', floor: { min: -200, max: -10 }, hides: ['surface'], sky: 'hidden' }],
    pages: [
      { id: 'field', kind: 'ground', layer: 'surface', box: { min: [-250, -10, -250], max: [250, 100, 250] }, collide: true, scenes: ['field.rocks'],
        shadows: [{ tags: ['tree'], cast: true, receive: false }, { tags: ['tree', 'rock'], cast: false, receive: true }] },
      { id: 'hut', kind: 'interior', layer: 'surface', box: { min: [0, 0, 0], max: [10, 5, 10] }, collide: true,
        interior: { light: { colour: 0xffeecc, intensity: 1, sun: false }, look: 'warm', weather: { mute: ['rain'] },
          exits: [{ id: 'door', at: [5, 0, 0.5], to: 'field', arrive: [5, 0, -2], by: 'fade' }] } },
      { id: 'porch', kind: 'ground', layer: 'surface', box: { min: [-20, 0, -20], max: [-10, 5, -10] }, indoor: true, collide: false, scenes: ['porch.roof'] },
      { id: 'peaks', kind: 'backdrop', distance: { min: 500, max: 20000 }, model: 'far.peaks', collide: false, scenes: ['far.peaks'] },
    ],
  });
  expect(pages.declared).toBe(true);
  expect(pages.pageAt(5, 1, 5)?.id, 'the smallest page that holds the point').toBe('hut');
  expect(pages.pageAt(100, 1, 100)?.id).toBe('field');
  expect(pages.layerAt(-50)?.id).toBe('deep'); expect(pages.hiddenBy('deep')).toEqual({ layers: ['surface'], sky: true });
  expect([pages.covered(5, 1, 5), pages.covered(-15, 1, -15), pages.covered(100, 1, 100)]).toEqual([true, true, false]);
  const mute = pages.weatherMuteAt(5, 1, 5); expect([mute('rain'), mute('wind')]).toEqual([true, false]);
  expect(pages.weatherMuteAt(100, 1, 100)('rain')).toBe(false);
  expect(pages.exitNear(5, 0, 1, 1)?.to).toBe('field'); expect(pages.exitNear(9, 0, 9, 1)).toBeUndefined();
  expect(pages.backdrops().map(page => page.id)).toEqual(['peaks']);
  expect([...pages.uncollidedScenes()].sort()).toEqual(['far.peaks', 'porch.roof']);
  expect(pages.shadowFor('field', ['rock'])).toMatchObject({ cast: false, receive: true });
  expect(pages.shadowFor('field', ['tree', 'rock'])).toMatchObject({ cast: true, receive: false });
  expect(new ScenePageIndex(undefined).covered(0, 0, 0)).toBe(false);
});

test('HD40: creature strikes wind up for at least the population\'s least wind-up', () => {
  const source = shard([]);
  source.rows.strikes = [{ id: 'quick', windup: 0.1 }, { id: 'slow', windup: 0.9 }] as unknown as Shardfile['rows']['strikes'];
  expect(campedShard(source).rows.strikes.map(row => row.windup)).toEqual([0.4, 0.9]);
  expect(source.rows.strikes[0]?.windup, 'the authored rows are untouched').toBe(0.1);
  delete source.creatures.population;
  const plain = { ...source, creatures: { ...source.creatures } };
  expect(campedShard(plain)).toBe(plain);
});

const leashSim = (leash: NonNullable<Spawn['leash']>) => createShardfileSim(shard([], [{ leash, at: [4, 0, 6] }]), new Map(), { rapier });
const wolf = (sim: ReturnType<typeof leashSim>) => { const b = sim.host.entities.get('wolf:1'); if (b === undefined) throw new Error('Missing wolf'); return b; };

test('HA15: a reset leash stands a body home at full health once it strays past its radius', () => {
  const sim = leashSim({ radius: 5, mode: 'reset' });
  try {
    const b = wolf(sim); sim.host.step();
    b.place(20, 6, 0, 0); b.hp = b.maxHp / 2; sim.host.step();
    expect(Math.hypot(b.position.x - 4, b.position.z - 6)).toBeLessThan(1);
    expect(b.hp).toBe(b.maxHp);
  } finally { sim.dispose(); }
});

test('HA15: a return leash walks the body home and mends it there', () => {
  const sim = leashSim({ radius: 5, mode: 'return', mend: 0.5 });
  try {
    const b = wolf(sim); sim.host.step();
    b.place(14, 6, 0, 0); b.hp = 10; sim.host.step();
    const away = Math.hypot(b.position.x - 4, b.position.z - 6);
    for (let i = 0; i < 30; i++) sim.host.step();
    expect(Math.hypot(b.position.x - 4, b.position.z - 6)).toBeLessThan(away);
    for (let i = 0; i < 60 * 8; i++) sim.host.step();
    expect(Math.hypot(b.position.x - 4, b.position.z - 6)).toBeLessThan(2);
    expect(b.hp).toBeCloseTo(Math.min(b.maxHp, 10 + 0.5 * b.maxHp));
  } finally { sim.dispose(); }
});

test('HA15: a guard leash holds the body and takes a share of each blow', () => {
  const sim = leashSim({ radius: 5, mode: 'guard', guard: { damageTaken: 0.25 } });
  try {
    const b = wolf(sim); sim.host.step();
    const lead = [...sim.host.players.values()][0]; if (lead === undefined) throw new Error('Missing lead');
    lead.position.set(60, lead.position.y, 60);
    b.place(14, 6, 0, 0); sim.host.step();
    const before = b.hp;
    sim.host.combat.hit({ source: lead.health, sourceTags: ['actor.player', 'dmg.melee'], target: b.combatActor(), amount: 8, point: b.position.clone(), dir: new Vector3(0, 0, 1) });
    expect(before - b.hp).toBeCloseTo(2);
  } finally { sim.dispose(); }
});

test('HA15: the attack budget lets so many bodies strike one player at once, and frees a token after the strike', () => {
  const source = shard([], [{}, {}, {}]);
  source.creatures.population = { windup: { min: 0.2 }, budget: { attackers: 2, kinds: [{ kind: 'melee', attackers: 2 }] } };
  const sim = createShardfileSim(source, new Map(), { rapier });
  try {
    const ask = (id: string): unknown => sim.host.events.ask('ai.claim', sim.host.entities.get(id) as object);
    expect([ask('wolf:1'), ask('wolf:2'), ask('wolf:3')]).toEqual([true, true, false]);
    expect(ask('wolf:1'), 'a holder keeps its own').toBe(true);
    for (let i = 0; i < 60 * 2; i++) sim.host.step();
    expect(ask('wolf:3')).toBe(true);
  } finally { sim.dispose(); }
});

const respawnSim = (respawn: NonNullable<Camp['respawn']>, at: [number, number]) => createShardfileSim(shard([camp({ id: 'den', area: { kind: 'disc', at, radius: 1 }, respawn })]), new Map(), { rapier });
const fell = (sim: ReturnType<typeof respawnSim>, id: string): void => {
  const lead = [...sim.host.players.values()][0], body = sim.host.entities.get(id); if (lead === undefined || body === undefined) throw new Error('Missing fixture');
  sim.host.combat.hit({ source: lead.health, sourceTags: ['actor.player', 'dmg.melee'], target: body.combatActor(), amount: 10_000, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
};
const steps = (sim: ReturnType<typeof respawnSim>, n: number): void => { for (let i = 0; i < n; i++) sim.host.step(); };
const alive = (sim: ReturnType<typeof respawnSim>) => ['den.1', 'den.2', 'den.3'].map(id => sim.host.entities.get(id)?.alive);

test('HA15: a camp-scoped respawn stands its bodies together once all are down', () => {
  const sim = respawnSim({ after: 1, scope: 'camp' }, [150, 150]);
  try {
    fell(sim, 'den.1'); steps(sim, 150);
    expect(alive(sim), 'one down: it waits for its camp').toEqual([false, true, true]);
    fell(sim, 'den.2'); fell(sim, 'den.3'); steps(sim, 150);
    expect(alive(sim)).toEqual([true, true, true]);
  } finally { sim.dispose(); }
});

test('HA15: an unseen respawn waits while a player near it faces its spot', () => {
  const sim = respawnSim({ after: 1, scope: 'body', unseen: true }, [0, -12]);
  try {
    const lead = [...sim.host.players.values()][0]; if (lead === undefined) throw new Error('Missing player');
    const face = (yaw: number) => { lead.position.set(0, lead.position.y, 0); lead.yaw = yaw; };
    face(0); fell(sim, 'den.1');
    for (let i = 0; i < 150; i++) { face(0); sim.host.step(); }
    expect(alive(sim)[0], 'faced: it waits').toBe(false);
    for (let i = 0; i < 10; i++) { face(Math.PI); sim.host.step(); }
    expect(alive(sim)[0]).toBe(true);
  } finally { sim.dispose(); }
});

test('HA15: a body the budget refuses backs out to its ring and circles there', () => {
  const source = shard([], [{ at: [1, 0, 1] }, { at: [1, 0, -1] }]);
  source.creatures.population = { windup: { min: 0.2 }, budget: { attackers: 1, ring: { inner: 5, outer: 9 } } };
  const sim = createShardfileSim(source, new Map(), { rapier });
  try {
    const lead = [...sim.host.players.values()][0]; if (lead === undefined) throw new Error('Missing player');
    const ask = (id: string): unknown => sim.host.events.ask('ai.claim', sim.host.entities.get(id) as object);
    const far = () => { const b = sim.host.entities.get('wolf:2'); return b === undefined ? 0 : Math.hypot(b.position.x - lead.position.x, b.position.z - lead.position.z); };
    expect([ask('wolf:1'), ask('wolf:2')]).toEqual([true, false]);
    sim.host.step(); const before = far();
    for (let i = 0; i < 120; i++) { ask('wolf:2'); sim.host.step(); }
    expect(far(), 'backed out').toBeGreaterThan(before + 1);
  } finally { sim.dispose(); }
});

test('HA15: a camp rouses at most so many of its bodies at once, and the next once one falls', () => {
  const source = shard([camp({ id: 'den', area: { kind: 'disc', at: [3, 3], radius: 1 } })]);
  source.creatures.population = { seed: 11, windup: { min: 0.2 }, budget: { attackers: 9, rouse: 1 } };
  const sim = createShardfileSim(source, new Map(), { rapier });
  try {
    const ask = (id: string): unknown => sim.host.events.ask('ai.claim', sim.host.entities.get(id) as object);
    expect([ask('den.1'), ask('den.2'), ask('den.3')]).toEqual([true, false, false]);
    expect(ask('den.1'), 'the roused body keeps its rouse').toBe(true);
    fell(sim, 'den.1'); sim.host.step();
    expect([ask('den.2'), ask('den.3')]).toEqual([true, false]);
  } finally { sim.dispose(); }
});

test('HA15: a camp walks to its tagged shelter in its weather and is let go once it clears', () => {
  const den = camp({ id: 'den', area: { kind: 'disc', at: [0, 0], radius: 1 } }), source = shard([den]);
  const sim = createShardfileSim(source, new Map(), { rapier });
  try {
    // the weather is the test's own: the shelter is laid on the stood camp after the sim's own install
    den.shelter = { weather: [{ channel: 'rain', min: 0.5 }], tags: ['roof'], reach: 40, back: 1 };
    let rain = 1;
    const tags = { tags: [{ id: 'roof', meaning: 'out of the rain' }], points: [{ id: 'barn', at: [12, 0, 0], tags: ['roof'] }] };
    const shelter = installCampShelter(sim.host, campedShard(source), campedShard(source).creatures.spawns, () => rain, tags);
    if (shelter === null) throw new Error('Missing shelter');
    const x = () => sim.host.entities.get('den.1')?.position.x ?? 0, start = x();
    steps(sim, 240);
    expect(shelter.sheltering().has('den.1')).toBe(true);
    expect(x(), 'walked toward the barn').toBeGreaterThan(start + 3);
    rain = 0; steps(sim, 30);
    expect(shelter.sheltering().has('den.1'), 'held while the weather has cleared for less than back').toBe(true);
    steps(sim, 60);
    expect(shelter.sheltering().size).toBe(0);
  } finally { sim.dispose(); }
});

test('HA15: a burrowing body travels under, takes no hits there, and surfaces near a player', () => {
  const source = shard([camp({ id: 'den', area: { kind: 'disc', at: [0, 40], radius: 1 }, count: { min: 1, max: 1 }, moves: ['walk', 'burrow', 'breach'] })]);
  const sim = createShardfileSim(source, new Map(), { rapier });
  try {
    const lead = [...sim.host.players.values()][0], body = sim.host.entities.get('den.1'); if (lead === undefined || body === undefined) throw new Error('Missing fixture');
    lead.position.set(0, lead.position.y, 0);
    for (let i = 0; i < 30; i++) { body.setMotion(Math.PI, 3, 4); sim.host.step(); }
    expect(body.mem[UNDER_FIELD], 'moving and far: under').toBe(1);
    const hp = body.hp; fell(sim, 'den.1');
    expect([body.alive, body.hp], 'no hits under').toEqual([true, hp]);
    for (let i = 0; i < 30; i++) { body.setMotion(body.yaw, 0, 4); sim.host.step(); }
    expect(body.mem[UNDER_FIELD], 'still: surfaced').toBe(0);
  } finally { sim.dispose(); }
});

test('HA15: a camp\'s points stand one body each, keeping its place, yaw, variant, scale, seed and id; the camp is its spawn group', () => {
  const points = [{ at: [3, 1, 4] as [number, number, number], yaw: 0.5, variant: 'white', scale: 1.4, seed: 99, id: 'creature:7' }, { at: [5, 0, 5] as [number, number, number] }];
  const source = shard([camp({ id: 'den', area: { kind: 'disc', at: [4, 4], radius: 3 }, count: { min: 2, max: 2 }, points, rank: 'elite', scale: [0.5, 0.6] })]);
  const [first, second] = campSpawnRows(source, undefined).rows;
  expect(first).toMatchObject({ id: 'creature:7', at: [3, 1, 4], yaw: 0.5, variant: 'white', scale: 1.4, seed: 99, rank: 'elite', group: 'den' });
  expect(second).toMatchObject({ id: 'den.2', at: [5, 0, 5], group: 'den', rank: 'elite' });
  // a point that names no scale draws it from the camp's range with the body's own seed, last, so the stream is unchanged
  expect(second?.scale).toBeGreaterThanOrEqual(0.5); expect(second?.scale).toBeLessThanOrEqual(0.6);
  const plain = campSpawnRows(shard([camp({ id: 'den', area: { kind: 'disc', at: [4, 4], radius: 3 }, count: { min: 2, max: 2 } })]), undefined).rows;
  expect(plain.map(row => [row.yaw, row.seed, row.variant]), 'points replace the draws they name, never the order').toEqual(
    campSpawnRows(shard([camp({ id: 'den', area: { kind: 'disc', at: [4, 4], radius: 3 }, count: { min: 2, max: 2 }, scale: 1 })]), undefined).rows.map(row => [row.yaw, row.seed, row.variant]));
  expect(plain.every(row => row.scale === 1)).toBe(true);
});

test('HA15: a camp shelters under placed library models of its kinds, its bodies spread round one place', () => {
  const den = camp({ id: 'den', area: { kind: 'disc', at: [0, 0], radius: 1 } }), source = shard([den]);
  const sim = createShardfileSim(source, new Map(), { rapier });
  try {
    den.shelter = { weather: [{ channel: 'rain', min: 0.5 }], tags: [], reach: 40, models: { kinds: ['crown'], share: 0.5 }, spread: 2 };
    const library = { models: [
      { id: 'oak', file: 'o.glb', contact: { radius: 4, strength: 0.5 }, shelter: { kind: 'crown', share: 0.8 } },
      { id: 'shed', file: 's.glb', colliders: [{ kind: 'box', centre: [0, 2, 0], half: [2, 0.2, 2] }], shelter: { kind: 'roof', share: 1 } },
    ] };
    const scenes = { placements: [{ id: 'a', model: 'oak', draw: 'single', poses: [{ x: 15, y: 0, z: 0, yxz: { yaw: 0, scale: 1 } }] },
      { id: 'b', model: 'shed', draw: 'single', poses: [{ x: 2, y: 0, z: 0, yxz: { yaw: 0, scale: 1 } }] }] };
    const shelter = installCampShelter(sim.host, campedShard(source), campedShard(source).creatures.spawns, () => 1, undefined, { library, scenes });
    if (shelter === null) throw new Error('Missing shelter');
    steps(sim, 1800);
    expect(shelter.sheltering().size).toBe(3);
    const at = ['den.1', 'den.2', 'den.3'].map(id => sim.host.entities.get(id)?.position ?? new Vector3());
    // the crown, not the nearer roof (a kind it doesn't take); three bodies two metres round it, apart
    for (const p of at) expect(Math.hypot(p.x - 15, p.z)).toBeLessThan(3.6);
    expect(Math.min(...at.flatMap((p, i) => at.slice(i + 1).map(q => Math.hypot(p.x - q.x, p.z - q.z))))).toBeGreaterThan(1.5);
  } finally { sim.dispose(); }
});

test('HA15: a camp\'s spread under a model never reaches past the model\'s own shelter', () => {
  const den = camp({ id: 'den', area: { kind: 'disc', at: [0, 0], radius: 1 } }), source = shard([den]);
  const sim = createShardfileSim(source, new Map(), { rapier });
  try {
    // a spread of 12 m round a crown of 3 m: the ring shrinks to the crown
    den.shelter = { weather: [{ channel: 'rain', min: 0.5 }], tags: [], reach: 40, models: { kinds: ['crown'], share: 0.5 }, spread: 12 };
    const library = { models: [{ id: 'oak', file: 'o.glb', contact: { radius: 3, strength: 0.5 }, shelter: { kind: 'crown', share: 0.8 } }] };
    const scenes = { placements: [{ id: 'a', model: 'oak', draw: 'single', poses: [{ x: 15, y: 0, z: 0, yxz: { yaw: 0, scale: 1 } }] }] };
    const shelter = installCampShelter(sim.host, campedShard(source), campedShard(source).creatures.spawns, () => 1, undefined, { library, scenes });
    if (shelter === null) throw new Error('Missing shelter');
    steps(sim, 1800);
    expect(shelter.sheltering().size).toBe(3);
    for (const id of ['den.1', 'den.2', 'den.3']) {
      const p = sim.host.entities.get(id)?.position ?? new Vector3();
      // inside the crown's 3 m, within the 1.5 m a body stops short of its spot
      expect(Math.hypot(p.x - 15, p.z), id).toBeLessThan(3 + 1.5);
    }
  } finally { sim.dispose(); }
});
