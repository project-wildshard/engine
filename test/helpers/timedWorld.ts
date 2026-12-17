// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { Vector3 } from 'three';
import * as v from 'valibot';
import { TimedEncountersSchema } from '@wildshard/format/encounterRows';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import { lendTimedBrain, patrolOf, type TimedBrainLoan } from '../../src/server/game/boss/patrolNative';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { timedBrain } from './timedLawReference';
import { fightFile } from '../fixtures/fightRows';
// HOST-AUDIT HA18 (lane f114-pins2): the night's rows file, as the patrol row names it
const nightFile = (product: object): string => fightFile(product, 'nalati.patrol', 'rows');

// HOST-AUDIT HA18 (lane nal-fights): Nalati's night patrol in a room, from its product, run by its old law and by the
// same law as a lent brain, tick for tick from the night's first rider to the dawn (test/encounter-brain-timed-world.test.ts
// lends the TS reference, test/encounter-brain-timed-world-as.test.ts the AS law).
let rapier: Rapier | undefined;
/** The night's rows as the product carries them. */
export async function productRows(): Promise<v.InferOutput<typeof TimedEncountersSchema>> {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  return v.parse(TimedEncountersSchema, await product.json(nightFile(product)));
}
/** The brain's program a world lends: its rows in, the loan's program out. */
export type LentProgram = (rows: v.InferOutput<typeof TimedEncountersSchema>) => TimedBrainLoan['program'];
async function nalati(lent: LentProgram | undefined, snapshot?: string, folder?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = folder ?? builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const night = nightFile(product), rows = v.parse(TimedEncountersSchema, await product.json(night));
  const unlend = lent !== undefined ? lendTimedBrain('nalati.patrol', () => ({ brain: timedBrain(rows.patrol, rows.motion, night),
    program: lent(rows) })) : () => undefined;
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

/** The room's night, both worlds tick for tick (4,200 ticks: two kills, a save mid-line, the dawn); its story. `lent`:
 *  the brain lent to the pinned product; or none, with `folders` naming an off build (old law) and an on build (its own
 *  brain, folded into its weather module: lane nal-fights-2). */
/** `part` (J295, lane f114): one world pair per file, each under CI's 60 s a file: `unbroken` the old law against the
 *  brain, no save; `saved` the brain against its world saved mid-line and stood again, no old law; `all` (the default)
 *  the three worlds at once. `cut` (the 5x rule: a file's local time x5 under 50 s): the save after `saveAfter`, not
 *  600; the night stopped at `stop` (after both strikes), not at 4200. */
export async function timedWorld(lent: LentProgram | undefined, folders: { readonly old?: string; readonly brain?: string } = {},
  part: 'all' | 'unbroken' | 'saved' = 'all', cut: { readonly saveAfter?: number; readonly stop?: number } = {}): Promise<{ riders: number; savedAt: number; shots: number; kills: number }> {
  const withOld = part !== 'saved', withSave = part !== 'unbroken';
  // the old world first, as ever; without it the brain's own world stands in its place for the reads below
  const first = withOld ? await nalati(undefined, undefined, folders.old) : undefined, brain = await nalati(lent, undefined, folders.brain), old = first ?? brain;
  let restored: NativeHeadlessResident | undefined;
  try {
    // the old world runs the old law, the other its brain (lent, or the on build's own)
    // lane f114: from Nalati r25 the pin runs `timed` on and ships no old law, so the pin's own world is the brain's,
    // and the lent law must play it tick for tick; only a named off build is the old law's
    if (withOld && folders.old !== undefined) expect(patrolOf(old.host)?.brain, 'old world').toBeUndefined();
    expect(patrolOf(brain.host)?.brain, 'brain world').toBeDefined();
    for (const { host } of withOld ? [old, brain] : [brain]) { host.addPlayer('bot:1'); void host.dayClock?.set('night'); }
    let riders = 0, savedAt = -1;
    const worlds = (): NativeHeadlessResident[] => [...withOld ? [old] : [], brain, ...(restored === undefined ? [] : [restored])];
    /** The same blow in every world: the player's on the first live rider (a kill, the night's count). */
    const strike = (): void => {
      for (const { host } of worlds()) {
        const rider = patrolOf(host)?.law.riders.find(r => r.a.alive), lead = leadPlayer(host);
        if (rider === undefined) throw new Error('No live rider to strike');
        host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: rider.a.combatActor(), amount: 1000, point: rider.a.position.clone(), dir: new Vector3(0, -1, 0) });
      }
    };
    for (let tick = 0; tick < (cut.stop ?? 4200); tick++) {
      // two riders fall to the player, then the dawn dissolves the rest: the encounter to its end
      if (tick === 1200 || tick === 1500) strike();
      if (tick === 2400) for (const { host } of worlds()) void host.dayClock?.set('dawn');
      if (withOld) old.step([]);
      brain.step([]);
      const a = observe(old), b = observe(brain);
      // the old law's view of a rider's states is all of them; the brain's host reads the two it draws by
      expect({ ...b, riders: b.riders.map(r => ({ ...r, law: undefined })) }, `tick ${tick}`).toEqual({ ...a, riders: a.riders.map(r => ({ ...r, law: undefined })) });
      expect(b.riders.map(r => [r.law['dead'], r.law['dying']]), `states ${tick}`).toEqual(a.riders.map(r => [r.law['dead'], r.law['dying']]));
      riders = Math.max(riders, a.riders.length);
      // the restored world steps from the tick after its save, beside the brain's own
      if (restored !== undefined) { restored.step([]); expect(observe(restored), `restored ${tick}`).toEqual(b); }
      if (withSave && savedAt < 0 && a.riders.length > 0 && tick > (cut.saveAfter ?? 600)) {
        savedAt = tick;
        restored = await nalati(lent, serializeSimSnapshot(snapshotSimHostBytes(brain.host)), folders.brain);
        expect(observe(restored), 'restored as saved').toEqual(b);
      }
    }
    expect(riders).toBeGreaterThan(0);
    if (withSave) expect(savedAt).toBeGreaterThan(0);
    expect(observe(old).kills).toBe(2);
    // the dawn (2400) dissolves the line: a night stopped past it has no rider left
    if ((cut.stop ?? 4200) > 2400) expect(observe(old).riders).toEqual([]);
    return { riders, savedAt, shots: observe(old).shots, kills: observe(old).kills };
  } finally { restored?.dispose(); brain.dispose(); if (withOld) old.dispose(); }
}
