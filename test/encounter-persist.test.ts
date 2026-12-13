// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is a shipped binary.
import { readFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import { Vector3 } from 'three';
import { PhaseEncounter, type EncounterKept, type PhaseEncounterPorts, type PhaseEncounterSpec } from '../src/server/engine/ai/phases';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { createSimHost, type SimCommand, type SimHost } from '../src/server/engine/sim';
import { SaveStore } from '../src/shared/engine/saves/store';
import { keptEncounterPorts } from '../src/server/game/shard/keptEncounters';
import { keptEncountersKey } from '../src/shared/game/saves';
import { SIM_CREATURE_RECIPE } from '../src/test/game/creatureRecipe';
import { SIM_LEVEL } from './fixtures/sim-level/level';
import { emptyShardfile } from '../src/shared/host/author';
import { openCellWorld } from '../src/server/host/standalone/cellWorld';
import { encounterPosts } from './fixtures/encounterPosts';

// HOST-AUDIT HA18 `persist` (format 0.98): a fight that declares it keeps its wounds and its body's place in the world's save
// between restarts, and its record; one that doesn't keeps nothing. The HA29 save rules hold.
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

const ARENA = { x: 12, z: 12 }, BODY = SIM_CREATURE_RECIPE.id;
const LEVEL = { ...SIM_LEVEL, entities: [{ ...SIM_CREATURE_RECIPE, at: { x: ARENA.x, y: 0, z: ARENA.z } }] };
const BASE: PhaseEncounterSpec = { id: 'arena.beast', entity: BODY, kind: 'boss', panel: null, name: 'Beast', title: 'of the test', retry: 'Again',
  arena: { at: [ARENA.x, 0, ARENA.z], radius: 6 }, intro: 0.1, introShort: 0.1, respawn: { at: [-4, 0, -4], yaw: 1 },
  phases: [{ at: 1, name: 'I', caption: 'one', speed: 0, stopDistance: 1.2, turnRate: 6 }, { at: 0.5, name: 'II', caption: 'two', speed: 0, stopDistance: 1.2, turnRate: 6 }] };
const still: SimCommand = { moveX: 0, moveZ: 0, yaw: 0 };
const tick = (host: SimHost, count = 1): void => { for (let i = 0; i < count; i++) host.step(new Map([...host.players.keys()].map(id => [id, still]))); };
function until(host: SimHost, done: () => boolean, limit = 1800): void { for (let i = 0; i < limit && !done(); i++) tick(host); expect(done()).toBe(true); }
function arena(spec: PhaseEncounterSpec, ports: Omit<PhaseEncounterPorts, 'presentation'>, playerAt = 3) {
  const host = createSimHost(LEVEL, { rapier }), lead = [...host.players.values()][0], body = host.entities.get(BODY);
  if (lead === undefined || body === undefined) throw new Error('No lead or body');
  lead.position.set(ARENA.x + playerAt, 0, ARENA.z); lead.motor.resetAt(lead.position);
  const fight = new PhaseEncounter(host, spec, ports);
  return { host, lead, body, fight };
}
const shoot = (host: SimHost, body: NonNullable<ReturnType<SimHost['entities']['get']>>, amount: number): void => {
  host.combat.hit({ source: 'env', sourceTags: ['actor.player'], target: body.combatActor(), amount, point: body.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
};
const memory = (): SaveStore => {
  const rows = new Map<string, string>();
  const storage = { get length() { return rows.size; }, key: (i: number) => [...rows.keys()][i] ?? null, getItem: (k: string) => rows.get(k) ?? null,
    setItem: (k: string, value: string) => { rows.set(k, value); }, removeItem: (k: string) => { rows.delete(k); } };
  return new SaveStore({ local: storage, session: null });
};

test('HA18 persist: a fight keeps its wounds and place; a fresh world brings them back, a row without persist keeps nothing', () => {
  const store = memory(), spec: PhaseEncounterSpec = { ...BASE, persist: ['wounds', 'place'] };
  const first = arena(spec, keptEncounterPorts(store, 'world', [spec], 'stamp-a', false)(spec.id));
  try {
    until(first.host, () => first.fight.boss.state === 'fight');
    shoot(first.host, first.body, first.body.maxHp * 0.7); tick(first.host, 2);
    expect(first.fight.boss.phase, 'past the second threshold').toBe(1);
    first.body.place(ARENA.x + 1.5, ARENA.z - 1, 0.5, 0); tick(first.host, 120);
  } finally { first.host.dispose(); }
  const kept = store.define(keptEncountersKey).read('world')[spec.id];
  expect(kept?.wounds?.phase).toBe(1);
  expect(kept?.wounds?.hp).toBeGreaterThan(0); expect(kept?.wounds?.hp).toBeLessThanOrEqual(0.5);
  expect(kept?.place?.stamp).toBe('stamp-a');
  // the restart: the players are far, the fight waits at its kept phase with its kept wounds, its body where it stood
  const again = arena(spec, keptEncounterPorts(store, 'world', [spec], 'stamp-a', false)(spec.id), 30);
  try {
    expect(again.fight.boss.state).toBe('armed');
    expect(again.fight.boss.phase).toBe(1); expect(again.fight.boss.checkpoint).toBe(1);
    expect(again.body.hp / again.body.maxHp).toBeCloseTo(kept?.wounds?.hp ?? -1, 2);
    expect(again.body.position.x).toBeCloseTo(kept?.place?.at[0] ?? -1, 1); expect(again.body.position.z).toBeCloseTo(kept?.place?.at[2] ?? -1, 1);
  } finally { again.host.dispose(); }
  // another world stamp: the place isn't restored (HA29), the wounds are
  const moved = arena(spec, keptEncounterPorts(store, 'world', [spec], 'stamp-b', false)(spec.id), 30);
  try {
    expect(moved.body.position.x).toBeCloseTo(ARENA.x, 1);
    expect(moved.fight.boss.phase).toBe(1);
  } finally { moved.host.dispose(); }
  // a restore from a continuation reads nothing kept: the continuation holds the fight
  const restoring = keptEncounterPorts(store, 'world', [spec], 'stamp-a', true)(spec.id);
  expect(restoring.kept?.read).toBeUndefined();
  // a row without persist is lent nothing and writes nothing
  const plain = keptEncounterPorts(store, 'world', [{ id: 'other' }], 'stamp-a', false)('other');
  expect(plain.kept).toBeUndefined();
  plain.persist({ defeated: true, rewardTaken: true, kills: 1 });
  expect(store.define(keptEncountersKey).read('world')['other']).toBeUndefined();
});

test('HA18 persist: the record is kept, a beaten fight keeps no wounds, and a record no row keeps is dropped', () => {
  const store = memory(), spec: PhaseEncounterSpec = { ...BASE, persist: ['wounds'] };
  const slot = store.define(keptEncountersKey);
  slot.write({ gone: { defeated: true, rewardTaken: true, kills: 3 } }, 'world');
  const ports = keptEncounterPorts(store, 'world', [spec], 'stamp-a', false)(spec.id);
  const writes: EncounterKept[] = [], keep = ports.kept;
  if (keep === undefined) throw new Error('No kept port');
  const { host, body, fight } = arena(spec, { ...ports, kept: { ...keep, keep: value => { writes.push(value); keep.keep(value); } } });
  try {
    until(host, () => fight.boss.state === 'fight');
    shoot(host, body, body.maxHp * 0.3); tick(host, 61);
    expect(writes.at(-1)?.wounds?.phase).toBe(0);
    until(host, () => { if (fight.boss.state === 'fight') shoot(host, body, body.maxHp * 0.3); return fight.boss.state === 'victory'; });
    tick(host, 61);
  } finally { host.dispose(); }
  const all = slot.read('world');
  expect(Object.keys(all), 'the gone row\'s record dropped').toEqual([spec.id]);
  expect(all[spec.id]?.defeated).toBe(true); expect(all[spec.id]?.kills).toBe(1);
  expect(all[spec.id]?.wounds, 'a beaten fight keeps no wounds').toBeUndefined();
});

// the production path: a room's data cell lends its fights the world's save (`ports.encounters`), so a fresh world after a
// restart brings back the wounds the last one kept
test('HA18 persist: a data cell keeps a fight\'s wounds in the world\'s save across a restart', async () => {
  const source = emptyShardfile({ slug: 'kept-cell', name: 'Kept cell', author: 'Test', seed: 7, revision: 1 });
  const native = SIM_LEVEL.entities[0]; if (native === undefined) throw new Error('Missing creature fixture');
  source.rows.species = [{ id: 'warden', kind: 'boar', label: 'Warden', aggressive: false, lockable: true, dims: structuredClone(native.spec.dims),
    variants: [{ id: 'warden', label: 'Warden', rarity: 'common', weight: 1, scale: [1, 1], hp: 400, mods: structuredClone(native.spec.mods) }] }];
  source.creatures.spawns = [{ id: 'warden', species: 'warden', variant: 'warden', brain: null, strike: null, seed: 1, scale: 1, at: [0, 0, 6], yaw: 0 }];
  source.encounters = [{ id: 'warden.fight', entity: 'warden', kind: 'boss', panel: null, name: 'Warden', title: 'Test', retry: 'Retry', arena: { at: [0, 0, 6], radius: 30 },
    intro: 0, introShort: 0, persist: ['wounds'], phases: [{ at: 1, name: 'Fight', caption: 'Fight', speed: 0, stopDistance: 0, turnRate: 2 }] }];
  const store = memory(), open = () => openCellWorld({ instance: 'kept-cell' }, { shard: source, assets: new Map(), sections: new Map([['world/waypoints', encounterPosts([{ id: 'warden.fight', at: [0, 0, 0] }])]]), rapier } as never,
    undefined, { saves: store, lone: true, pageless: true });
  const first = await open();
  try {
    const body = first.host.entities.get('warden'); if (body === undefined) throw new Error('No warden');
    for (let i = 0; i < 120; i++) { first.step([]); if (i === 30) shoot(first.host, body, body.maxHp * 0.4); }
    expect(body.hp).toBeLessThan(body.maxHp);
  } finally { first.dispose(); }
  expect(store.define(keptEncountersKey).read('kept-cell')['warden.fight']?.wounds?.hp).toBeCloseTo(0.6, 2);
  const again = await open();
  try {
    const body = again.host.entities.get('warden'); if (body === undefined) throw new Error('No warden');
    expect(body.hp / body.maxHp).toBeCloseTo(0.6, 2);
  } finally { again.dispose(); }
});
