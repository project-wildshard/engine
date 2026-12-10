import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseRows } from '@wildshard/format/rows';
import type { ShardCreatures } from '@wildshard/format/creatures';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { emptyShardfile } from '../src/shared/host/author';
import { createShardfileSim, type ShardfileSimulation } from '../src/server/game/shard/simulation';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import type { SimCommand } from '../src/server/engine/sim';

// HOST-AUDIT HA17: a declared mount fords and swims in the host's declared water, and keeps to its cell.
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
const horseOf = (sim: ShardfileSimulation) => { const a = sim.host.entities.get('fixture.horse:1'); if (a === undefined) throw new Error('Missing horse'); return a; };
/** A pond past z = 20: its rest surface stands 1.5 m over the flat ground, deeper than a horse wades. */
const pond = { surfaceAt: (_x: number, z: number): number | null => z > 20 ? 1.5 : null };

test('HA17: a gallop into declared water slows to the ford gait and swims with its back dry', () => {
  const sim = createShardfileSim(horseShard(), new Map(), { rapier });
  try {
    sim.host.useWater(pond);
    actRoutes(sim.host).ride?.(lead(sim).id, 'mount');
    expect(sim.riding?.ridden(lead(sim).id)).not.toBeNull();
    expect(ride(sim, 2, reins(1, true)), 'dry: a gallop').toBeGreaterThan(GAITS.walk * 2);
    expect(horseOf(sim).position.z).toBeLessThan(20);
    const wet = ride(sim, 6, reins(1, true));
    expect(horseOf(sim).position.z, 'in the pond').toBeGreaterThan(22);
    expect(wet, 'wet: no faster than the ford gait').toBeLessThanOrEqual(GAITS.walk * 1.6 + 0.05);
    expect(horseOf(sim).position.y, 'swimming: held a ford depth under the surface').toBeCloseTo(1.5 - 0.95, 3);
  } finally { sim.dispose(); }
});

test('HA17: with no water declared the same ride keeps its gallop', () => {
  const sim = createShardfileSim(horseShard(), new Map(), { rapier });
  try {
    actRoutes(sim.host).ride?.(lead(sim).id, 'mount');
    ride(sim, 2, reins(1, true));
    expect(ride(sim, 6, reins(1, true))).toBeGreaterThan(GAITS.walk * 2);
    expect(horseOf(sim).position.y).toBeCloseTo(0, 1);
  } finally { sim.dispose(); }
});

test('HA17: the reins stop a mount short of its cell edge', () => {
  const sim = createShardfileSim(horseShard(), new Map(), { rapier });
  try {
    actRoutes(sim.host).ride?.(lead(sim).id, 'mount');
    ride(sim, 40, reins(1, true));
    const z = horseOf(sim).position.z;
    expect(z, 'galloped most of the way').toBeGreaterThan(200);
    expect(z, 'stopped inside the cell').toBeLessThan(250);
    expect(ride(sim, 1, reins(1, true)), 'and stays there').toBeLessThan(0.5);
  } finally { sim.dispose(); }
});
