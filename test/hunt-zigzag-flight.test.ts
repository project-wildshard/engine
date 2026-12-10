// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is a shipped binary.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseRows } from '@wildshard/format/rows';
import { Vector3 } from 'three';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { emptyShardfile } from '../src/shared/host/author';
import { createShardfileSim, prepareShardfileSimRestore } from '../src/server/game/shard/simulation';
import { snapshotSimHost } from '../src/shared/engine/sim/snapshot';
import { huntZig } from '../src/shared/engine/ai/huntPattern';

// HOST-AUDIT HA15: a hunt species' optional zig-zag flight (one zone's old hares ran it): its tuning's `zig` turns
// the run every `every` s, breaking off `spreadMin..spreadMax` off straight away every `stepsMin..stepsMax` turns. Absent, the run is
// straight, as ever; present, it weaves, still gets away, and a save resumes it exactly.
const HUNT = { hp: 10, sightRange: 18, sightRangeGraze: 12, sightCone: 1, hearStill: 2, hearCrouch: 4, hearWalk: 8, hearSprint: 16,
  noticeRate: 0.5, forgetRate: 0.2, alertAt: 0.3, boltAt: 1, freezeMin: 1, freezeMax: 2, relaxAfter: 3, panicDist: 5,
  runSpeed: 8, trotSpeed: 8, fleeMinTime: 1, fleeUntil: 40, fleeUntilMax: 50, fleeMaxTime: 8, lookBack: 2,
  waryTime: 0, waryBoost: 1, herdAlertRadius: 0, herdBoltDelayMin: 0, herdBoltDelayMax: 0, impactSpook: 0, impactAlert: 0 };
const ZIG = { zig: { every: 0.27, stepsMin: 2, stepsMax: 4, spreadMin: -0.7, spreadMax: 0.7, steer: 0.2 } };

function fleeing(zig: boolean) {
  const base = emptyShardfile({ slug: 'zig', name: 'Zig', author: 'Test', revision: 1, seed: 7 });
  const rows = parseRows({ weather: [], days: [], compendiums: [], loot: [], looks: [], strikes: [], species: [{
    id: 'fixture.creature', kind: 'fixture.label', label: 'Fixture', aggressive: false, lockable: true,
    dims: { bodyY: 0.3, bodyHalfLen: 0.2, bodyRadius: 0.2, headRadius: 0.1, legLen: 0.2, feet: [], halfWidth: 0.15 },
    variants: [{ id: 'plain', label: 'Plain', rarity: 'common', weight: 1, scale: [1, 1], hp: 10,
      mods: { speed: 1, chargeDist: 1, damageTaken: 1, chargeDamage: 0, relentless: false } }],
    temperament: { brain: 'hunt', reaction: 'passive', leash: 500, assist: 0, home: { speed: 1, stop: 0 }, tuning: zig ? { ...HUNT, ...ZIG } : HUNT },
    senses: { notice: 9 },
  }] });
  return { ...base, spawn: { x: 0, y: 0, z: 0, yaw: 0 }, rows, creatures: { brains: [], groups: [],
    spawns: [{ id: 'fixture.actor', species: 'fixture.creature', variant: 'plain', brain: null, strike: null, at: [0, 0, 3] as [number, number, number], seed: 9, scale: 1, yaw: 0 }] } };
}

/** Bolt the body with a hit, then the headings (rad off straight away) it runs over `steps` sixtieths. */
async function run(zig: boolean, steps = 420): Promise<{ off: number[]; far: number }> {
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const sim = createShardfileSim(fleeing(zig), new Map(), { rapier });
  try {
    const body = sim.host.entities.get('fixture.actor'); if (body === undefined) throw new Error('Missing body');
    const player = sim.host.nearestPlayer(body.position);
    sim.host.combat.hit({ source: player.health, sourceTags: player.health.tags, target: body.combatActor(), amount: 1, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
    const off: number[] = [];
    let last = body.position.clone();
    for (let i = 0; i < steps; i++) {
      sim.host.step();
      if (i % 6 !== 5) continue;
      const moved = body.position.clone().sub(last), away = body.position.clone().sub(player.position); last = body.position.clone();
      if (moved.length() < 0.05) continue;
      off.push(Math.atan2(Math.sin(Math.atan2(moved.x, moved.z) - Math.atan2(away.x, away.z)), Math.cos(Math.atan2(moved.x, moved.z) - Math.atan2(away.x, away.z))));
    }
    return { off, far: body.position.distanceTo(player.position) };
  } finally { sim.host.dispose(); }
}

test('the zig-zag numbers read whole or not at all', () => {
  expect(huntZig(HUNT, 'k')).toBeNull();
  expect(huntZig({ ...HUNT, ...ZIG }, 'k')).toEqual(ZIG.zig);
  expect(() => huntZig({ ...HUNT, zig: { every: 0.27 } }, 'k')).toThrow(/zig-zag/u);
  expect(() => huntZig({ ...HUNT, zig: { ...ZIG.zig, stepsMin: 0 } }, 'k')).toThrow(/zig-zag/u);
});

test('a zig-zag flight weaves where a plain one runs straight, and both get away', async () => {
  const straight = await run(false), zig = await run(true);
  const spread = (off: number[]): number => Math.max(...off.map(Math.abs));
  expect(straight.off.length).toBeGreaterThan(10); expect(zig.off.length).toBeGreaterThan(10);
  expect(spread(straight.off)).toBeLessThan(0.15);
  expect(spread(zig.off)).toBeGreaterThan(0.3);
  // it turns both ways
  expect(zig.off.some(a => a > 0.2) && zig.off.some(a => a < -0.2)).toBe(true);
  expect(zig.far).toBeGreaterThan(12);
});

test('a save mid-zig-zag resumes the run exactly', async () => {
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')), shard = fleeing(true);
  const first = createShardfileSim(shard, new Map(), { rapier }), resumed = prepareShardfileSimRestore(shard, new Map(), { rapier });
  try {
    const body = first.host.entities.get('fixture.actor'); if (body === undefined) throw new Error('Missing body');
    const player = first.host.nearestPlayer(body.position);
    first.host.combat.hit({ source: player.health, sourceTags: player.health.tags, target: body.combatActor(), amount: 1, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
    for (let i = 0; i < 40; i++) first.host.step();
    resumed.restore(snapshotSimHost(first.host));
    for (let i = 0; i < 120; i++) { first.host.step(); resumed.host.step(); }
    expect(resumed.host.entities.get(body.entityId)?.snapshot()).toEqual(body.snapshot());
    expect(resumed.host.adapters.get('brain.fixture.actor')?.snapshot()).toEqual(first.host.adapters.get('brain.fixture.actor')?.snapshot());
  } finally { resumed.host.dispose(); first.host.dispose(); }
});
