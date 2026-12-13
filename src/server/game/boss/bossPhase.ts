import { ScriptBossProfileSchema, type BossProfile } from '@wildshard/format/bossProfiles';
import { EliteScriptLane } from '../ai/brain';
import { bodyBossFight, type BodyBossActor, type HeldBossFight, type HeldBossPorts, type HeldBossRow, type SpawnedBossFight, type SpawnedBossPorts, type SpawnedBossRow } from '../../../shared/game/boss/bodyBoss';
import { createRoamingBossFight } from "../shardfile/phasedBossRoaming";
import type { BossScript } from '@wildshard/engine/ai/BossBrain';
import type { EncounterViews } from '@wildshard/engine/ai/encounterBrain';
import type { Vector3 } from 'three';
import * as v from 'valibot';

/**
 * A boss row's host law (SHARD-PLATFORM SF27): the roaming fight, the fresh-body (spawned) and retained-body (held)
 * checkpoint fights and an admitted AS policy, each picked by its row's pattern. The fixed-arena law the Golden King's
 * room ran is gone (HOST-AUDIT HA18): an arena row runs as its `combat/encounters` brain (`installBrainEncounter`).
 */

/** The shard's view bindings: one function per declared view name, numeric arguments only (positions are world space). */
export type BossViewBinding = EncounterViews;

/** Minimal world-space body for a roaming phased encounter, independent of a rendered model. */
export interface RoamingBossBody {
  readonly entityId: string;
  readonly position: Vector3; readonly lookTarget: Vector3; readonly mem: Record<string, number>; lookWeight: number; yaw: number; hp: number;
  readonly maxHp: number; readonly alive: boolean; herd: number;
  place: (x: number, z: number, yaw: number) => void;
  setMotion: (yaw: number, speed: number, turn: number) => void;
  startAttack: (duration: number) => void; cancelAttack: () => void;
}
/** A lent charge runner; its actual strike law and continuation remain owned by the host. */
export interface RoamingBossLane<B, L> {
  readonly state: string; readonly t: number; readonly busy: boolean;
  idle: () => boolean; start: (a: B, x: number, z: number, tell: number) => void;
  update: (a: B, dt: number, t: number, player: Vector3, hurt: (damage: number) => void) => void;
  cancel: () => void; recoverNow: () => void; snapshot: () => L; restore: (state: L) => void;
}
/** A falling arena hazard, including its deterministic damage accumulator. */
export interface RoamingBossHazard { x: number; z: number; y: number; fallT: number; acc: number }
/** One expanding ring's live state; a host may attach its own view to the same object. */
export interface RoamingBossRing { r: number; on: boolean; hit: boolean; delay: number }
/** One phase's movement, openings, summons and arena changes. */
export interface RoamingBossPhase {
  readonly at: number; readonly beginMode: string; readonly chaseSpeed: number; readonly recoverySeconds: number;
  readonly burstCooldown: number; readonly summons: boolean; readonly rings: number; readonly darkness: boolean;
  readonly enter?: { readonly mode: string; readonly drop?: boolean; readonly summonDelay?: number; readonly resetChain?: boolean; readonly roar?: boolean };
}
/** A stance's policy and damage rule; mode names are authored, not interpreted as content identities. */
export interface RoamingBossMode {
  readonly kind: 'idle'|'intro'|'pursue'|'strike'|'burst'|'wait-rings'|'recover'|'summon'|'lanes'|'dead';
  readonly damage: number;
}
/** Roaming encounters use authored strike clocks, lane chains, falling hazards and roaming adds on the same phasedBoss entry. */
export interface RoamingBossRow<K extends string, A extends string, Q extends string> {
  /** Admitted guest fields; the arena owner applies requests without selecting actions. */
  readonly decision: { readonly mode: string; readonly request: string; readonly rings: string; readonly adds: string; readonly lane: string;
    readonly phase: string; readonly fight: string; readonly modeT: string; readonly strikeCd: string; readonly burstCd: string; readonly summonCd: string; readonly chain: string; readonly modes: readonly string[] };
  readonly kind: 'roaming'; readonly origin: { readonly x: number; readonly z: number };
  readonly phases: readonly RoamingBossPhase[]; readonly modes: Readonly<Record<string, RoamingBossMode>>;
  readonly names: { readonly idle: string; readonly intro: string; readonly dead: string; readonly pursue: string; readonly strike: string; readonly burst: string; readonly wait: string; readonly recover: string; readonly summon: string };
  readonly arena: { readonly entry: number; readonly wall: number; readonly fog: number; readonly leash: number; readonly wallPad: number; readonly clampPad: number; readonly shoveBase: number; readonly shoveGain: number; readonly shoveDistance: number; readonly shoveSpan: number; readonly epsilon: number };
  readonly seal: { readonly inSeconds: number; readonly outSeconds: number; readonly darkIn: number; readonly darkOut: number };
  readonly opening: { readonly mode: string; readonly lanesMode: string; readonly inRate: number; readonly outRate: number; readonly inactiveRate: number };
  readonly damage: { readonly invulnerable: number; readonly weakOpen: number; readonly weakClosed: number; readonly opening: number };
  readonly initial: { readonly strikeCd: number; readonly burstCd: number; readonly summonCd: number };
  readonly recoveryTurn: number;
  readonly reset: { readonly glow: number; readonly strikeCd: number; readonly burstCd: number; readonly summonCd: number; readonly herd: number };
  readonly intro: { readonly short: number; readonly long: number; readonly glowStart: number; readonly glowEnd: number; readonly lookEnd: number; readonly roarAt: number; readonly crossingStep: number; readonly absentHeight: number };
  readonly begin: { readonly glow: number; readonly summonDelay: number }; readonly victoryGlow: number;
  readonly points: { readonly rewardZ: number; readonly rewardY: number; readonly respawnZ: number; readonly respawnYaw: number };
  readonly strike: { readonly id: string; readonly clip: { readonly duration: number; readonly hitPhase: number }; readonly action: A; readonly reach: number; readonly chaseNear: number; readonly chaseTurn: number; readonly turn: number; readonly radius: number; readonly cooldown: number; readonly tell: readonly [number,number,number,number,number]; readonly trauma: number; readonly contactTrauma: number };
  readonly burst: { readonly clip: { readonly duration: number; readonly hitPhase: number }; readonly action: A; readonly after: number; readonly turn: number; readonly radius: number; readonly tell: readonly [number,number,number,number,number]; readonly trauma: number };
  readonly rings: { readonly gap: number; readonly speed: number; readonly trauma: number; readonly strike: string };
  readonly summon: { readonly clip: { readonly duration: number; readonly hitPhase: number }; readonly action: A; readonly count: number; readonly limit: number; readonly cooldown: number; readonly turn: number };
  readonly lanes: { readonly stop: number; readonly speed: number; readonly turn: number; readonly burstRange: number; readonly after: number; readonly tell: number; readonly action: A; readonly batch: number; readonly rest: number; readonly chainRest: number; readonly soundTicks: number; readonly trauma: number };
  readonly adds: { readonly kinds: readonly K[]; readonly radius: number; readonly far: number; readonly near: number; readonly fast: number; readonly slow: number; readonly turn: number; readonly chargeRange: number; readonly rate: number; readonly tell: number; readonly trauma: number; readonly leashPad: number };
  readonly hazards: { readonly count: number; readonly angleStart: number; readonly angleStep: number; readonly angleOffset: number; readonly radius: number; readonly radiusStep: number; readonly fallSeconds: number; readonly every: number; readonly damage: number; readonly strike: string; readonly fromPhase: number };
  readonly sounds: { readonly intro: Q; readonly roar: Q; readonly burst: Q; readonly add: Q; readonly charge: Q };
}
/** The host lends bodies, collision/strike resolvers, separate random streams and named presentation effects. */
export interface RoamingBossPorts<B extends RoamingBossBody, L, R, K extends string, A extends string, Q extends string> {
  readonly player: { readonly position: Vector3; readonly onGround: boolean; shove: (x: number,z: number,speed: number) => void };
  readonly groundAt: (x: number,z: number) => number;
  readonly body: { readonly make: () => B; readonly retire: (a: B) => void; readonly park: (a: B) => void; readonly unpark: (a: B) => void };
  readonly adds: { readonly spawn: (kind: K,x: number,z: number,yaw: number) => B; readonly retire: (a: B) => void; readonly lanes: () => readonly RoamingBossLane<B,L>[] };
  readonly lane: () => RoamingBossLane<B,L>; readonly rings: () => RoamingBossRing[];
  readonly random: { readonly call: { next: () => number; snapshot: () => R; restore: (r: R) => void }; readonly charge: { next: () => number; snapshot: () => R; restore: (r: R) => void } };
  readonly contact: (a: B,strike: string,hit: (damage: number) => void,options?: { readonly ringRadius?: number; readonly airborne?: boolean; readonly origin?: {x: number;y: number;z: number} }) => boolean;
  readonly weakPoint: (p: Vector3) => boolean; readonly hurt: (a: B,damage: number,throughWalls?: boolean) => void;
  readonly trauma: (v: number) => void; readonly shot: (sound: Q,at: Vector3) => void;
  readonly views: {
    readonly glow: (v: number) => void; readonly hung: (on: boolean) => void; readonly focus: (a: B,out: Vector3) => Vector3;
    readonly room: (dt: number,t: number) => void; readonly light: (on: boolean) => void;
    readonly action: (a: B,move: A) => void; readonly roar: (a: B) => void; readonly burst: (a: B) => void;
    readonly hazard: (i: number,f: RoamingBossHazard,t: number,event: 'drop'|'fall'|'land'|'burn'|'out'|'placed') => void;
    readonly add: (a: B,event: 'in'|'out') => void; readonly ring: (i: number,t: number,at: Vector3|null) => void;
    readonly tell: { setTime: (t: number) => void; ring: (x: number,z: number,radius: number,alpha: number) => void; hide: () => void };
  };
}
/** Exact roaming continuation: the serializer names bodies and the host owns lane and RNG schemas. */
export interface RoamingBossState<L,R> {
  body: string|null; present: boolean; sealed: boolean; sealK: number; darkK: number; glow: number; invuln: boolean; lockHp: number; won: boolean;
  phase: number; mode: string; modeT: number; strikeCd: number; burstCd: number; summonCd: number; chain: number; open: number;
  decision?: string;
  lane: L; rings: RoamingBossRing[]; hazards: RoamingBossHazard[];
  adds: {a: string;lane: number;mode: 'approach'|'charge'}[]; addLanes: L[]; rngs: R[];
}
/** A roaming fight exposes live scalar/view state and an exact save/restore port alongside its BossScript. */
export interface RoamingBossFight<B extends RoamingBossBody,L,R> extends BossScript {
  body: B|null; present: boolean; phase: number; mode: string;
  readonly sealK: number; readonly darkK: number; readonly glow: number; readonly open: number; readonly won: boolean;
  readonly hazards: readonly RoamingBossHazard[];
  readonly adds: readonly {a:B;lane:RoamingBossLane<B,L>;mode:'approach'|'charge'}[];
  spawn: () => B;
  setPresent: (on: boolean) => void;
  snapshot: () => RoamingBossState<L,R>;
  restore: (state: RoamingBossState<L,R>,bodies: ReadonlyMap<string,B>) => void;
  damageMul: (body: B,point: Vector3) => number;
}

/** An existing AS policy row, preserving the complete ordered slot/contact/action declaration. */
export type ScriptBossProfile = Extract<BossProfile, { pattern: 'script' }>;
/** The AS host's immutable admitted module bytes and its actual owned random stream. */
export interface ScriptBossPorts { readonly bytes: Uint8Array; readonly random: () => number }

/** One boss declaration selects its native roaming, spawned or held pattern; ports cannot select a different pattern. */
export type BossFightProfile<K extends string = string, A extends string = string, Q extends string = string> =
  | { readonly kind: 'boss'; readonly pattern: 'roaming'; readonly fight: RoamingBossRow<K,A,Q> }
  | { readonly kind: 'boss'; readonly pattern: 'spawned'; readonly fight: SpawnedBossRow }
  | { readonly kind: 'boss'; readonly pattern: 'held'; readonly fight: HeldBossRow };

const bossKind = (kind: unknown): boolean => kind === 'boss';

/** Run roaming strikes, hazards, adds and native lane/RNG continuation without changing their clock. */
export function bossFight<B extends RoamingBossBody,L,R,K extends string,A extends string,Q extends string>(profile: Extract<BossFightProfile<K,A,Q>,{pattern:'roaming'}>, ports: RoamingBossPorts<B,L,R,K,A,Q>): RoamingBossFight<B,L,R>;
/** Run a fresh-body checkpoint pattern with native marks, weather and exact retirement order. */
export function bossFight<B extends BodyBossActor>(profile: Extract<BossFightProfile,{pattern:'spawned'}>, ports: SpawnedBossPorts<B>): SpawnedBossFight<B>;
/** Run a retained-body checkpoint pattern with its native brain restart and absent-body semantics. */
export function bossFight<B extends BodyBossActor>(profile: Extract<BossFightProfile,{pattern:'held'}>, ports: HeldBossPorts<B>): HeldBossFight;
/** Run an admitted existing AS fight policy with its original lane clock, rewind law and command order. */
export function bossFight(profile: ScriptBossProfile, ports: ScriptBossPorts): EliteScriptLane;
/** Strict pattern-to-host resolution happens before allocation, RNG, actor changes or view calls. */
export function bossFight<C extends RoamingBossBody,D extends BodyBossActor,L,R,K extends string,A extends string,Q extends string>(profile: BossFightProfile<K,A,Q>|ScriptBossProfile,ports: RoamingBossPorts<C,L,R,K,A,Q>|SpawnedBossPorts<D>|HeldBossPorts<D>|ScriptBossPorts): RoamingBossFight<C,L,R>|SpawnedBossFight<D>|HeldBossFight|EliteScriptLane {
  if (!bossKind(profile.kind)) throw new Error('Unknown boss row kind');
  if (profile.pattern === 'script' && 'bytes' in ports && ports.bytes instanceof Uint8Array && 'random' in ports && typeof ports.random === 'function') {
    const admitted = v.parse(ScriptBossProfileSchema, profile);
    return new EliteScriptLane(admitted.fight, ports.bytes, ports.random);
  }
  if (profile.pattern === 'roaming' && 'random' in ports && 'body' in ports) return createRoamingBossFight(profile.fight,ports);
  if (profile.pattern === 'spawned' && 'rewardPoint' in ports && 'victory' in ports) return bodyBossFight(profile,ports);
  if (profile.pattern === 'held' && 'brain' in ports) return bodyBossFight(profile,ports);
  throw new Error('Boss row/host policy mismatch');
}

/** Run a roaming phased encounter from its data and actual host ports. */
export function phasedBossFight<B extends RoamingBossBody,L,R,K extends string,A extends string,Q extends string>(row: RoamingBossRow<K,A,Q>,ports: RoamingBossPorts<B,L,R,K,A,Q>): RoamingBossFight<B,L,R> {
  return bossFight({kind:'boss',pattern:'roaming',fight:row},ports);
}
