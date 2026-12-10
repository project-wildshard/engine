// oxlint-disable-next-line import/no-nodejs-modules -- The declared simulation runs the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { emptyShardfile } from '../src/shared/host/author';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { createShardfileSim, type ShardfileSimulation } from '../src/server/game/shard/simulation';
import { bindCreatureSenses } from '../src/server/game/shardfile/creatureSenses';
import { hostWorldSenses } from '../src/server/game/shardfile/worldSenses';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA20 (G14): the species' HA20 senses and the world's half (`actors/senses`): cover, the awareness events,
// ambush, safe volumes.
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
type Senses = NonNullable<Shardfile['rows']['species'][number]['senses']>;

function shard(senses: Senses | undefined): Shardfile {
  const source = emptyShardfile({ slug: 'senses-fixture', name: 'Senses fixture', author: 'Test', seed: 7, revision: 1 });
  const native = SIM_LEVEL.entities[0]; if (native === undefined) throw new Error('Missing creature fixture');
  source.rows.species = [{ id: 'cat', kind: 'boar', label: 'Cat', aggressive: false, lockable: true, dims: structuredClone(native.spec.dims), ...(senses === undefined ? {} : { senses }),
    temperament: { brain: 'pursue', reaction: 'passive', leash: 35, assist: 0, home: { speed: 2, stop: 1 },
      tuning: { speed: 1, turnRate: 4, thinkDivisor: 3, attackCooldownTicks: 60, wanderRadius: 0, wanderEveryTicks: 420, ...(senses === undefined ? { awareRadius: 10 } : {}) } },
    variants: [{ id: 'base', label: 'Cat', rarity: 'common', weight: 1, scale: [1, 1], hp: 40, mods: structuredClone(native.spec.mods) }] }];
  source.creatures.spawns = [{ id: 'cat:1', species: 'cat', variant: 'base', brain: null, strike: null, seed: 1, scale: 1, at: [0, 0, 0], yaw: 0 }];
  return source;
}
const tags = { tags: [{ id: 'grass', meaning: 'tall grass' }, { id: 'shrine', meaning: 'holy ground' }],
  volumes: [{ id: 'meadow', tags: ['grass'], shape: { kind: 'cylinder', at: [6, 0, 0], radius: 2 } },
    { id: 'altar', tags: ['shrine'], shape: { kind: 'cylinder', at: [0, 0, 20], radius: 3 } }] };
const world = { version: 1, cover: [{ id: 'grass', kind: 'field', tags: ['grass'], notice: 2, crouch: true, still: true }],
  ambush: { damage: 2, crit: 0 }, safe: [{ id: 'altar', tags: ['shrine'], mode: 'bar' }] };
function sim(senses: Senses, sections = new Map<string, unknown>([['actors/senses', world], ['world/tags', tags]])): ShardfileSimulation {
  return createShardfileSim(shard(senses), new Map(), { rapier, sections });
}
const parts = (s: ShardfileSimulation) => {
  const lead = [...s.host.players.values()][0], body = s.host.entities.get('cat:1');
  if (lead === undefined || body === undefined) throw new Error('Missing fixture bodies');
  return { lead, body };
};

test('HA20: a still player in declared cover is noticed only within its distance; out of it, by the species senses', () => {
  const s = sim({ notice: 10 });
  try {
    const { lead, body } = parts(s), senses = bindCreatureSenses(s.host, body, { notice: 10 });
    lead.position.set(6, 0, 0); lead.velocity.set(0, 0, 0);
    expect(senses.notices(lead), 'hidden in the grass at 6 m').toBe(false);
    lead.position.set(1.5, 0, 0); lead.velocity.set(0, 0, 0);
    expect(senses.notices(lead), 'out of the grass, in reach').toBe(true);
    lead.position.set(6, 0, 0); lead.velocity.set(3, 0, 0);
    expect(senses.notices(lead), 'walking upright hides nowhere').toBe(true);
  } finally { s.dispose(); }
});

test('HA20: the species height gap, and sight behind at its share of the range', () => {
  const s = sim({ notice: 10, height: 2, sight: { range: 10, cone: 0.5 }, behind: 0.3 }, new Map());
  try {
    const { lead, body } = parts(s); body.yaw = 0;
    const senses = bindCreatureSenses(s.host, body, { notice: 10, height: 2, sight: { range: 10, cone: 0.5 }, behind: 0.3 });
    lead.position.set(0, 0, 6); expect(senses.notices(lead), 'ahead, in range').toBe(true);
    lead.position.set(0, 5, 6); expect(senses.notices(lead), 'past the height gap').toBe(false);
    lead.position.set(0, 0, -6); expect(senses.notices(lead), 'behind, past 3 m').toBe(false);
    lead.position.set(0, 0, -2); expect(senses.notices(lead), 'behind, within 3 m').toBe(true);
  } finally { s.dispose(); }
});

test('HA20: noticed, seen after the alert time and lost after the lose time are told as events', () => {
  const s = sim({ notice: 10, alert: 0.5, lose: 1 });
  try {
    const { lead, body } = parts(s), told: string[] = [];
    for (const name of ['senses.noticed', 'senses.seen', 'senses.lost'] as const) s.host.events.on(name, ({ actor, player }) => { told.push(`${name} ${actor} ${player}`); }, s.host.scope);
    const senses = bindCreatureSenses(s.host, body, { notice: 10, alert: 0.5, lose: 1 });
    lead.position.set(2, 0, 0);
    for (let i = 0; i < 45; i++) { senses.notices(lead); s.host.step(); lead.position.set(2, 0, 0); }
    expect(told).toEqual([`senses.noticed cat:1 ${lead.id}`, `senses.seen cat:1 ${lead.id}`]);
    for (let i = 0; i < 90; i++) { lead.position.set(80, 0, 80); s.host.step(); }
    expect(told.at(-1)).toBe(`senses.lost cat:1 ${lead.id}`);
    expect(hostWorldSenses(s.host)?.aware('cat:1', lead.id)).toBe(false);
  } finally { s.dispose(); }
});

test('HA20: an ambush on an unaware body deals more; a body that noticed its striker takes the plain blow', () => {
  const s = sim({ notice: 10 });
  try {
    const { lead, body } = parts(s);
    const hit = (): number => { const before = body.hp; s.host.combat.hit({ source: lead.health, sourceTags: ['actor.player', 'dmg.melee'], target: body.combatActor(), amount: 5, point: body.position.clone(), dir: new Vector3(0, 0, 1) }); return before - body.hp; };
    expect(hit()).toBeCloseTo(10);
    hostWorldSenses(s.host)?.observe('cat:1', lead.id, true);
    expect(hit()).toBeCloseTo(5);
  } finally { s.dispose(); }
});

test('HA20: a safe volume bars a creature body from entering it', () => {
  const s = sim({ notice: 10 });
  try {
    const { body } = parts(s);
    body.place(0, 16, 0, 0); s.host.step();
    body.place(0, 19, 0, 0); s.host.step();
    expect(Math.hypot(body.position.x, body.position.z - 20)).toBeGreaterThan(3);
  } finally { s.dispose(); }
});

test('HA20: a shot and a landing make their own sounds; a swing is heard as a strike', () => {
  const noise = [{ id: 'shot', from: 'shot', radius: 30, fade: 2 }, { id: 'land', from: 'land', radius: 8, fade: 1 }];
  const s = sim({ notice: 5 }, new Map<string, unknown>([['actors/senses', { version: 1, noise }]]));
  try {
    const { lead } = parts(s), senses = hostWorldSenses(s.host);
    if (senses === undefined) throw new Error('Missing world senses');
    lead.position.set(0, 0, 0); s.host.step();
    expect(senses.heard(lead, 20, 0, 0)).toBe(false);
    lead.swung(0, false); s.host.step();
    expect(senses.heard(lead, 20, 0, 0), 'a strike row is not declared: a swing is silent').toBe(false);
    lead.swung(0, false, true); s.host.step();
    expect(senses.heard(lead, 20, 0, 0)).toBe(true);
    expect(senses.heard(lead, 40, 0, 0)).toBe(false);
    for (let i = 0; i < 150; i++) s.host.step();
    expect(senses.heard(lead, 20, 0, 0), 'faded').toBe(false);
    lead.deeds.lands++; s.host.step();
    expect([senses.heard(lead, 6, 0, 0), senses.heard(lead, 20, 0, 0)]).toEqual([true, false]);
  } finally { s.dispose(); }
});

// HA20/HA7: a `field` cover reads a baked `look.fields` channel at the player's feet (a grass density), and the server
// refuses, by name, a field it cannot read.
const FILE = 'a'.repeat(64);
function fieldSim(source: 'bake' | 'bodies' | 'script', bytes?: Uint8Array): ShardfileSimulation {
  const fixture = shard({ notice: 10 });
  // a 4 x 1 field of 2 m cells from x 0: grass 0, 0.2, 0.9, 1 (f32)
  fixture.look.fields = [{ id: 'grass', channels: 1, cell: 2, min: [0, -1], max: [8, 1], rest: [0], encoding: 'f32', source,
    ...(source === 'bake' ? { file: FILE } : {}), ...(source === 'bodies' ? { stamp: { channel: 0, value: 1, radius: 1 } } : {}) }];
  const senses = { version: 1, cover: [{ id: 'tall', kind: 'field', tags: [], notice: 0, crouch: true, still: false, worldField: { id: 'grass', channel: 0, min: 0.8 } }],
    ambush: { damage: 2, crit: 0 } };
  return createShardfileSim(fixture, new Map(bytes === undefined ? [] : [[FILE, bytes]]), { rapier, sections: new Map<string, unknown>([['actors/senses', senses]]) });
}
test('HA20: a fresh sound reveals its maker through cover (Codex r2)', () => {
  const s = sim({ notice: 10 }, new Map<string, unknown>([['actors/senses', { ...world, noise: [{ id: 'shot', from: 'shot', radius: 30, fade: 2 }] }], ['world/tags', tags]]));
  try {
    const { lead, body } = parts(s), senses = bindCreatureSenses(s.host, body, { notice: 1 });
    lead.position.set(6, 0, 0); lead.velocity.set(0, 0, 0); s.host.step(); lead.position.set(6, 0, 0); lead.velocity.set(0, 0, 0);
    expect(senses.notices(lead), 'still in the grass, unheard').toBe(false);
    lead.swung(0, false, true); s.host.step(); lead.position.set(6, 0, 0); lead.velocity.set(0, 0, 0);
    expect(senses.notices(lead), 'its shot is heard').toBe(true);
  } finally { s.dispose(); }
});
test('HA20: a crouched player hides where the baked field channel reaches the cover row\'s min, and only there', () => {
  const s = fieldSim('bake', new Uint8Array(Float32Array.of(0, 0.2, 0.9, 1).buffer));
  try {
    const { lead } = parts(s), senses = hostWorldSenses(s.host);
    if (senses === undefined) throw new Error('Missing world senses');
    let crouched = false;
    Object.defineProperty(lead, 'crouching', { get: () => crouched, configurable: true });
    const at = (x: number, crouching: boolean): number | undefined => { lead.position.set(x, 0, 0); lead.velocity.set(0, 0, 0); crouched = crouching; return senses.cover(lead); };
    expect(at(7, true), 'crouched in tall grass').toBe(0);
    expect(at(5, true), 'at the cell centre of 0.9').toBe(0);
    expect(at(3, true), 'short grass').toBeUndefined();
    // bilinear between the 0.2 and 0.9 cell centres (x 3 and 5): 0.8 at x 4.714
    expect(at(4.6, true)).toBeUndefined(); expect(at(4.8, true)).toBe(0);
    expect(at(7, false), 'standing in it').toBeUndefined();
    expect(at(9, true), 'off the field: its rest').toBeUndefined();
  } finally { s.dispose(); }
});
test('HA20: a field cover over a field the server cannot read is refused by name at install', () => {
  for (const source of ['bodies', 'script'] as const) expect(() => fieldSim(source).dispose()).toThrow(`world field grass is a ${source} field`);
  expect(() => fieldSim('bake').dispose()).toThrow('its baked file');
  expect(() => fieldSim('bake', new Uint8Array(3)).dispose()).toThrow('not the 16 its layout takes');
});
test('HA20: a body with no senses of its own takes no ambush', () => {
  const s = createShardfileSim(shard(undefined), new Map(), { rapier, sections: new Map<string, unknown>([['actors/senses', world]]) });
  try {
    const { lead, body } = parts(s), before = body.hp;
    s.host.combat.hit({ source: lead.health, sourceTags: ['actor.player', 'dmg.melee'], target: body.combatActor(), amount: 5, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
    expect(before - body.hp, 'no species senses: no awareness to catch off guard').toBeCloseTo(5);
  } finally { s.dispose(); }
});
