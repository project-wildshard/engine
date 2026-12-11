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
import { campShelterGoal, installCampShelter } from '../src/server/game/shardfile/campShelter';
import { UNDER_FIELD } from '../src/server/game/shardfile/campBurrow';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA15 (G8): camps stand as spawn rows, seeded, in their area; HA15's spawn conditions; HA12/HA13's page index.
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
type Spawn = Shardfile['creatures']['spawns'][number];
/** The layered deer row (its hunt temperament), from the pinned forest zone's declared rows. */
const DEER = (JSON.parse(readFileSync('test/fixtures/forest-of23b-rows.json', 'utf8')) as { rows: { species: Shardfile['rows']['species'] } }).rows.species.find(row => row.kind === 'deer') as
  (Shardfile['rows']['species'][number] & { temperament: NonNullable<Shardfile['rows']['species'][number]['temperament']> }) | undefined;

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

test('HOST-AUDIT Wave 2: a camp that stands after a named row stands its bodies right after it, the rest as before', () => {
  // format 0.110 `camps[].standsAfter`, read off the row (the pinned format may not name it yet)
  const after = (row: Camp, id: string): Camp => Object.assign(row, { standsAfter: id });
  const source = shard([camp({ id: 'den', area: { kind: 'disc', at: [8, 8], radius: 3 } }),
    after(camp({ id: 'pack', area: { kind: 'disc', at: [-8, 8], radius: 3 }, count: { min: 2, max: 2 } }), 'wolf:1'),
    after(camp({ id: 'herd', area: { kind: 'disc', at: [8, -8], radius: 3 }, count: { min: 1, max: 1 } }), 'wolf:2')], [{}, {}]);
  expect(countedShard(source).creatures.spawns.map(row => row.id)).toEqual(['den.1', 'den.2', 'den.3', 'wolf:1', 'pack.1', 'pack.2', 'wolf:2', 'herd.1']);
  // the places a body stands are its own either way: only the order moves
  const plain = shard([camp({ id: 'den', area: { kind: 'disc', at: [8, 8], radius: 3 } }),
    camp({ id: 'pack', area: { kind: 'disc', at: [-8, 8], radius: 3 }, count: { min: 2, max: 2 } }),
    camp({ id: 'herd', area: { kind: 'disc', at: [8, -8], radius: 3 }, count: { min: 1, max: 1 } })], [{}, {}]);
  const byId = (file: Shardfile): unknown => Object.fromEntries(countedShard(file).creatures.spawns.map(row => [row.id, row.at]));
  expect(byId(source)).toEqual(byId(plain));
  expect(() => campedShard(shard([after(camp({ id: 'den', area: { kind: 'disc', at: [8, 8], radius: 3 } }), 'king')], [{}])))
    .toThrow('stands after king, which is no spawn row');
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

// HOST-AUDIT HA15: a camp's return fades as a spawn row's `respawnWhen.fade` (format `camps[].respawn.fade`, read off the
// row so it reads on 0.110 too): its body stands that many seconds after the rest of its return holds
test('HA15: a camp respawn fade stands the body that much later, as a spawn row\'s', () => {
  const faded = { after: 1, scope: 'body', fade: 1.5 } as unknown as NonNullable<Camp['respawn']>;
  const row = campSpawnRows(shard([camp({ id: 'den', area: { kind: 'disc', at: [150, 150], radius: 1 }, respawn: faded })]), undefined).rows[0];
  expect(row).toMatchObject({ respawn: 1, respawnWhen: { fade: 1.5 } });
  const back = (respawn: NonNullable<Camp['respawn']>): number => {
    const sim = respawnSim(respawn, [150, 150]);
    try {
      fell(sim, 'den.1');
      for (let tick = 1; tick <= 600; tick++) { sim.host.step(); if (sim.host.entities.get('den.1')?.alive === true) return tick; }
      return -1;
    } finally { sim.dispose(); }
  };
  const plain = back({ after: 1, scope: 'body' }), fading = back(faded);
  expect(plain).toBeGreaterThan(0);
  expect(fading - plain, '1.5 s at 60 Hz').toBe(90);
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

/** A herd camp of hunt brains (the layered deer's temperament on the fixture's species), its lead off out of sight but near enough that they think. */
function huntingDen(reaction: 'neutral' | 'skittish' = 'neutral'): { den: Camp; source: Shardfile; sim: ReturnType<typeof createShardfileSim> } {
  const den = camp({ id: 'den', area: { kind: 'disc', at: [0, 0], radius: 1 }, group: 'herd' }), source = shard([den]);
  const species = source.rows.species[0]; if (species === undefined || DEER === undefined) throw new Error('Missing fixture species');
  source.rows.species = [{ ...species, temperament: { ...DEER.temperament, reaction } as typeof DEER.temperament }];
  const sim = createShardfileSim(source, new Map(), { rapier });
  const lead = [...sim.host.players.values()][0]; if (lead === undefined) throw new Error('Missing lead');
  lead.position.set(-40, lead.position.y, -40);
  return { den, source, sim };
}
const where = (sim: ReturnType<typeof createShardfileSim>, id: string): Vector3 => sim.host.entities.get(id)?.position ?? new Vector3(NaN, NaN, NaN);
const DEN = ['den.1', 'den.2', 'den.3'];
const BARN = { tags: [{ id: 'roof', meaning: 'out of the rain' }], points: [{ id: 'barn', at: [12, 0, 0], tags: ['roof'] }] };

test('HA15: a camp\'s shelter is a goal its brains walk to in its weather; once it clears they are sent home, then let be', () => {
  const { den, source, sim } = huntingDen();
  try {
    // the weather is the test's own: the shelter is laid on the stood camp after the sim's own install
    den.shelter = { weather: [{ channel: 'rain', min: 0.5 }], tags: ['roof'], reach: 40, back: 1, spread: 2 };
    let rain = 1;
    const shelter = installCampShelter(sim.host, campedShard(source), campedShard(source).creatures.spawns, () => rain, BARN);
    if (shelter === null) throw new Error('Missing shelter');
    sim.host.step();
    // one goal for the camp: the barn, a disc of the camp's spread
    expect(DEN.map(id => campShelterGoal(sim.host, id))).toEqual(DEN.map(() => ({ x: 12, z: 0, r: 2 })));
    steps(sim, 60 * 60);
    expect(shelter.sheltering().size).toBe(3);
    // the brains walked in: every body near the barn, each where its own wander took it
    for (const id of DEN) expect(Math.hypot(where(sim, id).x - 12, where(sim, id).z), id).toBeLessThan(2 + 1.5);
    rain = 0; steps(sim, 30);
    expect(shelter.sheltering().has('den.1'), 'held while the weather has cleared for less than back').toBe(true);
    steps(sim, 60);
    expect(shelter.sheltering().size).toBe(0);
    // let go, each body is sent home (the centre and reach of its camp's own places) until it stands there
    const home = campShelterGoal(sim.host, 'den.1');
    expect(home).not.toBeNull();
    expect(Math.hypot(home?.x ?? NaN, home?.z ?? NaN)).toBeLessThan(1);
    const nearest = DEN.map(() => Infinity);
    for (let i = 0; i < 60 * 60; i++) { sim.host.step(); DEN.forEach((id, k) => { nearest[k] = Math.min(nearest[k] ?? Infinity, Math.hypot(where(sim, id).x, where(sim, id).z)); }); }
    expect(DEN.map(id => campShelterGoal(sim.host, id)), 'home, each is its own again').toEqual([null, null, null]);
    for (const [k, id] of DEN.entries()) expect(nearest[k], `${id} came home`).toBeLessThan(1.5 + 1.5);
  } finally { sim.dispose(); }
});

test('HA15: a camp picks the place nearest its centre and keeps it as it moves; a place past its leash is none of its own', () => {
  const barns = { tags: BARN.tags, points: [{ id: 'east', at: [12, 0, 0], tags: ['roof'] }, { id: 'west', at: [-16, 0, 0], tags: ['roof'] }] };
  const { den, source, sim } = huntingDen();
  try {
    den.shelter = { weather: [{ channel: 'rain', min: 0.5 }], tags: ['roof'], reach: 40, spread: 2 };
    const shelter = installCampShelter(sim.host, campedShard(source), campedShard(source).creatures.spawns, () => 1, barns);
    if (shelter === null) throw new Error('Missing shelter');
    sim.host.step();
    expect(campShelterGoal(sim.host, 'den.2'), 'the nearer to the centre').toEqual({ x: 12, z: 0, r: 2 });
    // the camp walks west of the second barn: it keeps the place it picked
    for (const id of DEN) sim.host.entities.get(id)?.place(-20, 0, 0);
    sim.host.step();
    expect(campShelterGoal(sim.host, 'den.2')).toEqual({ x: 12, z: 0, r: 2 });
  } finally { sim.dispose(); }
  // a leash of 15.5 m keeps the east barn (its goal at most 15 m from any spawn) and drops the west one (17 m and more),
  // though the camp stands by it
  const leashed = (radius: number): ReturnType<typeof campShelterGoal> => {
    const fresh = huntingDen();
    try {
      fresh.den.shelter = { weather: [{ channel: 'rain', min: 0.5 }], tags: ['roof'], reach: 40, spread: 2 };
      const rows = campedShard(fresh.source).creatures.spawns.map(row => ({ ...row, leash: { radius, mode: 'return' as const } }));
      if (installCampShelter(fresh.sim.host, campedShard(fresh.source), rows, () => 1, barns) === null) throw new Error('Missing shelter');
      for (const id of DEN) fresh.sim.host.entities.get(id)?.place(-15, 0, 0);
      fresh.sim.host.step();
      return campShelterGoal(fresh.sim.host, 'den.2');
    } finally { fresh.sim.dispose(); }
  };
  expect(leashed(15.5)).toEqual({ x: 12, z: 0, r: 2 });
  expect(leashed(10)).toBeNull();
});

test('HA15: a sheltering body\'s brain still runs: a skittish body under its shelter flees a player, then walks back in', () => {
  const { den, source, sim } = huntingDen('skittish');
  try {
    den.shelter = { weather: [{ channel: 'rain', min: 0.5 }], tags: ['roof'], reach: 40, spread: 2 };
    const shelter = installCampShelter(sim.host, campedShard(source), campedShard(source).creatures.spawns, () => 1, BARN);
    if (shelter === null) throw new Error('Missing shelter');
    steps(sim, 60 * 60);
    const body = sim.host.entities.get('den.1'), lead = [...sim.host.players.values()][0]; if (body === undefined || lead === undefined) throw new Error('Missing fixture');
    expect(Math.hypot(body.position.x - 12, body.position.z)).toBeLessThan(3.5);
    // the player walks up beside it: its brain sees him and bolts; the shelter never holds it there
    const states = new Set<string>();
    for (let i = 0; i < 60 * 3; i++) { lead.position.set(16, lead.position.y, 0); sim.host.step(); states.add(body.state); }
    expect(states.has('flee')).toBe(true);
    expect(Math.hypot(body.position.x - 16, body.position.z), 'away from the player').toBeGreaterThan(8);
    expect(shelter.sheltering().has('den.1'), 'still its camp\'s to shelter').toBe(true);
    lead.position.set(-40, lead.position.y, -40);
    steps(sim, 60 * 90);
    expect(Math.hypot(body.position.x - 12, body.position.z), 'back in under it').toBeLessThan(3.5);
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

test('HA15: a camp shelters under placed library models of its kinds, its goal never past the model\'s own shelter', () => {
  const { den, source, sim } = huntingDen();
  try {
    // a spread of 12 m round a crown of 3 m: the goal shrinks to the crown
    den.shelter = { weather: [{ channel: 'rain', min: 0.5 }], tags: [], reach: 40, models: { kinds: ['crown'], share: 0.5 }, spread: 12 };
    const library = { models: [
      { id: 'oak', file: 'o.glb', contact: { radius: 3, strength: 0.5 }, shelter: { kind: 'crown', share: 0.8 } },
      { id: 'shed', file: 's.glb', colliders: [{ kind: 'box', centre: [0, 2, 0], half: [2, 0.2, 2] }], shelter: { kind: 'roof', share: 1 } },
    ] };
    const scenes = { placements: [{ id: 'a', model: 'oak', draw: 'single', poses: [{ x: 15, y: 0, z: 0, yxz: { yaw: 0, scale: 1 } }] },
      { id: 'b', model: 'shed', draw: 'single', poses: [{ x: 2, y: 0, z: 0, yxz: { yaw: 0, scale: 1 } }] }] };
    const shelter = installCampShelter(sim.host, campedShard(source), campedShard(source).creatures.spawns, () => 1, undefined, { library, scenes });
    if (shelter === null) throw new Error('Missing shelter');
    sim.host.step();
    // the crown, not the nearer roof (a kind it doesn't take)
    expect(campShelterGoal(sim.host, 'den.1')).toEqual({ x: 15, z: 0, r: 3 });
    steps(sim, 60 * 60);
    expect(shelter.sheltering().size).toBe(3);
    for (const id of DEN) expect(Math.hypot(where(sim, id).x - 15, where(sim, id).z), id).toBeLessThan(3 + 1.5);
  } finally { sim.dispose(); }
});
