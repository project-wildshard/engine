import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { registerHostBags } from '../src/server/game/loot/ownedBooks';
import { parseRows } from '@wildshard/format/rows';
import type { ShardCreatures } from '@wildshard/format/creatures';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { emptyShardfile } from '../src/shared/host/author';
import { createShardfileSim, type ShardfileSimulation } from '../src/server/game/shard/simulation';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import { snapshotSimHost } from '@wildshard/engine/sim/snapshot';
import type { SimCommand } from '../src/server/engine/sim';

// HOST-AUDIT HA17 (G9): a species `mount` row's ride fields: stamina, taming, release with its hook, turn and jump.
const GAITS = { walk: 2, gallop: 10 };
const look = { id: 'fixture.horse.look', species: 'fixture.horse', recipe: 'fixture.placeholder', material: null, parameters: {}, animation: { recipe: 'fixture.placeholder', parameters: {} } };
function horseShard(mount: object | null = { gaits: GAITS }, flight?: object) {
  const base = emptyShardfile({ slug: 'riding-fixture', name: 'Riding fixture', author: 'Test', revision: 1, seed: 11 });
  const rows = parseRows({ weather: [], days: [], compendiums: [], loot: [], strikes: [], looks: [look], species: [{
    id: 'fixture.horse', kind: 'horse', label: 'Horse', aggressive: false, lockable: true,
    dims: { bodyY: 1.4, bodyHalfLen: 1, bodyRadius: 0.4, headRadius: 0.25, legLen: 0.9, feet: [], halfWidth: 0.4 },
    variants: [{ id: 'bay', label: 'Bay', rarity: 'common', weight: 1, scale: [1, 1], hp: 60,
      mods: { speed: 1, chargeDist: 1, damageTaken: 1, chargeDamage: 0, relentless: false } }],
    body: { size: 'large', scale: 1, look: 'fixture.horse.look' },
    temperament: { brain: 'pursue', reaction: 'passive', leash: 35, assist: 0, home: { speed: 2, stop: 1 },
      tuning: { speed: 1.2, turnRate: 4, thinkDivisor: 3, attackCooldownTicks: 60, wanderRadius: 0, wanderEveryTicks: 420 } },
    senses: { notice: 4 },
    ...(mount === null ? {} : { mount }),
    ...(flight === undefined ? {} : { flight }),
  }] });
  const spawn: ShardCreatures['spawns'][number] = { id: 'fixture.horse:1', species: 'fixture.horse', variant: 'bay', brain: null, strike: null,
    at: [1.5, 0, 0], seed: 3, scale: 1, yaw: 0 };
  return { ...base, spawn: { x: 0, y: 0, z: 0, yaw: 0 }, rows, creatures: { brains: [], groups: [], spawns: [spawn] } };
}
/** A walk is the stick pushed a little; a gallop is GALLOP held. */
const reins = (stick: number, sprint: boolean, jump = false): SimCommand => ({ commandVersion: 1, steer: { keyX: 0, keyY: 0, stickX: 0, stickY: stick },
  sprint, ...(jump ? { jump: true as const } : {}), moveX: 0, moveZ: 0, yaw: 0 });
function ride(sim: ShardfileSimulation, seconds: number, command: SimCommand): number {
  const player = sim.host.players.values().next().value;
  if (player === undefined) throw new Error('Missing player');
  const steps = Math.round(seconds * 60), horse = sim.host.entities.get('fixture.horse:1');
  if (horse === undefined) throw new Error('Missing horse');
  const commands = new Map([[player.id, command]]);
  let travelled = 0;
  for (let i = 0; i < steps; i++) {
    const { x, z } = horse.position; sim.host.step(commands);
    if (i >= steps - 60) travelled += Math.hypot(horse.position.x - x, horse.position.z - z);
  }
  return travelled; // metres in the last second
}
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));


const lead = (sim: ShardfileSimulation) => { const p = sim.host.players.values().next().value; if (p === undefined) throw new Error('Missing player'); return p; };

test('HA17: a gallop spends the row\'s stamina, and a spent mount cannot gallop', () => {
  const sim = createShardfileSim(horseShard({ gaits: GAITS, stamina: { most: 2, drain: 1, regen: 0.5 } }), new Map(), { rapier });
  try {
    const player = lead(sim); actRoutes(sim.host).ride?.(player.id, 'mount');
    expect(sim.riding?.ridden(player.id)).not.toBeNull();
    expect(ride(sim, 5, reins(1, true)), 'spent: no gallop').toBeLessThan(GAITS.gallop * 0.8);
  } finally { sim.dispose(); }
});

test('HA17: a taming mount is ridden only after the player holds by it', () => {
  const sim = createShardfileSim(horseShard({ gaits: GAITS, tame: { hold: 1 } }), new Map(), { rapier });
  try {
    const player = lead(sim), routes = actRoutes(sim.host);
    routes.ride?.(player.id, 'mount');
    expect(sim.riding?.ridden(player.id), 'not yet tamed').toBeNull();
    for (let i = 0; i < 70; i++) sim.host.step();
    expect(sim.riding?.ridden(player.id)?.entityId).toBe('fixture.horse:1');
  } finally { sim.dispose(); }
});

test('HA17: a taming that names an item needs one in the bag, and spends it', () => {
  const sim = createShardfileSim(horseShard({ gaits: GAITS, tame: { hold: 1, item: 'apple' } }), new Map(), { rapier });
  try {
    const player = lead(sim), routes = actRoutes(sim.host), bag = new Map<string, number>();
    routes.ride?.(player.id, 'mount');
    for (let i = 0; i < 70; i++) sim.host.step();
    expect(sim.riding?.ridden(player.id), 'no bags at all: no taming').toBeNull();
    registerHostBags(sim.host, { of: () => ({ count: id => bag.get(id) ?? 0, take: (id, n = 1) => { const has = bag.get(id) ?? 0; if (has < n) return false; bag.set(id, has - n); return true; } }) });
    routes.ride?.(player.id, 'mount');
    for (let i = 0; i < 70; i++) sim.host.step();
    expect(sim.riding?.ridden(player.id), 'no apple: no taming').toBeNull();
    bag.set('apple', 2);
    routes.ride?.(player.id, 'mount');
    for (let i = 0; i < 70; i++) sim.host.step();
    expect(sim.riding?.ridden(player.id)?.entityId).toBe('fixture.horse:1');
    expect(bag.get('apple')).toBe(1);
  } finally { sim.dispose(); }
});

test('HA17: a ride ends on a hit when the row says so, and the zone hears its hook', () => {
  const sim = createShardfileSim(horseShard({ gaits: GAITS, release: { on: ['hit'], hook: 'thrown' } }), new Map(), { rapier });
  try {
    const player = lead(sim), heard: string[] = [];
    sim.host.events.on('mount.released', row => { heard.push(`${row.hook}:${row.cause}`); }, sim.host.scope);
    actRoutes(sim.host).ride?.(player.id, 'mount'); sim.host.step();
    player.health.attributes.health -= 10; sim.host.step();
    expect(sim.riding?.ridden(player.id)).toBeNull();
    expect(heard).toEqual(['thrown:hit']);
  } finally { sim.dispose(); }
});

test('HA17: a row with no jump never leaves the ground on a jump press', () => {
  const sim = createShardfileSim(horseShard({ gaits: GAITS, jump: 0, turn: 90 }), new Map(), { rapier });
  try {
    const player = lead(sim), horse = sim.host.entities.get('fixture.horse:1'); if (horse === undefined) throw new Error('Missing horse');
    actRoutes(sim.host).ride?.(player.id, 'mount'); ride(sim, 0.5, reins(0.3, false));
    const ground = horse.position.y; let top = ground;
    const commands = new Map([[player.id, reins(0.3, false, true)]]);
    for (let i = 0; i < 40; i++) { sim.host.step(commands); top = Math.max(top, horse.position.y); }
    expect(top - ground).toBeLessThan(0.2);
  } finally { sim.dispose(); }
});

test('HA17: a mount that takes two riders seats a passenger behind its driver, who gets off when the driver does', () => {
  const sim = createShardfileSim(horseShard({ gaits: GAITS, riders: 2 }), new Map(), { rapier });
  try {
    const player = lead(sim), routes = actRoutes(sim.host), friend = sim.host.addPlayer('bot:1', { x: 2, y: 0, z: 1 }), third = sim.host.addPlayer('bot:2', { x: 1, y: 0, z: 1 });
    routes.ride?.(player.id, 'mount'); sim.host.step();
    routes.ride?.(friend.id, 'mount');
    expect(sim.riding?.carried(friend.id)?.entityId).toBe('fixture.horse:1');
    routes.ride?.(third.id, 'mount');
    expect(sim.riding?.carried(third.id), 'two riders: no third').toBeNull();
    ride(sim, 1, reins(0.6, false));
    const horse = sim.host.entities.get('fixture.horse:1'); if (horse === undefined) throw new Error('Missing horse');
    expect(Math.hypot(friend.position.x - horse.position.x, friend.position.z - horse.position.z), 'carried along').toBeLessThan(2);
    expect(JSON.stringify(snapshotSimHost(sim.host)), 'the save keeps the passenger').toContain('"passengers"');
    routes.ride?.(player.id, 'dismount'); sim.host.step();
    expect(sim.riding?.carried(friend.id)).toBeNull();
  } finally { sim.dispose(); }
});

test('HA17: a saddle in the bag that fits the mount adds its speed share', () => {
  const run = (bag: Map<string, number>): number => {
    const sim = createShardfileSim(horseShard({ gaits: GAITS, saddles: [{ item: 'saddle.fast', speed: 0.5 }] }), new Map(), { rapier });
    try {
      registerHostBags(sim.host, { of: () => ({ count: id => bag.get(id) ?? 0, take: () => false }) });
      const player = lead(sim); actRoutes(sim.host).ride?.(player.id, 'mount');
      return ride(sim, 2, reins(0.3, false));
    } finally { sim.dispose(); }
  };
  const plain = run(new Map()), saddled = run(new Map([['saddle.fast', 1]]));
  expect(saddled).toBeGreaterThan(plain * 1.3);
});
