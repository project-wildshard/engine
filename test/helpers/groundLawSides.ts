// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect } from 'vitest';
import type { AnimalSim } from '../../src/shared/engine/entities/AnimalSim';
import { leadPlayer } from '../../src/shared/engine/sim/leadPlayer';
import { shardRows } from '../../src/shared/engine/sim/shardRows';
import { serializeSimSnapshot, snapshotSimHostBytes } from '../../src/shared/engine/sim/snapshot';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { strikeFromData } from '../../src/shared/engine/ai/strikeRows';
import { nativeGroundBossObservation } from '../../src/server/game/boss/native';
import { groundBrainOf, lendGroundBrain } from '../../src/server/game/boss/groundBrain';
import type { SimHost } from '../../src/server/engine/sim';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { serverInputFiles } from '../../src/shared/game/shardfile/serverSkinRigs';
import { builtFolder } from '../../src/test/game/builtFolder';
import { groundLawBrain, groundLawReference, type GroundLawRows } from './groundLawBrain';
import { kingLane, kingLawModule } from './kingLawModule';

// HOST-AUDIT HA18 (lane pine-boss-2): Pine's Antler King, the old ground host (`boss.ground`: `installGroundBoss` over
// `phasedBossRoaming.ts`) against the ground brain (`installGroundBrain` over `groundLawReference`, the law Pine's
// AssemblyScript module twins), on Pine's built product, tick for tick. One pilot stands the lead player in the clearing
// at night, walks a ring through the King's reach and out to the soft wall, strikes him at his ribs and his hide, and
// walks out after the win. A tick's line is everything a page sees of it: the encounter's state, every fight view said,
// the King's and his thralls' bodies (place, facing, health, memory) and the player (place, health).

export const FIGHT = 'pine.king';
const CLEARING = { x: 150, z: -30 };

/** A built Pine product: its folder, its shard file and the asset bytes a server reads. */
export interface PineProduct { readonly product: Awaited<ReturnType<typeof loadHeadlessFolder>>; readonly shard: Awaited<ReturnType<typeof loadHeadlessFolder>>['shardfile']; readonly assets: Map<string, Uint8Array> }
/** Load a built Pine product folder (CI's built product by default). */
export async function pineProduct(directory = builtFolder('pine-hollow')): Promise<PineProduct> {
  const product = await loadHeadlessFolder(directory), shard = product.shardfile, descriptor = outputDescriptor(shard);
  if (descriptor === undefined) throw new Error('Missing admitted pine-hollow output');
  const assets = new Map(serverInputFiles(descriptor.index.files, shard)
    .map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  return { product, shard, assets };
}
const PINE = await pineProduct(), { shard, assets } = PINE;
const rapier: Rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
/** The King's group: his body and his thralls, by id. */
export const GROUP = shard.creatures.spawns.filter(row => row.group === FIGHT).map(row => row.id).sort();

/** The reference law lent to the King's fight (the brain side); returns the call that takes it back. */
export function lendReference(opts: { readonly breakLane?: boolean } = {}): () => void {
  return lendGroundBrain(FIGHT, ask => {
    const lane = (id: string) => { const row = ask.strikes.find(strike => strike.id === id); if (row === undefined) throw new Error(`No lane ${id}`); return strikeFromData(row); };
    const boss = lane(ask.row.lanes.boss), add = lane(ask.row.lanes.add);
    const rows = (host: SimHost | null): GroundLawRows => ({ row: ask.row, weak: ask.binding.weakPoint.radius, seed: ask.seed,
      lanes: { boss: opts.breakLane === true ? { ...boss, motion: { ...boss.motion, speed: (boss.motion?.speed ?? 0) * 1.5 } } : boss, add },
      ground: (x, z) => { if (host === null) throw new Error('No ground before the host'); return host.groundHeightAt(x, z); } });
    return { brain: groundLawBrain(rows(null)), program: host => groundLawReference(rows(host)) };
  });
}

/** A world of Pine's product, fresh or restored from a save. */
export function world(snapshot?: string, pine: PineProduct = PINE): Promise<NativeHeadlessResident> {
  return createNativeHeadlessResident({ shard: pine.shard, assets: pine.assets, rapier, product: pine.product }, snapshot);
}

/** The encounter as either side owns it: its state, phase, attempts and body. */
function encounter(host: SimHost): string {
  const brain = groundBrainOf(host, FIGHT);
  if (brain !== undefined) {
    const { boss, fight } = brain.encounter;
    return `${boss.state} ${boss.phase} ${boss.attempts} ${fight.body()?.entityId ?? '-'} hp${fight.script.hpFrac} sh${fight.script.shielded}`;
  }
  const seen = nativeGroundBossObservation(host, FIGHT);
  if (seen === undefined) throw new Error('No King');
  const owner = seen.boss;
  // the old fight's script, read through its owner (the same BossScript answers)
  return `${owner.state} ${owner.phase} ${owner.attempts} ${seen.fight.body ?? '-'}`;
}
const num = (n: number): string => String(n);
function bodyLine(host: SimHost, id: string): string {
  const a: AnimalSim | undefined = host.entities.get(id); if (a === undefined) throw new Error(`Missing body ${id}`);
  const hidden = (a as { hidden?: boolean }).hidden === true;
  const mem = Object.keys(a.mem).sort().map(key => `${key}=${num(a.mem[key] ?? 0)}`).join(',');
  return `${id} ${[a.position.x, a.position.y, a.position.z, a.yaw, a.hp, a.speed].map(num).join(',')} a${a.alive} h${hidden} ${a.state} k${a.attackPhase} l${a.lookWeight} herd${a.herd} ${mem}`;
}

/** The pilot's state the save must carry: where it is on its walk and whether the fight is won. */
interface Pilot { tick: number; won: number; out: number; lantern: [number, number] | null }

/** One side's run: its lines, a save at `saveAt` (the world saved and a fresh one restored from it). */
export async function play(opts: { readonly saveAt?: number; readonly ticks?: number; readonly product?: PineProduct } = {}): Promise<string[]> {
  let live = await world(undefined, opts.product);
  const lines: string[] = [], pilot: Pilot = { tick: 0, won: -1, out: -1, lantern: null }, end = opts.ticks ?? 9000;
  try {
    const clock = live.host.dayClock; if (clock === undefined) throw new Error('No day');
    clock.phase = 0.95;
    shardRows(live.host).calls.splice(0);
    for (; pilot.tick < end; pilot.tick++) {
      const { host } = live, player = leadPlayer(host), tick = pilot.tick, state = encounter(host).split(' ')[0] ?? '';
      // the walk: by the clearing's edge until the fight; then a ring in and out of his reach, out to the soft wall
      // every 30 s; after the win, a while by his body, then out of the clearing
      const t = tick / 60;
      let x = CLEARING.x, z = CLEARING.z + 4;
      if (pilot.won >= 0 && tick - pilot.won > 600) { x = CLEARING.x; z = CLEARING.z + 150; if (pilot.out < 0) pilot.out = tick; }
      else if (state === 'fight' || state === 'beat' || pilot.won >= 0) {
        // a 30 s cycle: 10 s on the ring, 5 s still by the centre (his sweep and the thralls' charges find the pilot),
        // 3 s on the first lantern standing, 8 s on the ring, 4 s at the soft wall
        const cycle = tick % 1800, r = cycle > 1560 ? 29.5 + (tick % 60) / 30 : 9 + 7 * Math.sin(t * 0.37), a = t * 0.45;
        x = CLEARING.x + r * Math.sin(a); z = CLEARING.z + r * Math.cos(a);
        if (cycle >= 600 && cycle < 900) { x = CLEARING.x + 2; z = CLEARING.z + 1; }
        if (cycle >= 900 && cycle < 1080 && pilot.lantern !== null) [x, z] = pilot.lantern;
      }
      player.position.set(x, host.groundHeightAt(x, z), z); player.velocity.set(0, 0, 0); player.impulse.set(0, 0, 0); player.motor.resetAt(player.position);
      player.health.attributes.health = player.health.attributes.maxHealth;
      // a blow every 30 ticks of the fight, at his ribs then his hide by turns
      const king = host.entities.get('pine.antler-king');
      if (state === 'fight' && king !== undefined && king.alive && tick % 30 === 0) {
        const ribs = (king as { ribsWorld?: (out: Vector3) => Vector3 }).ribsWorld?.(new Vector3()) ?? king.lockPoints?.point(0, new Vector3()) ?? king.position.clone();
        const point = tick % 60 === 0 ? ribs : king.position.clone().setY(king.position.y + 0.5);
        host.combat.hit({ source: player.health, sourceTags: ['actor.player'], target: king.combatActor(), amount: Math.round(king.maxHp * 0.02), point, dir: new Vector3(0, 0, 1) });
      }
      live.step([]);
      const after = encounter(host);
      if (pilot.won < 0 && after.startsWith('victory')) pilot.won = tick;
      const calls = shardRows(host).calls.splice(0), words = calls.map(call => `${call.name}(${call.args.map(num).join(",")})`).join(" ");
      // where the first lantern stands, as its view says (a burning one)
      for (const call of calls) if (call.name === "roaming.hazard" && call.args[0] === 0 && call.args[1] === 3) pilot.lantern = [call.args[3] ?? 0, call.args[5] ?? 0];
      lines.push(`${tick} ${after.split(' hp')[0] ?? ''} || ${words} || ${GROUP.map(id => bodyLine(host, id)).join(' | ')} || p${[player.position.x, player.position.y, player.position.z].map(num).join(',')} hp${player.health.attributes.health}`);
      if (opts.saveAt === tick) {
        const saved = serializeSimSnapshot(snapshotSimHostBytes(host));
        live.dispose(); live = await world(saved, opts.product);
        shardRows(live.host).calls.splice(0);
      }
      if (pilot.out >= 0 && tick - pilot.out > 600) break;
    }
  } finally { live.dispose(); }
  return lines;
}

export function compare(a: readonly string[], b: readonly string[]): void {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) expect({ step: i, line: b[i]?.slice(0, 6000) }).toEqual({ step: i, line: a[i]?.slice(0, 6000) });
}

/** The ask the King's fight makes, taken from one world built with the reference lent. */
async function kingAsk(): Promise<Parameters<Parameters<typeof lendGroundBrain>[1]>[0]> {
  let asked: Parameters<Parameters<typeof lendGroundBrain>[1]>[0] | undefined;
  const back = lendGroundBrain(FIGHT, ask => { asked = ask; return { brain: groundLawBrain(lawRows(ask, null)), program: host => groundLawReference(lawRows(ask, host)) }; });
  try { (await world()).dispose(); } finally { back(); }
  if (asked === undefined) throw new Error('The King asked for no brain');
  return asked;
}
function lawRows(ask: Parameters<Parameters<typeof lendGroundBrain>[1]>[0], host: SimHost | null): GroundLawRows {
  const lane = (id: string) => { const row = ask.strikes.find(strike => strike.id === id); if (row === undefined) throw new Error(`No lane ${id}`); return strikeFromData(row); };
  return { row: ask.row, weak: ask.binding.weakPoint.radius, seed: ask.seed, lanes: { boss: lane(ask.row.lanes.boss), add: lane(ask.row.lanes.add) },
    ground: (x, z) => { if (host === null) throw new Error('No ground before the host'); return host.groundHeightAt(x, z); } };
}

/** HA18 (pine-boss-2): the King's AssemblyScript law (`kingLaw.as`, as Pine ships it) lent in the reference's place;
 *  `breakLane` builds it over a lane half again as fast (a deliberate break). Returns the call that takes it back. */
export async function lendKingLaw(opts: { readonly breakLane?: boolean } = {}): Promise<() => void> {
  const ask = await kingAsk(), rows = lawRows(ask, null), brain = groundLawBrain(rows, 'pine.king.law');
  const boss = kingLane(rows.lanes.boss), add = kingLane(rows.lanes.add);
  const law = await kingLawModule({ row: ask.row, weak: rows.weak, lanes: { boss: opts.breakLane === true ? { ...boss, speed: boss.speed * 1.5 } : boss, add } }, brain, assets);
  return lendGroundBrain(FIGHT, () => ({ brain, program: law.program }));
}
