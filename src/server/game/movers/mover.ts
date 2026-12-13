import { test, type Flags } from '@wildshard/engine/world/interact/flags';
import type { Interactable } from '@wildshard/engine/world/interact/types';
import { Vector3 } from 'three';
import { tagOf } from "@wildshard/engine/physics/surface";
import { CharacterMotor } from "@wildshard/engine/physics/CharacterMotor";
import type { Physics } from "@wildshard/engine/physics/Physics";
import { CHUNK_HALF, ENTRY_ASPHALT, ENTRY_WIDTH } from "@wildshard/engine/core/config";
import * as v from "valibot";
import { ScriptHost, type ScriptQuery } from "@wildshard/engine/script/host";
import type { ScriptLanePort } from "@wildshard/engine/script/lane";
import { SCRIPT_PARAMETER_QUERY } from '@wildshard/format/scriptAbi';
import { ScriptWorld } from "@wildshard/engine/script/effects";
import { scriptPhysicsQueries } from "@wildshard/engine/script/queries";
import type { SimHost } from "@wildshard/engine/sim";
import { createShardfileComposedLane, type DeclaredScriptBrainPorts, type DeclaredScriptRoleBinding } from "../shardfile/scriptComposition";
import { verifiedScriptModules, type ShardScriptContent, type ShardScriptPorts } from "../shardfile/scripts";
import type { ScriptRole, ScriptSchedule } from "@wildshard/engine/script/composition";
import type { Scope } from "@wildshard/engine/app/scope";
import { deckOf, KinematicMover } from "@wildshard/engine/physics/mover";
import type { MoverBox, MoverPose } from "@wildshard/format/moverPose";
import { RopeChain } from "@wildshard/engine/physics/ropeChain";
import { MOVER_FIELDS, MOVER_FIELD_RANGES, moverScriptEntities } from "../../../shared/game/shardfile/movers";
import { MoverLifecycle, MoverLifecycleStateSchema, moverEndState, type MoverEndEvent } from '@wildshard/engine/sim/moverLifecycle';
import { doorFrame, doorInput, doorOpenFields, moverDoor, type MoverDoorRows, followBodyInput, followFrame, MoverMechanic, STEER_PROBE, steerFrame, steerGround, steerInput, steerReach, steerStick, type MoverBodyPose, type MoverSteer, type NativeMoverMotion } from '@wildshard/engine/sim/moverMotion';
import { floorBelow } from '@wildshard/engine/physics/query';
import { localWalkingMove } from '@wildshard/engine/player/walk';
import { parseMovers, type MoverData } from "@wildshard/format/movers";
import { carryPrompt } from "../../../shared/game/shardfile/wirePrompts";
import { actRoutes } from "@wildshard/engine/sim/actRoutes";
import { questBooks } from '@wildshard/engine/quest/players';
import { publishScriptBody } from '@wildshard/engine/sim/shardRows';
import type { Cond } from '@wildshard/format/interactTable';
import { QuestFlagGates } from '../../../shared/game/quest/flagGates';

/** One declared entryway as the shardfile states it (a midpoint opening on an edge). */
export interface TerrainEntryway { readonly edge: 'north' | 'east' | 'south' | 'west'; readonly kind?: string | undefined }
/** The walk: lanes per opening, metres walked in, where on the axis the feet start, and the step budget per lane. */
export interface TerrainEntryWalk {
  readonly lanes: number; readonly walk: number; readonly start: number; readonly maxTicks: number;
  /** Optional socket-to-deck flare. Start/walk are distances in from the edge for this profile. */
  readonly ramp?: { readonly at: number; readonly run: number; readonly height: number;
    readonly halfWidths: Readonly<Record<TerrainEntryway['edge'], number>>; readonly stride: number; readonly look: number };
}
/** The player's capsule (the engine's edge walk's). */
/** A point given in a vehicle's own frame (x right, z back), where it stands in the world now. */
function vehiclePoint(entity: { readonly position: readonly [number, number, number]; readonly fields: Readonly<Record<number, number>> }, [x, y, z]: readonly [number, number, number]): [number, number, number] {
  const yaw = entity.fields[MOVER_FIELDS.yaw] ?? 0, cos = Math.cos(yaw), sin = Math.sin(yaw);
  return [entity.position[0] + cos * x + sin * z, entity.position[1] + y, entity.position[2] - sin * x + cos * z];
}
/** HOST-AUDIT HA12: how far a press reaches a door past its leaf's own reach: the server has the body a command behind. */
const DOOR_REACH = 3.4;
type MoverRow = MoverData[number];
type DoorDriver = MoverDoorRows;
/** A row's door driver, if it is a door. */
const doorOf = (row: MoverRow): DoorDriver | undefined => moverDoor(row.driver);
/** The condition a row's press must pass in the presser's own books (J106). */
const pressWhen = (row: MoverRow): Cond | undefined => row.trigger?.kind === 'interact' ? (row.trigger as { readonly when?: Cond }).when : undefined;
type Collider = ReturnType<Physics['world']['getCollider']>;
/** Whether a collider's owner names the baked piece `piece:<id>`. */
function bakedPieceOf(collider: Collider, id: string): boolean {
  const owner = tagOf(collider)?.owner;
  return typeof owner === 'object' && owner !== null && Object.values(owner).includes(`piece:${id}`);
}
/** HA12: a door stands the baked piece of its own id (its old leaf) off: on a fresh world, and on joining a world saved
 *  before it was a mover, whose physics still holds that leaf, shut or swung. */
function retireBakedPiece(physics: Physics, id: string): void {
  physics.world.forEachCollider(collider => { if (bakedPieceOf(collider, id) && collider.isEnabled()) collider.setEnabled(false); });
}
/** HA12: a door's bar, the baked box of its exact shape (a native quest gate's box) that is not the door's own old leaf. */
function barCollider(physics: Physics, door: string, box: NonNullable<MoverDoorRows['bar']>): Collider | null {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-3, cy = (box.yTop + box.yBottom) / 2, hy = (box.yTop - box.yBottom) / 2;
  let found: Collider | null = null;
  physics.world.forEachCollider(collider => {
    const at = collider.translation(), half = collider.halfExtents();
    if (found === null && half !== null && collider.parent() === null && !bakedPieceOf(collider, door) && near(at.x, box.x) && near(at.y, cy) && near(at.z, box.z)
      && near(half.x, box.hw) && near(half.y, hy) && near(half.z, box.hd)) found = collider;
  });
  return found;
}
/** Metres past a carry prompt's radius a press still lands: it is judged a command behind the page. */
const CARRY_REACH = 2;
const CAPSULE = { radius: 0.35, height: 1.8, step: 0.3, maxClimbDeg: 45, snap: 0.2, group: 'PLAYER', blockedBy: ['WORLD'] } as const;

/**
 * An entry proof on a shard's native terrain (SF27): a real player capsule walks `walk` m in from each of the four
 * declared ground entryways, `lanes` lanes across the opening, through the host's own collision world. The engine's edge
 * walk holds every step at y = 0, which only a flat shard meets; here the first `ENTRY_ASPHALT` m (the socket) must be
 * flat at y = 0, and past it the feet follow the admitted heights within 0.15 m on ground no steeper than the capsule
 * climbs. A stall, a fall, a drift out of the lane or an unwalkable slope refuses the proof.
 */
export function proveTerrainEntries(physics: Physics, entryways: readonly TerrainEntryway[], heightAt: (x: number, z: number) => number, spec: TerrainEntryWalk): { lanes: number; steps: number } {
  const ramp = spec.ramp;
  if (ramp !== undefined) {
    if (!Number.isInteger(spec.lanes) || spec.lanes < 2 || spec.lanes > 64 || !Number.isInteger(spec.maxTicks)
      || spec.maxTicks < 1 || spec.maxTicks > 1200 || [spec.start, spec.walk, ramp.at, ramp.run, ramp.height, ramp.stride, ramp.look,
        ...Object.values(ramp.halfWidths)].some(value => !Number.isFinite(value) || value <= 0 || value > CHUNK_HALF)
      || spec.walk <= spec.start || ramp.run < 0.1 || ramp.stride > 1 || ramp.look > 10
      || Object.values(ramp.halfWidths).some(width => width <= CAPSULE.radius)) throw new Error('Invalid bounded entry ramp');
    if (entryways.length !== 4 || entryways.some(entry => entry.kind !== 'socketOverWater')) throw new Error('The ramp entry proof needs four socket-over-water entryways');
  }
  if (ramp === undefined && (entryways.length !== 4 || entryways.some(entry => (entry.kind ?? 'ground') !== 'ground'))) throw new Error('The terrain entry proof needs four ground entryways');
  const motor = new CharacterMotor(physics, CAPSULE), half = ENTRY_WIDTH / 2 - CAPSULE.radius, slope = Math.cos(Math.PI / 4);
  let lanes = 0, steps = 0;
  try {
    if (ramp !== undefined) {
      for (const edge of ['north', 'east', 'south', 'west'] as const) {
        if (!entryways.some(entry => entry.edge === edge)) throw new Error(`Missing ${edge} entryway`);
        const open = half, top = ramp.halfWidths[edge] - CAPSULE.radius;
        // the lane's offset across at `a` metres in: the opening's, narrowing with the ramp's flare to the deck's
        const across = (share: number, a: number): number => {
          const t = Math.min(1, Math.max(0, (a - ramp.at) / ramp.run));
          return share * (open + (top - open) * t);
        };
        const floor = (a: number): number => (a < ramp.at ? 0 : a < ramp.at + ramp.run ? ramp.height * (a - ramp.at) / ramp.run : ramp.height);
        const ns = edge === 'north' || edge === 'south', sign = edge === 'north' || edge === 'east' ? -1 : 1;
        // level space ↔ (in from the edge, across)
        const toWorld = (a: number, c: number): { x: number; z: number } => (ns ? { x: c, z: -sign * CHUNK_HALF + sign * a } : { x: -sign * CHUNK_HALF + sign * a, z: c });
        const inOf = (p: { x: number; z: number }): number => sign * (ns ? p.z : p.x) + CHUNK_HALF;
        const acrossOf = (p: { x: number; z: number }): number => (ns ? p.x : p.z);
        for (let lane = 0; lane < spec.lanes; lane++) {
          const share = -1 + lane * 2 / (spec.lanes - 1), start = toWorld(spec.start, across(share, spec.start));
          const feet = { x: start.x, y: 0.5, z: start.z };
          // dropped from 0.5 m onto the socket first (a capsule started skin-deep in the floor falls through it)
          for (let k = 0; k < 20; k++) { steps++; if (motor.move(feet, { x: 0, y: -0.05, z: 0 }).grounded) break; }
          let stalled = 0, reached = false;
          for (let tick = 0; tick < spec.maxTicks; tick++) {
            const a = inOf(feet);
            if (a >= spec.walk) { reached = true; break; }
            const goal = toWorld(a + ramp.look, across(share, a + ramp.look)), dx = goal.x - feet.x, dz = goal.z - feet.z, d = Math.hypot(dx, dz);
            const result = motor.move(feet, { x: dx / d * ramp.stride, y: -9.81 / 3600, z: dz / d * ramp.stride }); steps++;
            const now = inOf(feet);
            stalled = now - a < ramp.stride * 0.5 ? stalled + 1 : 0;
            const where = `${edge} lane ${String(lane)} at ${now.toFixed(2)} m in`;
            if (stalled >= 5) throw new Error(`Stalled on ramp entry ${where}`);
            if (!result.grounded) throw new Error(`Off the ground on ramp entry ${where}`);
            if (Math.abs(acrossOf(feet) - across(share, now)) > CAPSULE.radius) throw new Error(`Out of its lane on ramp entry ${where}`);
            if (Math.abs(feet.y - floor(now)) > 0.15) throw new Error(`Off the floor on ramp entry ${where}: feet ${feet.y.toFixed(3)} m, floor ${floor(now).toFixed(3)} m`);
            if (now < ENTRY_ASPHALT && result.groundNormalY < 0.99) throw new Error(`Socket not flat on ramp entry ${where}`);
          }
          if (!reached) throw new Error(`Blocked ramp entry ${edge} lane ${String(lane)}: ${String(spec.maxTicks)} steps`);
          lanes++;
        }
      }
      return { lanes, steps };
    }
    for (const edge of ['north', 'east', 'south', 'west'] as const) for (let lane = 0; lane < spec.lanes; lane++) {
      if (!entryways.some(entry => entry.edge === edge)) throw new Error(`Missing the ${edge} entryway`);
      const offset = -half + lane * (2 * half) / (spec.lanes - 1), along = edge === 'north' || edge === 'east' ? spec.start : -spec.start, sign = edge === 'north' || edge === 'east' ? -1 : 1;
      const ns = edge === 'north' || edge === 'south';
      const feet = { x: ns ? offset : along, y: 0.03, z: ns ? along : offset };
      const delta = { x: ns ? 0 : sign * 0.1, y: -9.81 / 3600, z: ns ? sign * 0.1 : 0 };
      let travelled = 0, stalled = 0;
      for (let tick = 0; tick < spec.maxTicks; tick++) {
        if (travelled >= spec.walk) break;
        const before = ns ? feet.z : feet.x;
        const result = motor.move(feet, delta); steps++;
        const advance = sign * ((ns ? feet.z : feet.x) - before);
        travelled += advance; stalled = advance < 0.05 ? stalled + 1 : 0;
        const ground = heightAt(feet.x, feet.z), socket = travelled < ENTRY_ASPHALT - (250 - spec.start);
        if (stalled >= 5 || !result.grounded || Math.abs((ns ? feet.x : feet.z) - offset) > CAPSULE.radius
          || Math.abs(feet.y - ground) > 0.15 || result.groundNormalY < slope || (socket && (ground !== 0 || result.groundNormalY < 0.99))) {
          throw new Error(`Blocked entry ${edge} lane ${String(lane)} at ${travelled.toFixed(2)} m`);
        }
      }
      if (travelled < spec.walk) throw new Error(`Blocked entry ${edge} lane ${String(lane)}: ${String(spec.maxTicks)} steps reached ${travelled.toFixed(2)} m`);
      lanes++;
    }
    return { lanes, steps };
  } finally { motor.dispose(); }
}

/** Transitional standalone composition; a full session injects its existing host and merges entities/rules/queries instead. */
/** WASM-HOST H13: guest (non-native) mover kernels were retired (sharddev 74de3eae); every mover runs its native motion. */
export function admitMovers(data: MoverData): MoverData {
  const rows = parseMovers(data);
  for (const row of rows) if (row.execution !== 'native') throw new Error(`Mover ${row.id} runs a guest kernel: guest movers were retired (WASM-HOST H13); declare execution 'native'`);
  return rows;
}
export function createMoverHost(data: MoverData, _assets: ReadonlyMap<string, Uint8Array>, physicsQueries: ScriptQuery): Promise<ScriptHost> {
  const checked = admitMovers(data);
  return Promise.resolve(new ScriptHost({ world: new ScriptWorld({ fields: MOVER_FIELD_RANGES, archetypes: [], events: [], maxEntities: 32 }, moverScriptEntities(checked)), query: moverQueries(checked, physicsQueries) }));
}

/** Verified extra author modules and host-owned roles share the existing 32-entity mover host. */
export interface MoverRoleComposition { modules: ReadonlyMap<string, Uint8Array>; roles: readonly ScriptRole[]; declarations?: readonly DeclaredScriptRoleBinding[]; schedules?: readonly ScriptSchedule[]; seed: number }
/** Declared constants are read only and selected by the host-owned calling entity; physics queries keep their adapter. */
function moverQueries(data: MoverData, physicsQueries: ScriptQuery): ScriptQuery {
  const parameters = new Map(parseMovers(data).map((m) => [m.entity, [...m.input]]));
  return (kind, input, entity) => {
    if (kind !== SCRIPT_PARAMETER_QUERY) return physicsQueries(kind, input, entity);
    if (input.length !== 8 || input.some((value) => value !== 0)) throw new Error('Declared parameters take no author-selected entity');
    const values = parameters.get(entity); if (values === undefined) throw new Error('Unknown declared parameter entity');
    return [...values];
  };
}

/** Transitional view recipe only; a shard may project published poses but cannot author physics or tick ownership. */
export interface MoverView { pose: (value: MoverPose, fields: Readonly<Record<number, number>>) => void; chain?: RopeChain;
  /** A replay's deck: its collider stands at `at` now, and `next` waits for the physics step after the replay. No view moves. */
  place?: (at: MoverPose, next: MoverPose) => void }
/** Declared rows plus host-owned legacy view callbacks; the platform owns context, world, scripts, scope and fixed systems. */
export interface MoverInstallation {
  flags?: Pick<Flags, 'has' | 'set'>;
  prompts?: Interactable[];
  data: MoverData; modules: ReadonlyMap<string, string>; views?: ReadonlyMap<string, MoverView>; systemId: string;
  shared?: { host: ScriptHost; tick: () => number };
  /** Additional consuming item roles join this installer's single host and tick. Incompatible with an injected shared host. */
  composition?: MoverRoleComposition;
  /** A grid cell's admitted product bytes by module hash (`runtimeFolder(...).assets.retained`): a module present here is
   *  read from them (hash-checked again by {@link createMoverHost}) instead of fetched a second time from `modules`. */
  admitted?: ReadonlyMap<string, Uint8Array>;
  /** Read a declared module through its existing product reader; SHA verification and tick ownership stay here. */
  read?: (hash: string) => Promise<Uint8Array>;
  permissions?: () => ReadonlyMap<string, number>;
  /** Saved flag data is read only at fresh installation, never observed by a render frame. */
  restoreFlags?: ReadonlySet<string>;
  onDispose?: () => void;
  activation?: MoverActivationPorts;
}
/** What every player in the world stands on. A seat with no capsule is not in the world. */
/** SS-MS2a1b: a rider's stick in a vehicle's frame (heading `yaw`), from the command the host read this tick: the world move
 *  the walk would take, split into forward (throttle) and right (turn); boost is the command's sprint or boost (SS-MS2a3: Shift,
 *  or a phone's stick pushed all the way, as sprint is on foot). None without a command. */
export function riderStick(host: Pick<SimHost, 'tickCommand'>, player: string, yaw: number): MoverSteer | undefined {
  const command = host.tickCommand(player); if (command === undefined) return undefined;
  const move = { x: command.moveX, z: command.moveZ };
  if (command.commandVersion === 1 && command.steer !== undefined) localWalkingMove(command.steer, command.yaw, move);
  return steerStick(move, yaw, command.boost === true || command.sprint === true);
}
export function* playerGrounds(host: Pick<SimHost, 'players' | 'parked'>): Generator<CharacterMotor['result']> { for (const player of host.players.values()) if (player.hasMotor && !host.parked.has(player.id)) yield player.motor.result; }
/** Host-owned activation observes real grounded collider ownership and the admitted host shared state. */
export interface MoverActivationPorts {
  ground?: () => Iterable<CharacterMotor['result']>;
  /** SS-MS2a1b: a steer vehicle's rider's stick this tick, in the vehicle's frame (heading `yaw`); the owner when `rider` is absent. */
  steer?: (rider: string | undefined, yaw: number) => MoverSteer | undefined;
  shared?: (field: number) => number | boolean | undefined;
  /** HOST-AUDIT HA17: a follow platform's body by name (a single-body spawn or a runtime actor); undefined while absent. */
  body?: (name: string) => MoverBodyPose | undefined;
  /** HOST-AUDIT HA12: where every player stands, for a door's rearm radius. */
  players?: () => Iterable<{ readonly x: number; readonly y: number; readonly z: number }>;
}
/** The shared script host already owns modules, entity handles and one beginTick per fixed step. */
export interface MoverPorts { lane?: ScriptLanePort; flags?: Pick<Flags, 'has' | 'set'>;
  /** SS13: the book a carry's arrival lands in, by its rider (the lead when absent); undefined when the rider left. */
  riderFlags?: (rider: string | undefined) => Pick<Flags, 'has' | 'set'> | undefined; physics: Physics | (() => Physics); host: ScriptHost; scope: Scope; adopt?: (id: string) => MoverView | undefined; restoring?: boolean; activation?: MoverActivationPorts; restoreFlags?: ReadonlySet<string>;
  /** SS-GP5: each steer vehicle's hull in its own frame (`vehicleHulls`): a kinematic body that rides it, as a platform's boxes do. */
  hulls?: ReadonlyMap<string, readonly MoverBox[]> }
function nativeMotion(row: MoverData[number]): NativeMoverMotion {
  if (row.driver === undefined || row.trigger === undefined) throw new Error('Missing admitted native mover motion');
  return { driver: row.driver, trigger: row.trigger, at: row.at, euler: row.euler, ...(row.track === undefined ? {} : { track: row.track }), ...(row.carry === undefined ? {} : { carry: row.carry }) };
}
// HOST-AUDIT HA13: a row's `view` (the drawn owner its client poses) is no part of a mover's saved role: a room saved
// before a zone names its movers' views restores after it.
function continuationRows(rows: MoverData): MoverData {
  return rows.map(({ execution: _execution, view: _view, ...source }) => {
    const { track: _track, driver, trigger: _trigger, ...compiled } = source;
    return driver?.kind === 'track' || driver?.kind === 'pendulum' || source.restoreFrom !== undefined || source.carry !== undefined ? source : compiled;
  });
}
/** Native handle identity is restored before reconnecting to the replacement world. */
export interface MoverBodyState { id: string; handle: number }
const continuation = v.strictObject({ riders: v.exactOptional(v.pipe(v.array(v.tuple([v.string(), v.string()])), v.maxLength(32))), lifecycle: v.exactOptional(MoverLifecycleStateSchema), pending: v.pipe(v.array(v.tuple([v.string(), v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3))])), v.maxLength(32)),
  bodies: v.pipe(v.array(v.strictObject({ id: v.string(), handle: v.pipe(v.number(), v.finite(), v.minValue(0)) })), v.maxLength(32)) });
export interface MoverRideTransition { readonly riding: boolean; readonly arrived?: 1 | -1; readonly hint?: string }
interface CarryPose { readonly riding: boolean; readonly at: readonly [number, number, number]; readonly yaw: number }
/** Data/script bridge to engine physics; imported code installs nothing, and presentation only reads published state. */
export class MoverRuntime {
  readonly data: MoverData;
  private readonly rideEvents = new Map<string, MoverRideTransition[]>();
  private readonly carryPoses = new Map<string, CarryPose>();
  /** Who rides each carry mover, when it is not the lead (P1-E3.10). A lone player's save never holds one. */
  private readonly riders = new Map<string, string>();
  /** Owner of legacy unnamed carry commands, selected when the native host installs. */
  private nativeOwner = 'actor.player';
  private readonly previousRides = new Map<string, boolean>();
  private readonly flags: Pick<Flags, 'has' | 'set'> | undefined;
  private readonly riderFlags: MoverPorts['riderFlags'];
  readonly chains: Map<string, RopeChain> = new Map<string, RopeChain>();
  private readonly sinks = new Map<string, (pose: MoverPose) => void>();
  /** the presentation-only views (adopted rows), for {@link showRest} */
  private readonly views = new Map<string, (pose: MoverPose) => void>();
  private readonly host: ScriptHost;
  private readonly composed: ScriptLanePort | undefined;
  /** Native item bindings use this already installed host's actor grants and current tick. */
  get scriptHost(): ScriptHost { return this.host; }
  /** The lane it was installed on, where a seat may be taken. */
  get lane(): ScriptLanePort | undefined { return this.composed; }
  private readonly physics: () => Physics;
  private readonly bodies = new Map<string, KinematicMover>();
  private bodyHandles = new Map<string, number>();
  private pending = new Map<string, number>();
  private readonly lifecycle: MoverLifecycle;
  private seedLifecycleOnReconnect = false;
  private readonly activation: MoverActivationPorts;
  private readonly mechanics = new Map<string, MoverMechanic>();
  private readonly hulls: ReadonlyMap<string, readonly MoverBox[]>;
  /** HA12: the per-player bars of the doors whose press is gated (J106). */
  private bars: QuestFlagGates | null = null;
  constructor(data: MoverData, ports: MoverPorts) {
    this.data = admitMovers(data); this.flags = ports.flags; this.riderFlags = ports.riderFlags; this.hulls = ports.hulls ?? new Map();
    for (const row of this.data) if (row.carry?.arrival !== undefined && this.flags === undefined) throw new Error('Mover arrival requires the actual flags owner');
    if (this.data.some(row => doorOf(row) !== undefined) && this.flags === undefined) throw new Error('A door keeps its side in the actual world flags');
    this.host = ports.host; this.composed = ports.lane; this.activation = ports.activation ?? {};
    for (const row of this.data) this.mechanics.set(row.id, new MoverMechanic(nativeMotion(row)));
    this.lifecycle = new MoverLifecycle(this.data.map(row => ({ id: row.id,
      ...(row.atEnd === undefined ? {} : { atEnd: row.atEnd }), ...(row.restoreFrom === undefined ? {} : { restoreFrom: row.restoreFrom }) })));
    if (ports.restoring !== true && this.data.some(row => row.restoreFrom !== undefined) && ports.restoreFlags === undefined) throw new Error('Mover restore requires saved flag data');
    for (const row of this.data) {
      if (row.trigger?.kind === 'stand' && this.activation.ground === undefined) throw new Error('Stand mover requires the real player ground result');
      if (row.trigger?.kind === 'shared') {
        const value = this.activation.shared?.(row.trigger.field);
        if (typeof value !== typeof row.trigger.equals || typeof value === 'number' && !Number.isFinite(value)) throw new Error('Shared mover requires its admitted typed host field');
      }
    }
    const physics = ports.physics; this.physics = typeof physics === 'function' ? physics : () => physics;
    // HA12: a door owns its leaf; a bake that still stands the old one (a zone mid-port) has it stood off before any step
    if (ports.restoring !== true) for (const row of this.data) if (doorOf(row) !== undefined) retireBakedPiece(this.physics(), row.id);
    if (ports.restoring && (ports.adopt !== undefined || this.data.some(row => row.kind === 'chain'))) throw new Error('Native mover restore requires declared platform/static bodies');
    for (const m of this.data) if (ports.host.world.entity(m.entity) === undefined) throw new Error('Missing mover script entity');
    const restored = new Map(this.data.flatMap(row => ports.restoring !== true && row.restoreFrom !== undefined && ports.restoreFlags?.has(row.restoreFrom.flag) === true
      ? [[row.entity, moverEndState(row)] as const] : []));
    if (restored.size > 0) {
      // state() returns detached rows; restore() alone publishes the fully validated replacement.
      const state = this.host.world.state();
      for (const entity of state) {
        const end = restored.get(entity.id);
        if (end !== undefined) { entity.position = end.position; entity.fields = { ...entity.fields, ...end.fields }; }
      }
      this.host.world.restore(state);
    }
    // HA12: a fresh world's door whose flag is up (a page's save, an older room's flags) stands open, as the save left it
    if (ports.restoring !== true) this.openDoors(ports.restoreFlags ?? this.flags);
    for (const row of this.data) this.lifecycle.seed(row.id, this.host.world.entity(row.entity)?.fields ?? {});
    for (const m of this.data) {
      const adopted = ports.adopt?.(m.id);
      if (adopted !== undefined) {
        if (m.carry !== undefined) this.rideEvents.set(m.id, []);
        const chain = adopted.chain; let enabled = m.enabled;
        this.sinks.set(m.id, (pose) => { if (chain !== undefined && enabled !== pose.enabled) { enabled = pose.enabled; chain.setEnabled(enabled); } adopted.pose(pose, this.host.world.entity(m.entity)?.fields ?? {}); });
        this.views.set(m.id, (pose) => { adopted.pose(pose, this.host.world.entity(m.entity)?.fields ?? {}); });
        if (chain !== undefined) this.chains.set(m.id, chain); continue;
      }
      if (m.kind === 'channel' && !this.hulls.has(m.id)) continue;
      if (m.kind === 'chain') { if (m.chain === undefined) throw new Error('Missing chain'); const chain = new RopeChain(this.physics(), m.chain); this.chains.set(m.id, chain); let enabled = m.enabled; chain.setEnabled(enabled); this.sinks.set(m.id, (pose) => { if (enabled !== pose.enabled) { enabled = pose.enabled; chain.setEnabled(enabled); } }); ports.scope.onDispose(() => { chain.dispose(); }); }
      else {
        if (!ports.restoring) { const body = new KinematicMover(this.physics(), this.boxesOf(m), this.pose(m.id), m.id, m.kind === 'static'); deckOf(body, m); this.bodies.set(m.id, body); this.bodyHandles.set(m.id, body.body.handle); }
        this.sinks.set(m.id, pose => { const body = this.bodies.get(m.id); if (body === undefined) throw new Error('Mover native body is not reconnected'); body.setPose(pose); });
        ports.scope.onDispose(() => { this.bodies.get(m.id)?.dispose(); });
      }
    }
  }
  /** HA12: stand each door whose flag `flags` holds up at its open end, through the host's own effect commit (a composed
   *  lane's world takes no wholesale restore). */
  private openDoors(flags: Pick<Flags, 'has'> | undefined): void {
    for (const row of this.data) {
      const door = doorOf(row);
      if (door === undefined || flags?.has(door.flag) !== true) continue;
      const effects = Object.entries(doorOpenFields(row.euler, door.angle)).map(([id, value]) => ({ op: 1, a: Number(id), b: value, c: 0, d: 0 }));
      this.host.world.prepare(effects, row.entity, 0, 0).commit();
    }
  }
  /** Queue a host-validated interact command; scene dispatch resolves the stable mover id, never an arbitrary function export. */
  command(id: string, action: 1 | 2 | 3, player?: string): void {
    const rider = player === this.nativeOwner ? undefined : player;
    const row = this.data.find(m => m.id === id); if (row === undefined) throw new Error('Unknown mover');
    const door = doorOf(row);
    if (door !== undefined) {
      // HA12: a door's side is its world flag, so a press turns the flag (1 toggles, 2 shuts, 3 opens) and the door follows it
      const flags = this.flags; if (flags === undefined) throw new Error('A door keeps its side in the actual world flags');
      flags.set(door.flag, action === 1 ? !flags.has(door.flag) : action === 3); return;
    }
    if (row.carry !== undefined && row.driver?.kind === 'steer') {
      // SS-MS2a1b: a steer vehicle is boarded when free and left only by its own rider
      if (action === 3 || (action === 1 ? this.riding(id) || this.carrying(rider) : !this.riding(id) || this.riders.get(id) !== rider)) return;
      if (action === 1) { if (rider === undefined) this.riders.delete(id); else this.riders.set(id, rider); }
    } else if (row.carry !== undefined) {
      if (this.riding(id) || this.carrying(rider) || action === 3) return;
      if (rider === undefined) this.riders.delete(id); else this.riders.set(id, rider);
    }
    this.pending.set(id, action);
  }
  /** Live ride state is the same entity/command queue the motion host owns. */
  riding(id?: string): boolean {
    const rows = id === undefined ? this.data : this.data.filter(row => row.id === id);
    if (id !== undefined && rows.length === 0) throw new Error('Unknown mover');
    return rows.some(row => row.carry !== undefined && (this.pending.has(row.id) || [1, 0.5].includes(this.host.world.entity(row.entity)?.fields[6] ?? 0)));
  }
  /** Whether `player` (the configured owner when absent) is on a carry mover. */
  carrying(player?: string): boolean { const rider = player === this.nativeOwner ? undefined : player; return this.data.some(row => row.carry !== undefined && this.riders.get(row.id) === rider && this.riding(row.id)); }
  /** View-only edges, including first arrival hints, never an authored update hook. */
  takeRideTransitions(id: string): readonly MoverRideTransition[] { return this.rideEvents.get(id)?.splice(0) ?? []; }
  /** Borrow the same declared prompts on the page; the native command names are the stable mover ids. */
  ridePrompts(): Interactable[] {
    const busy = (): boolean => this.riding(), at = (row: MoverData[number], local: readonly [number, number, number]): Vector3 => new Vector3(...this.promptAt(row, local));
    // a steer vehicle's board prompt shows while it is free and its leave prompt while it is ridden; both ride with it (SS-MS2a1b)
    const shown = (row: MoverData[number], end: number): boolean => row.driver?.kind === 'steer' ? this.riding(row.id) === (end === 1) : !busy();
    return this.data.flatMap(row => row.carry?.prompts.map((prompt, end): Interactable => ({ get position() { return at(row, prompt.at); },
      get radius() { return shown(row, end) ? prompt.radius : 0; }, label: prompt.label,
      wireId: carryPrompt(row.id, end), onInteract: () => { this.command(row.id, end === 0 ? 1 : 2); } })) ?? []);
  }
  /** A carry prompt where it stands now: a steer vehicle's prompts ride with it (SS-MS2a1b), every other carry's are fixed. */
  private promptAt(row: MoverData[number], at: readonly [number, number, number]): readonly [number, number, number] {
    const entity = row.driver?.kind === 'steer' ? this.host.world.entity(row.entity) : undefined;
    return entity === undefined ? at : vehiclePoint(entity, at);
  }
  private publishCarry(row: MoverData[number], entity: NonNullable<ReturnType<ScriptWorld['entity']>>): void {
    const carry = row.carry; if (carry === undefined) return;
    const active = entity.fields[6] ?? 0, riding = active === 1 || active === 0.5, was = this.previousRides.get(row.id) ?? false;
    this.previousRides.set(row.id, riding);
    if (!riding && !was) return;
    const flags = this.riderFlags === undefined ? this.flags : this.riderFlags(this.riders.get(row.id));
    const arrived = active === 0.25 ? 1 : -1, hint = !riding && arrived === 1 && carry.arrival !== undefined && flags?.has(carry.arrival.flag) === false ? carry.arrival.hint : undefined;
    if (!riding && arrived === 1 && carry.arrival !== undefined) flags?.set(carry.arrival.flag);
    const landing = row.driver?.kind === 'steer' ? vehiclePoint(entity, carry.landings[0]) : carry.landings[arrived === 1 ? 1 : 0];
    this.carryPoses.set(row.id, { riding, at: riding ? [entity.position[0], entity.position[1] + carry.seat, entity.position[2]] : landing, yaw: (entity.fields[2] ?? 0) + carry.yaw });
    if (was !== riding) {
      const queue = this.rideEvents.get(row.id); if ((queue?.length ?? 0) >= 2) throw new Error('Mover ride transitions were not consumed');
      queue?.push({ riding, ...(!riding ? { arrived } : {}), ...(hint === undefined ? {} : { hint }) });
    }
  }
  /** The page's actual player receives carry in the mover's fixed phase. */
  carryPlayer(player: { position: Vector3; velocity: Vector3; carried: boolean; yaw: number }): void {
    for (const carry of this.carryPoses.values()) { player.position.set(...carry.at); player.velocity.set(0, 0, 0); player.carried = carry.riding; if (!carry.riding) player.yaw = carry.yaw; }
    this.carryPoses.clear();
  }
  private carryNative(host: SimHost): void {
    for (const [id, carry] of this.carryPoses) {
      const named = this.riders.get(id), seat = named ?? this.nativeOwner, rider = host.players.get(seat);
      if (!carry.riding) this.riders.delete(id);
      // left the world mid-ride, or a parked seat (SS-GP5b: a room clears a lead seat whose hold ran out and parks its body for
      // the next player): the boat goes on without them; a steer vehicle is let go, so another can board it, and so the next
      // player in that seat is not carried off on it
      const steered = carry.riding && this.data.some(row => row.id === id && row.driver?.kind === 'steer');
      if (steered && (rider === undefined || host.parked.has(seat))) { this.pending.set(id, 2); continue; }
      if (rider === undefined) continue;
      rider.position.set(...carry.at); rider.motor.resetAt(rider.position); rider.velocity.y = 0; rider.fall.grounded = false; if (!carry.riding) rider.yaw = carry.yaw;
    }
    this.carryPoses.clear();
  }
  /** Protect ordinary walking while the existing fixed mover lane publishes carry. */
  bindNativeCarry(host: SimHost, owner = 'actor.player'): void {
    if (!this.data.some(row => row.carry !== undefined)) return;
    if (!host.players.has(owner)) throw new RangeError('Unknown native carry owner');
    this.nativeOwner = owner;
    host.events.answer('player.carrying', carried => carried || this.carrying(), host.scope);
    host.leading.push(body => this.carrying(body.id === owner ? undefined : body.id)); // a client's capsule stays out of a boat's way
    const routes = actRoutes(host);
    for (const row of this.data) row.carry?.prompts.forEach(({ at: local, radius }, end) => {
      routes.claims.set(carryPrompt(row.id, end), player => {
        const body = host.players.get(player)?.position, [x, y, z] = this.promptAt(row, local);
        if (body !== undefined && Math.hypot(body.x - x, body.y - y, body.z - z) <= radius + CARRY_REACH) this.command(row.id, end === 0 ? 1 : 2, player === owner ? undefined : player);
        else routes.refused++;
      });
    });
    host.events.answer('player.traversal', dt => {
      const player = host.traversing;
      if (typeof dt !== 'number') return dt;
      if (player === null || player.id === owner) return this.carrying();
      return this.carrying(player.id) ? true : dt;
    }, host.scope);
    host.onStep('movers.carry', () => { this.carryNative(host); }, undefined, 'afterBodies');
  }
  /**
   * HOST-AUDIT HA12: a door's press is a world act named by its id, from a player within reach of its hinge, and passes only when
   * its condition holds in the presser's own books (J106); its flag is shown to every page, which draws its leaf. A gated door's
   * bar stands for every player whose books fail the condition. `restoring`: the bar's collider comes back with the physics.
   */
  bindDoors(host: SimHost, id: string, restoring: boolean): void {
    const doors = this.data.flatMap(row => { const door = doorOf(row); return door === undefined ? [] : [{ row, door }]; });
    if (doors.length === 0) return;
    const books = questBooks(host), routes = actRoutes(host);
    books.show(doors.map(({ door }) => door.flag));
    for (const { row } of doors) {
      const when = pressWhen(row), reach = DOOR_REACH + Math.max(0, ...row.boxes.map(box => Math.hypot(box.x, box.z)));
      routes.claims.set(row.id, player => {
        const body = host.players.get(player);
        if (body === undefined || Math.hypot(body.position.x - row.at.x, body.position.z - row.at.z) > reach) return;
        if (when !== undefined && !test(books.of(player).flags, when)) return;
        this.command(row.id, 1, player);
      });
    }
    const gated = doors.flatMap(({ row, door }) => { const when = pressWhen(row); return when === undefined ? [] : [{ row, door, when }]; });
    books.claim(gated.flatMap(({ when }) => [...when.all ?? [], ...when.any ?? [], ...when.none ?? []]));
    const boxes = new Map(gated.flatMap(({ row, door }) => door.bar === undefined ? [] : [[row.id, door.bar] as const]));
    const bars = gated.flatMap(({ row, when }) => boxes.has(row.id) ? [{ id: `${row.id}.bar`, opensWhen: when, target: { kind: 'piece' as const, piece: row.id } }] : []);
    if (bars.length === 0) return;
    const gates = new QuestFlagGates(host, { gates: bars }, restoring, undefined, door => { const box = boxes.get(door); return box === undefined ? null : barCollider(host.physics, door, box); });
    this.bars = gates;
    host.onStep(`${id}.bars`, () => { gates.sync(); });
  }
  /** HA12: after a restore's physics, the bars find their colliders again. */
  barsRestored(): void { this.bars?.physicsRestored(); }
  /** HA12: whether no player stands within a door's rearm radius of its hinge. */
  private doorClear(row: MoverRow, door: DoorDriver): boolean {
    for (const at of this.activation.players?.() ?? []) if (Math.hypot(at.x - row.at.x, at.y - row.at.y, at.z - row.at.z) <= door.rearm) return false;
    return true;
  }
  /** Read this mover role's ABI input without starting a tick or touching any other script role's allowance. */
  scriptInput(id: string, tick: number, permission = 0): readonly number[] {
    const m = this.data.find(row => row.id === id), e = m === undefined ? undefined : this.host.world.entity(m.entity);
    if (m === undefined || e === undefined) throw new Error('Missing mover');
    let gate = permission;
    if (m.trigger?.kind === 'stand') gate = Number(this.stoodOn(m.id));
    else if (m.trigger?.kind === 'shared') {
      const value = this.activation.shared?.(m.trigger.field);
      if (typeof value !== typeof m.trigger.equals || typeof value === 'number' && !Number.isFinite(value)) throw new Error('Unavailable shared mover field');
      gate = Number(value === m.trigger.equals);
    } else if (m.trigger?.kind === 'interact') gate = permission === m.trigger.permission
      ? m.driver?.kind === 'winch' && m.driver.mode === 'hinge' ? permission : 1 : 0;
    const input = [tick, 1 / 60, this.pending.get(m.id) ?? 0, m.entity, gate, m.input.length,
      e.fields[MOVER_FIELDS.pitch] ?? 0, e.fields[MOVER_FIELDS.yaw] ?? 0, e.fields[MOVER_FIELDS.roll] ?? 0,
      e.fields[MOVER_FIELDS.enabled] ?? 0, e.fields[MOVER_FIELDS.raised] ?? 0, e.fields[MOVER_FIELDS.raising] ?? 0];
    if (m.driver?.kind === 'follow') return [...input, ...followBodyInput(this.activation.body?.(m.driver.body))];
    const door = doorOf(m);
    if (door !== undefined) return [...input, ...doorInput({ open: this.flags?.has(door.flag) === true, clear: this.doorClear(m, door) })];
    if (m.driver?.kind !== 'steer') return input;
    // SS-MS2a1b: the rider's stick (only while ridden) and the ground under the vehicle ride after the common twelve
    const yaw = e.fields[MOVER_FIELDS.yaw] ?? 0, ridden = e.fields[MOVER_FIELDS.raising] === 1;
    const stick = ridden ? this.activation.steer?.(this.riders.get(m.id), yaw) : undefined;
    // SS-GP5: the probe passes through the vehicle's own hull, or it would climb onto itself
    // SS-GP5c: and it climbs no wall: one at its bow stops it
    const probe = m.driver.ground ? steerGround((x, z, fromY) => floorBelow(this.physics(), x, z, fromY, STEER_PROBE.up + STEER_PROBE.down, undefined, collider => tagOf(collider)?.owner !== m.id),
      { x: e.position[0], y: e.position[1], z: e.position[2] }, yaw, steerReach(this.hulls.get(m.id))) : undefined;
    return [...input, ...steerInput(stick, probe?.ground, probe?.blocked)];
  }
  /** Anyone's real ground: one player on a plate holds it down for the room. */
  private stoodOn(id: string): boolean {
    for (const ground of this.activation.ground?.() ?? []) if (ground.grounded && ground.groundCollider !== null && tagOf(ground.groundCollider)?.owner === id) return true;
    return false;
  }
  /** Apply an admitted call once; a composed scheduler already owns execution and the global host tick. */
  publish(id: string, ok: boolean): void {
    if (!this.data.some(row => row.id === id)) throw new Error('Unknown mover');
    this.pending.delete(id);
    if (ok) {
      const row = this.data.find(value => value.id === id), entity = row === undefined ? undefined : this.host.world.entity(row.entity);
      if (entity === undefined) throw new Error('Missing mover publication');
      const published = this.data.find(value => value.id === id); if (published === undefined) throw new Error('Missing mover declaration');
      this.publishCarry(published, entity);
      this.lifecycle.observe(id, entity.fields); this.sinks.get(id)?.(this.pose(id));
    }
  }
  /** Fixed.pre after beginTick, before physics; parameter data and current state are explicit ABI input. */
  step(tick: number, permissions: ReadonlyMap<string, number> = new Map()): void {
    for (const m of this.data) {
      const input = this.scriptInput(m.id, tick, permissions.get(m.id) ?? 0), mechanic = this.mechanics.get(m.id);
      const entity = this.host.world.entity(m.entity); if (entity === undefined || mechanic === undefined) throw new Error('Missing native mover');
      const next = mechanic.step(entity, { tick, dt: 1 / 60, action: input[2] ?? 0, permission: input[4] ?? 0, ...steerFrame(input), ...followFrame(input), ...doorFrame(input) });
      this.host.world.prepare(next.effects, m.entity, 0, 0).commit(); this.publish(m.id, true);
    }
  }
  /** Read the admitted committed endpoint without consulting a render pose. */
  atEnd(id: string): boolean { return this.lifecycle.atEnd(id); }
  /** KA6 consumes these bounded fixed-step edges as named signals, distinct from actor move.done. */
  drainEndEvents(): readonly MoverEndEvent[] { return this.lifecycle.drain(); }
  /** Capture chain poses after the world step, then let the existing bridge renderer interpolate them. */
  capture(): void { for (const chain of this.chains.values()) chain.capture(); }
  /** Published state; no presentation caller may mutate script memory or authoritative fields. */
  pose(id: string): MoverPose {
    const m = this.data.find((row) => row.id === id), e = m === undefined ? undefined : this.host.world.entity(m.entity); if (e === undefined) throw new Error('Unknown mover');
    return { position: { x: e.position[0], y: e.position[1], z: e.position[2] }, euler: { x: e.fields[1] ?? 0, y: e.fields[2] ?? 0, z: e.fields[3] ?? 0 }, enabled: !e.frozen && e.fields[4] === 1 };
  }
  /**
   * Draw every adopted view at its declared rest pose (the row's `at` and `euler`), presentation only: no script memory, no
   * body, no tick. The next fixed step publishes the live poses again. The map bake (scripts/bake-maps.mjs, SF66 / G252)
   * calls it, through the level's debug exposure, in the same task as its render, so a moving deck is drawn where it rests.
   */
  showRest(): void {
    for (const m of this.data) this.views.get(m.id)?.({ position: { x: m.at.x, y: m.at.y, z: m.at.z }, euler: { x: m.euler.x, y: m.euler.y, z: m.euler.z }, enabled: m.enabled });
  }
  /** Whether a row stands in physics as one kinematic body: a platform or static's boxes, or a vehicle's hull (SS-GP5). */
  private bodied(row: MoverData[number]): boolean { return row.kind === 'channel' ? this.hulls.has(row.id) : row.kind !== 'chain'; }
  private boxesOf(row: MoverData[number]): readonly MoverBox[] { return row.kind === 'channel' ? this.hulls.get(row.id) ?? [] : row.boxes; }
  /** After a logical checkpoint load, bring fresh native bodies to the restored published poses without a physics step. */
  resetPublishedPoses(): void { for (const [id, body] of this.bodies) body.resetPose(this.pose(id)); }
  /** Pending interactions are continuation state; the shared host's own adapter owns fields and full Wasm memory/globals. */
  snapshot(resetIds: ReadonlySet<string> = new Set()): readonly (readonly [string, number])[] { return [...this.pending].filter(([id]) => !resetIds.has(id)); }
  /** Restore pending commands only after validating every row, without partial publication. */
  restore(pending: readonly (readonly [string, number])[]): void { if (new Set(pending.map(([id]) => id)).size !== pending.length || pending.some(([id, action]) => !this.data.some((m) => m.id === id) || ![1, 2, 3].includes(action))) throw new Error('Invalid mover commands'); this.pending = new Map(pending); }
  /** Handle-only continuation; native poses and velocities already belong to the host's physics snapshot. */
  snapshotBodies(): MoverBodyState[] { return [...this.bodyHandles].map(([id, handle]) => ({ id, handle })); }
  /** Validate the whole handle table before publishing any new native identity. */
  restoreBodies(rows: readonly MoverBodyState[]): void {
    const ids = this.data.filter(row => this.bodied(row)).map(row => row.id);
    if (rows.length !== ids.length || new Set(rows.map(row => row.id)).size !== rows.length || new Set(rows.map(row => row.handle)).size !== rows.length
      || rows.some(row => !ids.includes(row.id) || !Number.isFinite(row.handle) || row.handle < 0)) throw new Error('Invalid mover native continuation');
    this.bodyHandles = new Map(rows.map(row => [row.id, row.handle]));
  }
  /** Commands and native handles share one bounded adapter; transient lift interactions are not replayed after loading. */
  snapshotState(resetIds: ReadonlySet<string> = new Set()): string { return JSON.stringify({ pending: this.snapshot(resetIds), bodies: this.snapshotBodies(), lifecycle: this.lifecycle.snapshot(), ...(this.riders.size === 0 ? {} : { riders: [...this.riders] }) }); }
  /** Parse all continuation fields atomically, without a command, native mutation or gameplay step. */
  restoreState(text: string): void {
    const saved = v.parse(continuation, JSON.parse(text)), pending = this.pending, handles = this.bodyHandles, lifecycle = this.lifecycle.snapshot(), seed = this.seedLifecycleOnReconnect;
    try {
      this.restore(saved.pending); this.restoreBodies(saved.bodies);
      this.riders.clear(); for (const [mover, rider] of saved.riders ?? []) this.riders.set(mover, rider);
      this.seedLifecycleOnReconnect = saved.lifecycle === undefined;
      if (saved.lifecycle !== undefined) this.lifecycle.restore(saved.lifecycle);
      else this.lifecycle.drain();
    } catch (error) { this.pending = pending; this.bodyHandles = handles; this.lifecycle.restore(lifecycle); this.seedLifecycleOnReconnect = seed; throw error; }
  }
  /** After a restore whose save held none of these movers (a joined step), build their bodies fresh at their published poses. */
  rebuild(): void {
    if (this.data.some(row => row.kind === 'chain')) throw new Error('Unsupported mover native rebuild');
    // no saved script world either: a once-only mover whose restored flag is set stands at its end, as a fresh install puts it
    const ends = new Map(this.data.flatMap(row => row.restoreFrom !== undefined && this.flags?.has(row.restoreFrom.flag) === true ? [[row.entity, moverEndState(row)] as const] : []));
    // HA12: a door stands at the side its restored flag holds, and its old baked leaf goes
    this.openDoors(this.flags);
    for (const row of this.data) if (doorOf(row) !== undefined) retireBakedPiece(this.physics(), row.id);
    if (ends.size > 0) {
      const state = this.host.world.state();
      for (const entity of state) { const end = ends.get(entity.id); if (end !== undefined) { entity.position = end.position; entity.fields = { ...entity.fields, ...end.fields }; } }
      this.host.world.restore(state);
    }
    for (const row of this.data) this.lifecycle.seed(row.id, this.host.world.entity(row.entity)?.fields ?? {});
    this.bodies.clear(); this.bodyHandles.clear();
    for (const row of this.data) {
      if (!this.bodied(row)) continue;
      const body = new KinematicMover(this.physics(), this.boxesOf(row), this.pose(row.id), row.id, row.kind === 'static'); deckOf(body, row);
      this.bodies.set(row.id, body); this.bodyHandles.set(row.id, body.body.handle);
    }
  }
  /** After native world/tag restore, reconnect existing bodies and reset only durable lift road poses. */
  reconnect(resetIds: ReadonlySet<string> = new Set()): void {
    for (const row of this.data) if (row.carry !== undefined) this.previousRides.set(row.id, [1, 0.5].includes(this.host.world.entity(row.entity)?.fields[6] ?? 0));
    if (this.data.some(row => row.kind === 'chain') || [...resetIds].some(id => !this.data.some(row => row.id === id))) throw new Error('Unsupported mover native reconnect');
    const bodies = new Map<string, KinematicMover>();
    for (const row of this.data) {
      if (!this.bodied(row)) continue;
      const handle = this.bodyHandles.get(row.id); if (handle === undefined) throw new Error('Missing mover native continuation');
      const body = new KinematicMover(this.physics(), this.boxesOf(row), this.pose(row.id), row.id, row.kind === 'static', handle); deckOf(body, row);
      bodies.set(row.id, body);
    }
    this.bodies.clear(); for (const [id, body] of bodies) { this.bodies.set(id, body); if (resetIds.has(id)) body.resetPose(this.pose(id)); }
    if (this.seedLifecycleOnReconnect) {
      // Old native saves have no latch state. Seed only after the host world has also restored.
      for (const row of this.data) this.lifecycle.seed(row.id, this.host.world.entity(row.entity)?.fields ?? {});
      this.seedLifecycleOnReconnect = false;
    }
  }
}

const driverFinite = v.pipe(v.number(), v.finite());
const driverEntity = v.strictObject({ id: v.pipe(driverFinite, v.integer(), v.minValue(1), v.maxValue(0x7fffffff)), name: v.pipe(v.string(), v.maxLength(128)),
  position: v.tuple([driverFinite, driverFinite, driverFinite]), fields: v.record(v.string(), driverFinite), frozen: v.boolean(), interactive: v.boolean() });
/** Native composition facts on the existing host: verified modules and actor-bound role aliases are supplied by its session. */
export interface DeclaredMoverComposition { content: Omit<ShardScriptContent, 'sim'> & { sim: Omit<ShardScriptContent['sim'], 'scripts'> }; assets: ReadonlyMap<string, Uint8Array>;
  rules: ShardScriptPorts['rules']; declarations?: readonly DeclaredScriptRoleBinding[] }
/** The mover's field/query role shares its level's host, module union, fuel, events and effect allowances. */
export class MoverScriptDriver {
  readonly data: MoverData;
  readonly world: ScriptWorld;
  readonly nativeMotions: readonly NativeMoverMotion[];
  private readonly contract: string;
  private readonly query: ScriptQuery;
  private readonly resetIds: ReadonlySet<string>;
  private runtime: MoverRuntime | undefined;
  constructor(input: MoverData, physicsQueries: ScriptQuery | Pick<SimHost, 'physics'>, resetIds: readonly string[] = []) {
    const query: ScriptQuery = typeof physicsQueries === 'function' ? physicsQueries : (kind, values, entity) =>
      scriptPhysicsQueries({ physics: physicsQueries.physics, navigation: { closestWalkable: () => null, findPath: () => null }, handle: () => undefined })(kind, values, entity);
    this.data = admitMovers(input); this.query = moverQueries(this.data, query);
    this.resetIds = new Set(resetIds);
    if (this.resetIds.size !== resetIds.length || resetIds.some(id => !this.data.some(row => row.id === id))) throw new Error('Invalid transient mover identity');
    this.nativeMotions = this.data.map(nativeMotion);
    const savedRows = continuationRows(this.data);
    this.contract = JSON.stringify(resetIds.length === 0 ? savedRows : { data: savedRows, resetIds: [...resetIds].sort() });
    this.world = new ScriptWorld({ fields: MOVER_FIELD_RANGES, archetypes: [], events: [], maxEntities: 32 }, moverScriptEntities(this.data));
  }
  /** No events cross into mover entity fields from the numeric/brain role. */
  role(): ScriptRole { return { id: 'mover', world: this.world, query: this.query, events: 'consume', snapshot: () => this.snapshot(), restore: text => { this.restore(text); } }; }
  /** Every due call runs under the existing one beginTick; the runtime only publishes admitted collision poses. */
  schedule(runtime: () => MoverRuntime, permissions: () => ReadonlyMap<string, number> = () => new Map()): ScriptSchedule {
    const rows = new Map(this.data.map(row => [row.entity, row]));
    return { id: 'mover', role: 'mover', bindings: this.data.map(row => ({ module: row.module, entity: row.entity, divisor: 1, motion: nativeMotion(row) })),
      input: (binding, tick) => {
        const row = rows.get(binding.entity); if (row === undefined) throw new Error('Missing mover binding');
        return runtime().scriptInput(row.id, tick, permissions().get(row.id) ?? 0);
      }, committed: (binding, call) => {
        const row = rows.get(binding.entity); if (row === undefined) throw new Error('Missing mover binding');
        runtime().publish(row.id, call.ok);
      },
    };
  }
  /** Compose numeric, mover and optional host-owned roles under one host's aggregate allowances.
   * Extra roles retain their own owner grants and event policy; omitted roles preserve the existing continuation. */
  compose(content: ShardScriptContent, assets: ReadonlyMap<string, Uint8Array>, ports: ShardScriptPorts,
    brains?: DeclaredScriptBrainPorts, permissions: () => ReadonlyMap<string, number> = () => new Map(),
    extra?: { roles: readonly ScriptRole[]; declarations?: readonly DeclaredScriptRoleBinding[]; schedules?: readonly ScriptSchedule[] }): ReturnType<typeof createShardfileComposedLane> {
    return createShardfileComposedLane(content, assets, ports, brains, { roles: [this.role(), ...(extra?.roles ?? [])], nativeMotions: this.nativeMotions, ...(extra?.declarations === undefined ? {} : { declarations: extra.declarations }),
      schedules: [this.schedule(() => { if (this.runtime === undefined) throw new Error('Missing mover runtime'); return this.runtime; }, permissions), ...(extra?.schedules ?? [])] });
  }
  /** Attach native handles to the same host; an explicit drive owns one fixed tick, never another script host. */
  install(sim: SimHost, input: ReturnType<typeof createShardfileComposedLane> | DeclaredMoverComposition, options: { id: string; owner?: string; restoring?: boolean; restoreFlags?: ReadonlySet<string>; activation?: MoverActivationPorts; drive?: boolean; permissions?: () => ReadonlyMap<string, number>; joined?: boolean; hulls?: ReadonlyMap<string, readonly MoverBox[]> }): MoverRuntime {
    if (this.runtime !== undefined) throw new Error('Mover driver is already installed');
    const lane = 'host' in input ? input : this.compose({ ...input.content, sim: { ...input.content.sim, scripts: [...input.assets.keys()] } }, input.assets,
      { rules: input.rules, entities: [], actors: new Map(), query: () => [] }, undefined, options.permissions,
      { roles: [], ...(input.declarations === undefined ? {} : { declarations: input.declarations }) });
    // SS13: a carry's arrival (Pine's islet secret) is the rider's own find, in a room as alone; a player elsewhere hasn't found it
    const arrivals = this.data.flatMap(row => row.carry?.arrival === undefined ? [] : [row.carry.arrival.flag]);
    if (arrivals.length > 0 && sim.players.size > 0) questBooks(sim).claim(arrivals);
    const riderFlags = arrivals.length === 0 ? undefined : (rider: string | undefined): Flags | undefined => {
      if (sim.players.size === 0) return sim.flags;
      const books = questBooks(sim); books.claim(arrivals);
      const player = rider ?? options.owner ?? 'actor.player';
      return sim.players.has(player) ? books.of(player).flags : undefined;
    };
    const runtime = new MoverRuntime(this.data, { lane, flags: sim.flags, ...(riderFlags === undefined ? {} : { riderFlags }), host: lane.host, physics: () => sim.physics, scope: sim.scope,
      ...(options.restoring === undefined ? {} : { restoring: options.restoring }),
      ...(options.restoreFlags === undefined ? {} : { restoreFlags: options.restoreFlags }),
      ...(options.hulls === undefined ? {} : { hulls: options.hulls }),
      activation: { ground: () => playerGrounds(sim), steer: (rider, yaw) => riderStick(sim, rider ?? options.owner ?? 'actor.player', yaw),
        body: name => { const body = sim.entities.get(name); return body === undefined ? undefined : { x: body.position.x, y: body.position.y, z: body.position.z, yaw: body.yaw }; },
        players: () => [...sim.players.values()].map(player => player.position),
        ...options.activation } });
    this.runtime = runtime; runtime.bindNativeCarry(sim, options.owner); runtime.bindDoors(sim, options.id, options.restoring === true);
    for (const row of this.data) publishScriptBody(sim, row.id, () => runtime.pose(row.id));
    // `joined`: a save from before these movers had their step holds none of it, so its world has no bodies to reconnect: build them
    let continued = false;
    const joined = options.joined === true ? { joined: true as const } : {};
    sim.onStep(options.id, () => { if (options.drive === true) lane.step(sim.state.tick); runtime.capture(); }, {
      snapshot: () => runtime.snapshotState(this.resetIds), restore: value => {
        if (typeof value !== 'string') throw new Error('Invalid mover continuation'); runtime.restoreState(value); continued = true;
      }, physicsRestored: () => { if (continued || options.joined !== true) runtime.reconnect(this.resetIds); else runtime.rebuild(); runtime.barsRestored(); continued = false; }, ...joined });
    if (options.drive === true) sim.onStep(`${options.id}.script`, () => undefined, { snapshot: () => lane.snapshot(), restore: value => {
      if (typeof value !== 'string') throw new Error('Invalid script adapter snapshot'); lane.restore(value);
    }, ...joined });
    return runtime;
  }
  /** Typed role state; the owning composition captures module memories and host quotas once. */
  snapshot(): string {
    const initial = new Map(moverScriptEntities(this.data).map(row => [row.id, row]));
    return JSON.stringify({ contract: this.contract, entities: this.world.state().map(row => this.resetIds.has(row.name) ? initial.get(row.id) : row) });
  }
  /** Restore matching entity identities atomically without commands, body movement or script execution. */
  restore(text: string): void {
    const saved = v.parse(v.strictObject({ contract: v.string(), entities: v.pipe(v.array(driverEntity), v.maxLength(32)) }), JSON.parse(text));
    if (saved.contract !== this.contract || saved.entities.length !== this.data.length
      || saved.entities.some(row => !this.data.some(mover => mover.entity === row.id && mover.id === row.name))) throw new Error('Incompatible mover role continuation');
    const initial = new Map(moverScriptEntities(this.data).map(row => [row.id, row]));
    if (saved.entities.some(row => this.resetIds.has(row.name) && JSON.stringify(row) !== JSON.stringify(initial.get(row.id)))) throw new Error('Lift continuation must reset at the road stop');
    this.world.restore(saved.entities);
  }
}

/** Prepare one page composition; mover calls still run in their original fixed.pre phase. */
export async function createComposedMoverHost(data: MoverData, _assets: ReadonlyMap<string, Uint8Array>, physicsQueries: ScriptQuery,
  extra: MoverRoleComposition): Promise<ReturnType<typeof createShardfileComposedLane>> {
  if (!Number.isSafeInteger(extra.seed) || extra.seed < 0) throw new Error('Invalid composed mover seed');
  const driver = new MoverScriptDriver(data, physicsQueries), modules = new Map<string, Uint8Array>();
  for (const [hash, bytes] of await verifiedScriptModules(extra.modules, [...extra.modules.keys()])) modules.set(hash, bytes);
  return createShardfileComposedLane({ identity: { seed: extra.seed }, sim: { scripts: [...modules.keys()], bindings: [], scriptTickDivisor: 1 },
    state: { shared: [], player: [] } }, modules, { rules: { fields: {}, archetypes: [], events: [], maxEntities: 32 }, entities: [], actors: new Map(), query: () => [] },
  undefined, { roles: [driver.role(), ...extra.roles], schedules: extra.schedules ?? [], nativeMotions: driver.nativeMotions, ...(extra.declarations === undefined ? {} : { declarations: extra.declarations }) });
}
