// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import { Vector3 } from 'three';
import * as v from 'valibot';
import { TimedEncountersSchema } from '@wildshard/format/encounterRows';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../src/shared/engine/sim/snapshot';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import { lendTimedBrain, patrolOf } from '../src/server/game/boss/patrolNative';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { builtFolder } from '../src/test/game/builtFolder';
import { timedBrain, timedReference } from './helpers/timedLawReference';

// HOST-AUDIT HA18 (lane nal-fights): Nalati's night patrol in a room, from its product, run by its old law and by the
// same law as a lent brain (test/helpers/timedLawReference.ts), tick for tick from the night's first rider to the
// dawn: every body (the riders' places, memory and life), each arrow in flight, the shots and hits, the player and the
// world's streams. The brain's world, saved while the line rides and stood again, plays on alike.
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });
async function nalati(brained: boolean, snapshot?: string): Promise<NativeHeadlessResident> {
  const directory = builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rows = v.parse(TimedEncountersSchema, await product.json('combat/timed-encounters.json'));
  const unlend = brained ? lendTimedBrain('nalati.patrol', () => ({ brain: timedBrain(rows.patrol, rows.motion, 'combat/timed-encounters.json'),
    program: (_host, projections) => timedReference(rows.patrol, rows.motion, projections, { phases: rows.phases.patrol, aim: rows.ride.aim }) })) : () => undefined;
  try {
    return await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
  } finally { unlend(); }
}

/** What both worlds must hold alike after a tick. */
function observe(resident: NativeHeadlessResident) {
  const { host } = resident, patrol = patrolOf(host);
  if (patrol === undefined) throw new Error('No patrol');
  const saved = JSON.parse(String(host.adapters.get('nalati.patrol')?.snapshot())) as { flying: unknown; shots: number; hits: number; shooter: unknown; poses: unknown };
  return { tick: host.state.tick, riders: patrol.law.riders.map(r => ({ id: r.a.entityId, variant: r.a.variant, alive: r.a.alive, hidden: r.a.hidden, law: r.law.state })),
    kills: patrol.law.killsTonight, flying: saved.flying, shots: saved.shots, hits: saved.hits, shooter: saved.shooter, poses: saved.poses,
    bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]), rng: host.rng.snapshot(),
    feet: leadPlayer(host).position.toArray(), health: leadPlayer(host).health.snapshot() };
}

test('HA18 timed: the room patrol run by its brain plays the old law tick for tick, saved and stood again mid-line', async () => {
  const old = await nalati(false), brain = await nalati(true);
  let restored: NativeHeadlessResident | undefined;
  try {
    expect(patrolOf(brain.host)?.brain).toBeDefined();
    expect(patrolOf(old.host)?.brain).toBeUndefined();
    for (const { host } of [old, brain]) { host.addPlayer('bot:1'); void host.dayClock?.set('night'); }
    let riders = 0, savedAt = -1;
    const worlds = (): NativeHeadlessResident[] => [old, brain, ...(restored === undefined ? [] : [restored])];
    /** The same blow in every world: the player's on the first live rider (a kill, the night's count). */
    const strike = (): void => {
      for (const { host } of worlds()) {
        const rider = patrolOf(host)?.law.riders.find(r => r.a.alive), lead = leadPlayer(host);
        if (rider === undefined) throw new Error('No live rider to strike');
        host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: rider.a.combatActor(), amount: 1000, point: rider.a.position.clone(), dir: new Vector3(0, -1, 0) });
      }
    };
    for (let tick = 0; tick < 4200; tick++) {
      // two riders fall to the player, then the dawn dissolves the rest: the encounter to its end
      if (tick === 1200 || tick === 1500) strike();
      if (tick === 2400) for (const { host } of worlds()) void host.dayClock?.set('dawn');
      old.step([]); brain.step([]);
      const a = observe(old), b = observe(brain);
      // the old law's view of a rider's states is all of them; the brain's host reads the two it draws by
      expect({ ...b, riders: b.riders.map(r => ({ ...r, law: undefined })) }, `tick ${tick}`).toEqual({ ...a, riders: a.riders.map(r => ({ ...r, law: undefined })) });
      expect(b.riders.map(r => [r.law['dead'], r.law['dying']]), `states ${tick}`).toEqual(a.riders.map(r => [r.law['dead'], r.law['dying']]));
      riders = Math.max(riders, a.riders.length);
      // the restored world steps from the tick after its save, beside the brain's own
      if (restored !== undefined) { restored.step([]); expect(observe(restored), `restored ${tick}`).toEqual(b); }
      if (savedAt < 0 && a.riders.length > 0 && tick > 600) {
        savedAt = tick;
        restored = await nalati(true, serializeSimSnapshot(snapshotSimHostBytes(brain.host)));
        expect(observe(restored), 'restored as saved').toEqual(b);
      }
    }
    expect(riders).toBeGreaterThan(0);
    expect(savedAt).toBeGreaterThan(0);
    expect(observe(old).kills).toBe(2);
    expect(observe(old).riders).toEqual([]);
    console.info(JSON.stringify({ story: 'nal-fights timed world', riders, savedAt, shots: observe(old).shots, kills: observe(old).kills }));
  } finally { restored?.dispose(); brain.dispose(); old.dispose(); }
}, 600_000);
