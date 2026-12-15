/**
 * HOST-AUDIT HA18 (format 0.113): the in-step encounter brain's host. A `combat/encounters` row's `brain` is the zone's
 * module; this calls it inside the fixed step for the encounter's own body and applies its verbs in the same step, in
 * the order written, over the same ports a fixed-arena fight is lent (`EncounterPorts`), so a host that ran the old
 * law runs a brain by swapping one call. The engine keeps the body (spawn, bind, place, motion, attacks, damage),
 * contact (strike rows, driven hazards), the floor and the saves; the module keeps the fight's law and its numbers.
 *
 * Order is the point: the module draws the host's shared stream through the projection's borrowed bank (the
 * stream's Mulberry32 state lent for the call, taken back when the call is kept), the verbs apply after it, and an `again` verb applies what was written and calls the same entry again (its `stage` input), so a host
 * effect that draws the stream (a body standing) falls between the module's draws where the law had it.
 *
 *   const fight = brainFight({ brain, hazards, ground }, program, host.rng.stream('ai'), ports);
 *   fight.script.reset(0);   fight.brain.think(body, context);
 */
import { Ray, Sphere, Vector3 } from 'three';
import * as v from 'valibot';
import { BRAIN_ENTRIES, BRAIN_VERBS, brainFrame, type Brain } from '@wildshard/format/encounterBrain';
import type { Hazard } from '@wildshard/format/bossArena';
import type { Rng } from '@wildshard/format/seededRng';
import type { BossScript, BossState } from '../../../shared/engine/ai/BossBrain';

/** The body an encounter fight drives: the engine's animal (browser or headless) structurally. */
export interface EncounterBody {
  readonly position: Vector3;
  yaw: number;
  /** HA18 (lane elites): the heading the body turns toward (a `yaw` verb's second number 1 sets it with the yaw) */
  desiredYaw?: number;
  /** HA18 (lane elites-2): its height over its ground (an `offset` verb: a pouncer's leap, the ledge it stands on) */
  yOffset?: number;
  hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  hidden: boolean;
  readonly mem: Record<string, number>;
  readonly attackPhase: number;
  readonly scale: number;
  readonly lookTarget: Vector3;
  lookWeight: number;
  startAttack: (seconds: number) => void;
  cancelAttack: () => void;
  setMotion: (yaw: number, speed: number, turn?: number) => void;
  place: (x: number, z: number, yaw: number) => void;
  headWorld: (out: Vector3) => Vector3;
  applyDamage: (amount: number, point: Vector3, dir: Vector3) => boolean;
}
/** The body's brain its species forwards to: the think on its cadence, the per-step act and the damage rule. */
export interface EncounterBodyBrain<A extends EncounterBody> {
  think: (a: A, c: { dt: number; player: Vector3 }) => void;
  act: (a: A, c: { player: Vector3 }) => void;
  damageMul: (a: A, point: Vector3) => number;
}
/** A fight's views by name: each publishes exactly the numbers it is called with. */
export type EncounterViews = Readonly<Record<string, (...args: number[]) => void>>;
/** What an encounter fight is lent: the arena and its floor, the bodies, the target, the hit resolvers, the stream, the
 *  feed and the views. */
export interface EncounterPorts<A extends EncounterBody> {
  readonly arena: {
    /** The walkable height at a world point (the floor included), undefined off the arena. */
    readonly floorAt: (x: number, z: number) => number | undefined;
    /** Pile the floor (arena-local): a mound of radius r rising by dh, capped. */
    readonly pile: (x: number, z: number, r: number, dh: number, cap: number) => void;
    readonly clear: () => void;
    readonly drain: (dt: number, rate: number) => void;
    readonly inArena: (p: Vector3) => boolean;
    readonly seal: (on: boolean) => void;
  };
  readonly body: {
    /** Spawn the fight's body at a world point (footing set). */
    readonly spawn: (x: number, z: number) => A | null;
    /** Out of the fight for good (hidden, out of every list). */
    readonly retire: (a: A) => void;
    readonly bind: (a: A, brain: EncounterBodyBrain<A>) => void;
    /** Shown and footed at the reset (its floor height). */
    readonly ready: (a: A, floorY: number) => void;
  };
  /** Spawn the add for spot `i` at a world point and yaw (HA18 0.115: `quiet`, a roster brain's borrowed rider). */
  readonly spawnAdd: (i: number, x: number, z: number, yaw: number, quiet?: boolean) => A;
  readonly player: { readonly position: Vector3; readonly dash: (x: number, z: number, seconds: number) => void };
  /** The target takes `damage` (through walls for hazards). */
  readonly hurt: (damage: number, throughWalls?: boolean) => void;
  /** Resolve strike `i` from the body (true when it connects; `onHit` deals it). */
  readonly cut: (i: number, a: A, onHit: () => void) => boolean;
  /** Resolve a hazard's contact from a world point (the strike row by name). */
  readonly hazard: (strike: string, from: Vector3, onHit: () => void, opts?: { ringRadius: number }) => void;
  readonly rng: () => number;
  readonly feed: (line: string) => void;
  readonly views: EncounterViews;
  /** Where the reward floats and where a fallen target comes back. */
  readonly rewardPoint: () => Vector3;
  readonly respawnPoint: () => { pos: Vector3; yaw: number };
  /** HA18 (0.114): the target's mount, lent to a brain with `mount` (its `mounted` field, `dismount`, `steed`). */
  readonly mount?: EncounterMount;
  /** HA18 (0.114): the weather, lent to a brain with `weather` (its `storm` field, `bolt`, `sky`). */
  readonly weather?: EncounterWeather;
  /** HA18 (0.114): the posed body, lent to a brain whose `body` is `posed` (no creature is spawned). */
  readonly posed?: EncounterPosed;
  /** HA18 (0.114): the cell field, lent to a brain with a `field` (the host runs its rows and program). */
  readonly field?: EncounterField;
  /** HA18 (0.114): the movers, lent to a brain with `movers` (the host runs their wander laws and their contact). */
  readonly movers?: EncounterMovers;
  /** HA18 (0.114): the encounter's prompt sized and labelled (a brain with a `prompt`; its press is `tie`). */
  readonly prompt?: (radius: number, label: string) => void;
  /** HA18 (0.114): the target moved to a point through its motor (a boundary's hold). */
  readonly hold?: (x: number, z: number) => void;
  /** HA18 (0.114): the encounter's record kept (its kill and its feat). */
  readonly record?: () => void;
  /** HA18 (0.114): a line toasted to the target. */
  readonly toast?: (line: string) => void;
  /** HA18 (0.114): strike row `strike` lands on the target from a world point for `damage` (its shape and cover the
   *  host's), `line` its toast; true when it landed (a brain's `strike` verb). */
  readonly contact?: (strike: string, from: Vector3, damage: number, line: string) => boolean;
  /** HA18 (0.114): the encounter's state (a brain with a `prompt` reads it as its `boss` field). */
  readonly state?: () => BossState;
  /** HA18 (0.114): the encounter armed (disarmed first when `first`) or disarmed (a brain with a `prompt`: its press
   *  arms it, its boundary disarms it). */
  readonly arm?: (on: boolean, first: boolean) => void;
  /** HA18 (0.115): the day clock's night (0 day to 1 deep night), a brain with `presence` reads it. */
  readonly night?: () => number;
  /** HA18 (0.115): the point the frame's head fields read (a body's weak point, its ribs); absent, the body's head. */
  readonly focus?: (a: A, out: Vector3) => Vector3;
  /** HA18 (0.115): a strike row's contact from a body, and a bare blow from one (a brain's `touch` verb). */
  readonly touches?: EncounterTouches<A>;
  /** HA18 (0.115): the target knocked toward a point at a speed, or its x and z set (a brain's `player` verb). */
  readonly shove?: { readonly knock: (x: number, z: number, speed: number) => void; readonly clamp: (x: number, z: number) => void };
  /** HA18 (0.115): the body's own decision row, driven by the fight (a brain with `decision`). */
  readonly decision?: EncounterDecision<A>;
  /** HA18 (0.115): the day clock's phase, its index in the format's day phases (a brain with `day`). */
  readonly dayPhase?: () => number;
  /** HA18 (0.115): the wind at the fight (a brain with `wind`). */
  readonly wind?: () => { readonly x: number; readonly z: number };
  /** HA18 (0.116, lane elites-3): a howler's frame (`howler`): its target's look, crouch and the grass it stands in, and
   *  the body's last hit's time (-1: never) */
  readonly howler?: (body: A) => { readonly lookX: number; readonly lookZ: number; readonly crouched: boolean; readonly grass: number; readonly struck: number };
  /** HA18 (0.115): the arrows the brain's adds loose (a brain with `arrows`): an add's seat, and an arrow flown. */
  readonly arrows?: EncounterArrows<A>;
  /** HA18 (0.115): a body stood at a height, its ground follow off (a flyer's; a brain's `lift` verb). */
  readonly lift?: (a: A, height: number) => void;
  /** HA18 (0.116, lane elites-2): the heading along the host's own path to x, z (its navigation, planned again once the
   *  goal moves or `every` seconds pass), for a brain's `path` verb. */
  readonly path?: (a: A, x: number, z: number, every: number) => number;
}
/** HA18 (0.115): an add's seat, where its arrow leaves (the seat lifted, as the arrows' rows place it), and an arrow flown
 *  from there along the brain's aim, its contact the host's (the rows' strike, damage and cover). */
export interface EncounterArrows<A extends EncounterBody> {
  /** the add's seat (a view said there, the tear) */
  readonly seat: (a: A, out: Vector3) => Vector3;
  /** where its arrow leaves: the seat, lifted as the arrows' rows say */
  readonly from: (a: A, out: Vector3) => Vector3;
  readonly loose: (a: A, from: Vector3, direction: Vector3) => void;
}
/** HA18 (0.115): how a strike row's contact is asked: a ring's radius, the target's footing, a point, a lane's ends. */
export interface EncounterTouch {
  readonly ringRadius?: number;
  /** the target's footing is asked: a jump dodges a strike row that says so (the host reads whether it stands) */
  readonly footing?: true;
  readonly origin?: { readonly x: number; readonly y: number; readonly z: number };
  readonly lane?: readonly [number, number, number, number];
}
/** HA18 (0.115): a strike row (the brain's `strikes` by index) landing on the target from a body (true when it lands;
 *  `hit` deals it), and a bare blow from a body, as that body's own (its creature tags). */
export interface EncounterTouches<A extends EncounterBody> {
  readonly touch: (strike: number, from: A, touch: EncounterTouch, hit: (damage: number) => void) => boolean;
  readonly blow: (from: A, damage: number, throughWalls: boolean) => void;
}
/** HA18 (0.115): the body's own decision row as its fight drives it. */
export interface EncounterDecision<A extends EncounterBody> {
  readonly restart: (a: A) => void;
  readonly fighting: (a: A, on: boolean) => void;
  readonly phase: (a: A, phase: number) => void;
  readonly snapshot: (a: A) => string;
  readonly restore: (a: A, saved: string | undefined) => void;
}
/** HA18 (0.114): the encounter's states as the `boss` field numbers them. */
export const BRAIN_BOSS_STATES: readonly BossState[] = ['dormant', 'armed', 'intro', 'fight', 'beat', 'victory'];
/** HA18 (0.114): a spreading cell field the host owns (its draws on the shared stream where the old law drew): lit at a
 *  point, spread by a step's seconds (what burns out the host draws), the target sensed on a decision's seconds (its
 *  strike and its mount slowed, the host's contact), every burning cell put out, or all cleared. */
export interface EncounterField {
  readonly ignite: (x: number, z: number) => void;
  readonly spread: (dt: number) => void;
  readonly sense: (dt: number) => void;
  readonly out: () => void;
  readonly clear: () => void;
}
/** HA18 (0.114): movers on their own wander laws, the host's: one shown or not at an ease, the shown ones stepped (a
 *  step's seconds, a decision's seconds; one that touches the target strikes it, the host's contact). */
export interface EncounterMovers {
  readonly show: (index: number, shown: boolean, ease: number) => void;
  readonly step: (dt: number, think: number) => void;
}
/** HA18 (0.114): a body that is no creature (a cloud): shown or not, posed by channel name, and its weak point's world
 *  centre (read after the body's channel programs ran this step). */
export interface EncounterPosed {
  readonly show: (on: boolean) => void;
  readonly pose: (channel: string, value: number) => void;
  readonly focus: (out: Vector3) => Vector3;
}
/** HA18 (0.114): an arrow's ray on a posed body's weak point: where it struck, how far, whether the heart was open. */
export interface EncounterHeartHit { readonly point: Vector3; readonly distance: number; readonly open: boolean }
/** HA18 (0.114): a posed body's weak point as the host's targets read it (every answer null without a posed body). */
export interface EncounterHeart {
  /** The nearest strike of a ray within `maxDist` on the weak point, null when it misses or the heart is no target. */
  readonly target: (origin: Vector3, dir: Vector3, maxDist: number) => EncounterHeartHit | null;
  /** The weak point to lock on to and the row's range, null when the heart is no target. */
  readonly lock: () => { readonly position: Vector3; readonly range: number } | null;
  /** An arrow's damage at a point: the brain's `hit` entry; true when it left the body dead. */
  readonly strike: (amount: number, point: Vector3) => boolean;
}
/** HA18 (0.114): the target's seat: whether it rides, the throw out of the saddle, the mount's steadiness moved. */
export interface EncounterMount {
  readonly mounted: () => boolean;
  readonly dismount: () => void;
  readonly steed: (amount: number) => void;
}
/** HA18 (0.114): the weather a brain reads and writes: a storm on, a bolt at a point (the weather's strike event, its
 *  flash, the wildlife told; the host's to raise), the sky forced to its clearing. */
export interface EncounterWeather {
  readonly storm: () => boolean;
  /** the sky's flash as it stands (1 at a bolt, easing out) */
  readonly flash: () => number;
  readonly bolt: (x: number, z: number) => void;
  readonly sky: () => void;
}

const MIN_PUSH = 0.1;
/** The most `again` rounds one entry takes, so a module that never stops asking is refused. */
const MAX_ROUNDS = 16;
const VERB_ARGS = 5;
/** Add slots a frame carries (`add.h.alive`, `add.h.hidden`) when its brain says no `slots` (HA18 0.115). */
const ADD_SLOTS = 16;

/** One verb as written: its id and its five arguments. */
export interface BrainVerb { readonly verb: number; readonly args: readonly [number, number, number, number, number] }

/** What a brain calls: a return program's (or projection's) prepare, its stream borrowed until `accept`. */
export interface BrainProgram {
  readonly prepare: (signal: string, observations: Readonly<Record<string, number>>, random?: Rng) =>
    { readonly values: Readonly<Record<string, number>>; readonly accept: () => void };
}

/** A brain's `actors/return-scripts` module row: the v2 project module its program runs. */
export interface BrainModuleRow {
  readonly id: string; readonly module: string; readonly pages: number; readonly ioBytes: number;
  readonly compilerRevision: number; readonly admissionRevision: number;
}
const byCodeUnit = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
/**
 * HA18 (0.113): a brain's program row, stood from the brain and its module row alone. The brain fixes the frame
 * (`brainFrame`: its fields, the entries, its channels and output room), a projection numbers each list in code-unit
 * order, and the module row names the bytes, so a product ships no program document. A brain with `ground` (0.114) reads the
 * ground under a point: its row declares the projection's ground-height queries, which the owner host answers. Feed it to
 * `ReturnProgram.framed` once the module is lent: it joins the instance another declaration of the module stands.
 */
export function brainProgramRow(brain: Brain, row: BrainModuleRow): { readonly script: object; readonly bytes: ''; readonly v2: object } {
  const frame = brainFrame(brain), [fields = [], signals = [], channels = []] = [frame.fields, frame.signals, frame.channels].map(names => [...names].sort(byCodeUnit));
  const alias = (prefix: string, names: readonly string[]): Record<string, string> => Object.fromEntries(names.map((name, i) => [`${prefix}${String(i)}`, name]));
  const hash = /^blobs\/wasm\/([a-f0-9]{64})\.wasm$/u.exec(row.module)?.[1];
  if (hash === undefined) throw new Error(`Brain module ${row.id} names no v2 module`);
  return {
    script: { id: row.id, abi: '2.0', side: 'sim', module: row.module, source: 'behaviour/brain.as', binding: { encounter: row.id }, pages: row.pages, onFail: 'hold',
      on: ['signal'], tick: null, reads: frame.queries === undefined ? ['field', 'random'] : ['field', 'random', 'groundHeight'], commands: ['channel'], fields: alias('field', fields), signals: alias('signal', signals),
      channels: alias('channel', channels), stateVersion: 1, state: [], params: {} },
    bytes: '',
    v2: { artifact: { abi: 2, minor: 0, compilerRevision: row.compilerRevision, admissionRevision: row.admissionRevision, hash, lane: 'project', pages: row.pages,
      ioBytes: row.ioBytes }, fields, signals, channels, outputCapacity: frame.outputCapacity, ...(frame.queries === undefined ? {} : { queries: frame.queries }),
      // HA18 (0.115, lane nal-fights-2): a brain folded into a batched module stands on its batch's I/O
      ...(frame.batch === undefined ? {} : { batch: frame.batch }), bytes: '' },
  };
}

/** The entry names by their ids, the projection's signals. */
const ENTRY_NAME: ReadonlyMap<number, string> = new Map(Object.entries(BRAIN_ENTRIES).map(([name, id]) => [id, name]));

/**
 * One admitted brain program over its memory columns, on a return projection's v2 frame: `call(entry, frame)` answers
 * one pure call, the host's shared stream lent through the borrowed bank and taken back only when the call is kept
 * (null when the module refused it: no memory, no verb, no draw).
 */
export class EncounterBrainLane {
  readonly brain: Brain;
  private readonly program: BrainProgram;
  private readonly random: Rng;
  private values: number[];
  constructor(brain: Brain, program: BrainProgram, random: Rng) {
    this.brain = brain; this.program = program; this.random = random;
    this.values = brain.memory.map(slot => slot.initial);
  }
  /** The memory columns as they stand. */
  memory(): readonly number[] { return [...this.values]; }
  /** Adopt saved memory columns (a restore), after checking them whole. */
  adopt(values: readonly number[]): void {
    if (values.length !== this.values.length || !values.every(Number.isFinite)) throw new Error('Incompatible encounter brain memory');
    this.values = [...values];
  }
  /** HA18 (0.114): one memory column by its slot's field name (a sim-read slot's source or cell), undefined when none. */
  column(field: string): { readonly get: () => number; readonly set: (value: number) => void } | undefined {
    const at = this.brain.memory.findIndex(slot => slot.field === field);
    if (at === -1) return undefined;
    return {
      get: () => this.values[at] ?? Number.NaN,
      set: value => { if (!Number.isFinite(value)) throw new Error(`Encounter brain memory ${field} takes only finite values`); this.values[at] = value; },
    };
  }
  /** HA18 (0.115): one memory column written by index (a `touch` verb's answer, kept for the next call). */
  write(slot: number, value: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.values.length || !Number.isFinite(value)) throw new Error(`Encounter brain wrote no memory slot ${slot}`);
    this.values[slot] = value;
  }
  /** One call: the entry's signal over the frame plus the memory fields. */
  call(entry: number, frame: Readonly<Record<string, number>>): readonly BrainVerb[] | null {
    const signal = ENTRY_NAME.get(entry);
    if (signal === undefined) throw new Error(`Unknown encounter brain entry ${entry}`);
    const observations: Record<string, number> = { ...frame };
    this.brain.memory.forEach((slot, i) => { observations[slot.field] = this.values[i] ?? slot.initial; });
    let prepared: ReturnType<BrainProgram['prepare']>;
    try { prepared = this.program.prepare(signal, observations, this.random); } catch { return null; }
    const out = prepared.values, verbs: BrainVerb[] = [];
    for (let i = 0; i < this.brain.verbs; i++) {
      const verb = out[`verb.${i}`];
      if (verb === undefined) break;
      const arg = (k: number): number => out[`verb.${i}.${k}`] ?? 0;
      verbs.push({ verb, args: [arg(1), arg(2), arg(3), arg(4), arg(VERB_ARGS)] });
    }
    prepared.accept();
    this.brain.memory.forEach((slot, i) => { const next = out[slot.field]; if (next !== undefined) this.values[i] = next; });
    return verbs;
  }
}

/**
 * HA18 (0.114) G9: a brain's memory as a sim-read slot (`lendSimReadSlot`): a source `group/field` reads the memory slot
 * `group.field`, a cell is the memory slot of its own name, written back for the brain's next call (H18).
 */
export function brainSlot(lane: EncounterBrainLane): { readonly source: (name: string) => number; readonly cell: (name: string) => { value: number } } {
  const column = (field: string): NonNullable<ReturnType<EncounterBrainLane['column']>> => {
    const found = lane.column(field);
    if (found === undefined) throw new Error(`Encounter brain slot reads no memory ${field}`);
    return found;
  };
  return {
    source: name => {
      const at = name.lastIndexOf('/');
      if (at <= 0) throw new Error(`Encounter brain slot source ${name} names no field`);
      return column(`${name.slice(0, at)}.${name.slice(at + 1)}`).get();
    },
    cell: name => {
      const found = column(name);
      return { get value() { return found.get(); }, set value(value: number) { found.set(value); } };
    },
  };
}

/** What a brain fight reads of its encounter row: the brain, its driven hazards and the arena's ground height. */
export interface BrainFightRows {
  readonly brain: Brain;
  readonly hazards: readonly Hazard[];
  /** the height a point off the floor stands at (the arena's own) */
  readonly ground: number;
  /** HA18 (0.115): each of the brain's strikes' shape kind, so a `touch`'s `more` reads as a ring's radius or a lane's ends */
  readonly strikeShapes?: readonly string[];
}

/** A driven hazard's live contact state: its once latch and its cooldown. */
interface DrivenState { latched: boolean; cooldown: number }
/** A live add: its body and the handle the brain names it by. */
interface BrainAdd<A> { readonly a: A; readonly handle: number }

/** A brain fight's continuation: its memory, the host's own latches and handles, and the bodies' identities. */
export interface BrainFightContinuation {
  readonly version: 1; readonly memory: readonly number[]; readonly king: string | null;
  readonly adds: readonly { readonly id: string; readonly handle: number }[];
  readonly hazards: readonly DrivenState[]; readonly shield: boolean; readonly hidden: boolean;
  /** HA18 (0.114): a posed body's health and heart (its pose is the host's, saved with its body) */
  readonly posed?: { readonly hp: number; readonly heart: number };
  /** HA18 (0.115): the body's decision row's own continuation (a brain with `decision`) */
  readonly decision?: string;
}
const finite = v.pipe(v.number(), v.finite());
const count = v.pipe(finite, v.integer(), v.minValue(0));
const identity = v.pipe(v.string(), v.minLength(1), v.maxLength(512));
const ContinuationSchema = v.strictObject({ version: v.literal(1), memory: v.array(finite), king: v.nullable(identity),
  adds: v.array(v.strictObject({ id: identity, handle: count })),
  hazards: v.array(v.strictObject({ latched: v.boolean(), cooldown: finite })),
  shield: v.boolean(), hidden: v.boolean(), posed: v.optional(v.strictObject({ hp: finite, heart: v.picklist([-1, 0, 1]) })), decision: v.optional(v.string()) });

/** A brain fight: the engine's `BossScript`, the body's brain, its bodies and its continuation. */
export interface BrainFight<A extends EncounterBody> {
  readonly script: BossScript;
  readonly brain: EncounterBodyBrain<A>;
  readonly lane: EncounterBrainLane;
  /** HA18 (0.114): the posed body's weak point (answers null without one). */
  readonly heart: EncounterHeart;
  /** HA18 (0.114): an add's share of a hit on it (`scale` the hit body's, the point struck): the brain's `hit` entry with
   *  `flag` its handle + 1; no multiplier is whole damage. */
  readonly addShare: (add: A, scale: number, point: Vector3) => number;
  /** HA18 (0.114): the prompt was pressed (`seat` the presser's, 1 mounted; `standing` the encounter's reward stands
   *  untaken): the brain's `tie` entry, its `flag` 1 when standing. */
  readonly tie: (seat: number, standing?: boolean) => void;
  /** HA18 (0.115): the brain's `presence` entry, each fixed step before the encounter's (a brain with `presence`). */
  readonly presence: (dt: number) => void;
  readonly body: () => A | null;
  readonly adds: () => readonly A[];
  /** HA18 (0.115): ask a roster brain (one with `variants`) for adds (1 one, 2 a line) or to dissolve one (3); returns
   *  the adds it stood in answer. */
  readonly ask: (kind: number, flag: number, at?: { readonly x: number; readonly y: number; readonly z: number }) => readonly A[];
  /** HA18 (0.115): an add's handle (-1: not one of its adds). */
  readonly addHandle: (add: A) => number;
  readonly continuation: (identify: (body: A) => string) => BrainFightContinuation;
  readonly restore: (saved: unknown, find: (id: string) => A | null) => void;
  /** HA18 (lane elites): call an entry with the numbers its host keeps (an elite's tick: its clock, and its fight and
   *  leash as flag bits), applying its verbs as every entry's. */
  readonly call: (entry: number, arg: number, flag: number, dt: number) => void;
  /** HA18 (lane elites): the host took the body back (an elite out of the world); the fight has none until its law
   *  stands one again (a `body` verb). */
  readonly release: () => void;
  /** HA18 (lane elites-2): the host stood the body itself (an elite roster's lair) and hands it to the fight, bound. */
  readonly adopt: (body: A) => void;
}

/**
 * Run an encounter's brain over the host's bodies, strikes, floor and views. Every port call keeps the order the
 * module wrote its verbs in; a refused call changes nothing (the body stands still that step, a refused hit deals none).
 */
export function brainFight<A extends EncounterBody>(rows: BrainFightRows, program: BrainProgram, random: Rng, ports: EncounterPorts<A>): BrainFight<A> {
  const { brain, ground } = rows;
  const slots = brain.slots ?? ADD_SLOTS;
  const driven = rows.hazards.filter(row => row.drive === 'brain');
  const state: DrivenState[] = driven.map(() => ({ latched: false, cooldown: 0 }));
  let king: A | null = null, adds: BrainAdd<A>[] = [], shield = false;
  const _p = new Vector3(), _h = new Vector3(), _down = new Vector3(0, -1, 0), _focus = new Vector3();
  const floorAt = (x: number, z: number): number => ports.arena.floorAt(x, z) ?? ground;
  const lane = new EncounterBrainLane(brain, program, random);
  const { mount, weather } = ports;
  if (brain.mount === true && mount === undefined) throw new Error('Encounter brain names a mount it was not lent');
  if (brain.weather !== undefined && weather === undefined) throw new Error('Encounter brain names a weather it was not lent');
  // a posed body: no creature; its health and heart are the brain's (`hp`, `heart`: 1 open, 0 shut, -1 no target)
  // HA18 (0.115): a brain with no body (`none`) stands only adds; its body verbs move an add `who` names
  const shape = brain.body?.kind === 'posed' ? brain.body : undefined, posed = ports.posed, bodiless = brain.body?.kind === 'none';
  if (shape !== undefined && posed === undefined) throw new Error('Encounter brain names a posed body it was not lent');
  const cloud = shape === undefined || posed === undefined ? null : { shape, port: posed, hp: shape.hp, heart: -1 };
  if (brain.field !== undefined && ports.field === undefined) throw new Error('Encounter brain names a field it was not lent');
  if (brain.movers !== undefined && ports.movers === undefined) throw new Error('Encounter brain names movers it was not lent');
  if (brain.prompt !== undefined && ports.prompt === undefined) throw new Error('Encounter brain names a prompt it was not lent');
  /** A piece's port, refused when the brain never named the piece (or the host never lent it). */
  const lent = <P>(named: boolean, port: P | undefined, what: string): P => {
    if (!named || port === undefined) throw new Error(`Encounter brain wrote a ${what} verb without its ${what}`);
    return port;
  };
  const fieldPort = (): EncounterField => lent(brain.field !== undefined, ports.field, 'field');
  const moversPort = (): EncounterMovers => lent(brain.movers !== undefined, ports.movers, 'movers');
  const seat = (): EncounterMount => { if (brain.mount !== true || mount === undefined) throw new Error('Encounter brain wrote a mount verb without its mount'); return mount; };
  const sky = (): EncounterWeather => { if (brain.weather === undefined || weather === undefined) throw new Error('Encounter brain wrote a weather verb without its weather'); return weather; };
  // the body's brain, set once it is built below; the body verb binds it
  const bound = {} as { brain: EncounterBodyBrain<A> };
  /** A view called with exactly the count of numbers the brain gave (the page binding publishes what it is given). */
  const view = (index: number, numbers: number, args: readonly number[]): void => {
    const name = brain.views[index], fn = name === undefined ? undefined : ports.views[name];
    if (fn === undefined) throw new Error(`Encounter brain called an unbound view ${index}`);
    if (!Number.isInteger(numbers) || numbers < 0 || numbers > args.length) throw new Error(`Encounter brain view ${name} wants ${numbers} numbers`);
    fn(...args.slice(0, numbers));
  };

  /** The fields of one call: the entry's argument and flag, the body, its head, the target, the floor, marks, adds. */
  const inputs = (arg: number, flag: number, dt: number, stage: number, hit?: Vector3): Record<string, number> => {
    const pl = ports.player.position, k = king;
    const frame: Record<string, number> = { arg, flag, dt, stage, present: k === null ? 0 : 1, playerX: pl.x, playerY: pl.y, playerZ: pl.z,
      floorPlayer: floorAt(pl.x, pl.z), addsAlive: adds.filter(row => row.a.alive).length };
    if (k !== null) {
      if (ports.focus === undefined) k.headWorld(_h); else ports.focus(k, _h);
      Object.assign(frame, { bodyX: k.position.x, bodyY: k.position.y, bodyZ: k.position.z, bodyYaw: k.yaw, hp: k.hp, maxHp: k.maxHp,
        alive: k.alive ? 1 : 0, hidden: k.hidden ? 1 : 0, attackPhase: k.attackPhase, scale: k.scale, headX: _h.x, headY: _h.y, headZ: _h.z,
        floorBody: floorAt(k.position.x, k.position.z) });
      brain.marks.forEach((field, i) => { frame[`mark.${i}`] = k.mem[field] ?? 0; });
    }
    if (cloud !== null) {
      cloud.port.focus(_h);
      Object.assign(frame, { present: 1, hp: cloud.hp, maxHp: cloud.shape.hp, alive: cloud.hp > 0 ? 1 : 0, headX: _h.x, headY: _h.y, headZ: _h.z });
    }
    if (hit !== undefined) Object.assign(frame, { hitX: hit.x, hitY: hit.y, hitZ: hit.z });
    if (brain.mount === true && mount !== undefined) frame['mounted'] = mount.mounted() ? 1 : 0;
    if (brain.weather !== undefined && weather !== undefined) { frame['storm'] = weather.storm() ? 1 : 0; frame['flash'] = weather.flash(); }
    if (brain.prompt !== undefined || brain.presence === true) frame['boss'] = BRAIN_BOSS_STATES.indexOf(lent(true, ports.state, 'state')());
    if (brain.presence === true) frame['night'] = lent(true, ports.night, 'night')();
    if (brain.day === true) frame['dayPhase'] = lent(true, ports.dayPhase, 'day')();
    if (brain.wind === true) { const wind = lent(true, ports.wind, 'wind')(); frame['windX'] = wind.x; frame['windZ'] = wind.z; }
    if (brain.howler === true && k !== null) {
      const seen = lent(true, ports.howler, 'howler')(k);
      Object.assign(frame, { lookX: seen.lookX, lookZ: seen.lookZ, crouched: seen.crouched ? 1 : 0, grass: seen.grass, struck: seen.struck });
    }
    for (const row of adds) { frame[`add.${row.handle}.alive`] = row.a.alive ? 1 : 0; frame[`add.${row.handle}.hidden`] = row.a.hidden ? 1 : 0; }
    // HA18 (0.114): a brain that tracks its first `track` add slots reads each one's ground position (the riders' law)
    if (brain.track !== undefined) for (const row of adds) if (row.handle < brain.track) { frame[`add.${row.handle}.x`] = row.a.position.x; frame[`add.${row.handle}.z`] = row.a.position.z; }
    // HA18 (0.115): a brain with presence reads its tracked adds' heights too (a thrall's view says where it stands)
    if (brain.track !== undefined && brain.presence === true) for (const row of adds) if (row.handle < brain.track) frame[`add.${row.handle}.y`] = row.a.position.y;
    return frame;
  };

  /** A driven hazard placed this step: its contact by its rule and its push (a burn on the body is the brain's `wound`). */
  const placeHazard = (index: number, cx: number, cz: number, radius: number, dt: number): void => {
    const row = driven[index], live = state[index];
    if (row === undefined || live === undefined) throw new Error('Encounter brain placed an undeclared hazard');
    const pl = ports.player.position, dp = Math.hypot(pl.x - cx, pl.z - cz), ring = row.shape === 'ring';
    const inside = ring ? Math.abs(dp - radius) < (row.band ?? 0) : dp < radius;
    const clear = row.jump === undefined || pl.y - floorAt(pl.x, pl.z) < row.jump;
    const damage = row.damage ?? 0, options = ring ? { ringRadius: radius } : undefined;
    const strike = (): void => { ports.hazard(row.strike, _p.set(cx, pl.y, cz), () => { ports.hurt(damage, true); }, options); };
    let touched = false;
    if (row.once === true) {
      if (!live.latched && inside && clear) { live.latched = true; touched = true; }
    } else if (row.every !== undefined) {
      live.cooldown -= dt;
      if (live.cooldown <= 0 && inside && clear) { live.cooldown = row.every; touched = true; }
    } else if (row.chance !== undefined) touched = inside && clear && ports.rng() < dt * row.chance;
    if (touched) {
      strike();
      if (row.push !== undefined) {
        const l = Math.max(MIN_PUSH, dp);
        ports.player.dash((pl.x - cx) / l * row.push.speed, (pl.z - cz) / l * row.push.speed, row.push.seconds);
      }
    }
  };

  /** HA18 (0.115): a strike row's contact from the body or an add (a lane's ends, a ring's radius or a point from the
   *  `more` after it), dealt as that body's own blow; or a bare blow (strike -1). Whether it landed goes to a memory slot. */
  const touch = (strike: number, who: number, slot: number, damage: number, flags: number, more: readonly number[] | undefined): void => {
    const port = lent(true, ports.touches, 'touch');
    const from = who === 0 ? king : adds.find(row => row.handle === who - 1)?.a ?? null;
    if (from === null) { if (slot > 0) lane.write(slot - 1, 0); return; }
    const through = (flags & 1) !== 0;
    if (strike < 0) { port.blow(from, damage, through); if (slot > 0) lane.write(slot - 1, 1); return; }
    const kind = rows.strikeShapes?.[strike];
    const [m0 = 0, m1 = 0, m2 = 0, m3 = 0] = more ?? [];
    const asked: EncounterTouch = {
      ...((flags & 2) !== 0 ? { footing: true as const } : {}),
      ...((flags & 8) !== 0 ? { origin: { x: m0, y: m1, z: m2 } } : kind === 'ring' ? { ringRadius: m0 } : kind === 'lane' ? { lane: [m0, m1, m2, m3] as const } : {}),
    };
    const landed = port.touch(strike, from, asked, row => { if ((flags & 4) === 0) port.blow(from, damage < 0 ? row : damage, through); });
    if (slot > 0) lane.write(slot - 1, landed ? 1 : 0);
  };

  /** The lowest add slot no live add holds: the brain counts the same way. */
  const freeSlot = (): number => {
    for (let slot = 0; slot < slots; slot++) if (!adds.some(row => row.handle === slot)) return slot;
    throw new Error('Encounter brain stood more adds than its slots');
  };

  /** The body verb: a missing or fallen body is retired and stood again at x, z; the body is bound to the brain. */
  const stand = (x: number, z: number): void => {
    if (bodiless) throw new Error('Encounter brain stood a body it has none of');
    let k = king;
    if (k === null || !k.alive) {
      if (k !== null) ports.body.retire(k);
      k = ports.body.spawn(x, z);
      if (k === null) throw new Error('The declared boss body could not be spawned');
      king = k;
    }
    ports.body.bind(k, bound.brain);
  };

  /** HA18 (0.115): the arrows' port, refused when the brain names no arrows or the host lent none. */
  const arrowsPort = (): EncounterArrows<A> => {
    if (brain.arrows === undefined || ports.arrows === undefined) throw new Error('Encounter brain wrote a loose verb without its arrows');
    return ports.arrows;
  };
  const addOf = (handle: number, what: string): A => {
    const add = adds.find(row => row.handle === handle);
    if (add === undefined) throw new Error(`Encounter brain ${what} from no add ${handle}`);
    return add.a;
  };
  const _seat = new Vector3(), _aim = new Vector3(), _from = new Vector3(), _asked = new Vector3();
  let aimed: Vector3 | null = null;
  // the call loop, bound below once it is built (an arrow's `shot` entry is called while its `loose` verb applies)
  const calls = {} as { run: (entry: number, arg: number, flag: number, dt: number, hit?: Vector3) => { multiplier: number | undefined; focus: boolean } };
  /** HA18 (0.115): an add's arrow: the `shot` entry over its seat answers the aim (none: no arrow), the host flies it. */
  const loose = (handle: number): void => {
    const port = arrowsPort(), a = addOf(handle, 'loosed');
    const from = port.from(a, _from);
    aimed = null;
    calls.run(BRAIN_ENTRIES.shot, handle, 0, 0, from);
    const aim = aimed as Vector3 | null;
    aimed = null;
    if (aim !== null) port.loose(a, from, aim);
  };

  /** Apply one call's verbs in order; returns the hit's multiplier, the intro's focus and whether it asked again. */
  const apply = (verbs: readonly BrainVerb[], dt: number): { multiplier: number | undefined; again: number | undefined; focus: boolean } => {
    let multiplier: number | undefined, again: number | undefined, focus = false;
    const V = BRAIN_VERBS;
    // HA18 (0.115): the body the body verbs move (`who`): the fight's own until a `who` names an add, for this call
    let chosen: A | null | undefined;
    for (let at = 0; at < verbs.length; at++) {
      const entry = verbs[at];
      if (entry === undefined) break;
      const { verb, args } = entry, [a, b, c, d, e] = args, k = chosen === undefined ? king : chosen;
      switch (verb) {
        // [yaw, speed, turn, 1 to keep the body's own yaw]
        case V.steer: k?.setMotion(d === 1 ? k.yaw : a, b, c); break;
        case V.attack: k?.startAttack(a); break;
        case V.cancel: k?.cancelAttack(); break;
        case V.mark: { const field = brain.marks[a]; if (k !== null && field !== undefined) k.mem[field] = b; break; }
        // [yaw, 1 to set the heading it turns toward too (HA18 lane elites: a flyer the law steers by hand)]
        case V.yaw: if (k !== null) { k.yaw = a; if (b === 1) k.desiredYaw = a; } break;
        case V.place: k?.place(a, b, c); break;
        case V.hp: if (cloud !== null) cloud.hp = a; else if (k !== null) k.hp = a; break;
        case V.look: if (k !== null) { if (b === 1) k.lookTarget.copy(ports.player.position); k.lookWeight = a; } break;
        case V.view: {
          // [index, count, three numbers]; a view past three numbers takes the rest from the `more` verbs after it, five a
          // verb (HA18 0.115: as many as it needs, a ground fight's lane and hazard views say ten)
          const numbers = [c, d, e];
          while (verbs[at + 1]?.verb === V.more) { at++; numbers.push(...verbs[at]?.args ?? []); }
          view(a, b, numbers);
          break;
        }
        case V.more: throw new Error('Encounter brain wrote more numbers after no view');
        case V.line: { const line = brain.lines[a]; if (line !== undefined) ports.feed(line); break; }
        case V.add: {
          // HA18 (0.115): a brain with `variants` names its add's variant by index (the host stands that variant)
          if (brain.variants !== undefined && (!Number.isInteger(a) || a < 0 || a >= brain.variants.length)) throw new Error(`Encounter brain stood no variant ${a}`);
          adds.push({ a: ports.spawnAdd(a, b, c, d, e === 1), handle: freeSlot() });
          break;
        }
        case V.retire: {
          // HA18 (0.115): a brain with presence that retires its body is left with none (its law stands it again)
          if (a < 0) { if (k !== null) { ports.body.retire(k); if (brain.presence === true && k === king) king = null; } break; }
          const slot = adds.findIndex(row => row.handle === a), add = adds[slot];
          if (add !== undefined) { if (b !== 1) ports.body.retire(add.a); adds.splice(slot, 1); }
          break;
        }
        case V.contact: {
          const shove = c;
          if (k !== null && ports.cut(a, k, () => { ports.hurt(b); })) {
            const pl = ports.player.position, dx = pl.x - k.position.x, dz = pl.z - k.position.z, l = Math.max(MIN_PUSH, Math.hypot(dx, dz));
            ports.player.dash(dx / l * shove, dz / l * shove, 0.15);
          }
          break;
        }
        case V.hazard: placeHazard(a, b, c, d, dt); break;
        case V.hazardOff: { const live = state[a]; if (live !== undefined && b === 1) live.latched = false; break; }
        case V.dash: ports.player.dash(a, b, c); break;
        case V.pile: ports.arena.pile(a, b, c, d, e); break;
        case V.clear: ports.arena.clear(); break;
        case V.drain: ports.arena.drain(a, b); break;
        case V.seal: ports.arena.seal(a === 1); break;
        case V.wound: if (k !== null) { k.headWorld(_h); k.applyDamage(a, _h, _down); } break;
        case V.multiplier: multiplier = a; break;
        case V.hidden: if (cloud !== null) cloud.port.show(a !== 1); else if (k !== null) k.hidden = a === 1; break;
        case V.again: again = a; break;
        case V.focus: _focus.set(a, b, c); focus = true; break;
        case V.shield: shield = a === 1; break;
        case V.ready: if (k !== null) { k.hidden = false; ports.body.ready(k, a); } break;
        case V.body: stand(a, b); break;
        case V.position: if (k !== null) { k.position.x = a; k.position.z = b; } break;
        case V.dismount: seat().dismount(); break;
        case V.steed: seat().steed(a); break;
        case V.bolt: sky().bolt(a, b); break;
        case V.sky: sky().sky(); break;
        case V.ignite: fieldPort().ignite(a, b); break;
        case V.fieldStep: { const field = fieldPort(); if (a === 1) field.spread(dt); if (b > 0) field.sense(b); break; }
        case V.fieldOut: fieldPort().out(); break;
        case V.fieldClear: fieldPort().clear(); break;
        case V.mover: {
          if (!Number.isInteger(a) || a < 0 || a >= (brain.movers?.count ?? 0)) throw new Error(`Encounter brain moved no mover ${a}`);
          moversPort().show(a, b === 1, c);
          break;
        }
        case V.moversStep: moversPort().step(a === 1 ? dt : 0, b); break;
        case V.prompt: {
          const label = brain.prompt?.labels[b];
          if (label === undefined) throw new Error(`Encounter brain labelled its prompt ${b}`);
          lent(true, ports.prompt, 'prompt')(a, label);
          break;
        }
        case V.arm: lent(brain.prompt !== undefined || brain.presence === true, ports.arm, 'arm')(a === 1, b === 1); break;
        // HA18 (0.115): [0 the body, or an add's handle + 1]
        case V.who: {
          if (a === 0) { chosen = undefined; break; }
          const add = adds.find(row => row.handle === a - 1);
          if (add === undefined) throw new Error(`Encounter brain chose no add ${a - 1}`);
          chosen = add.a;
          break;
        }
        // HA18 (0.115): [strike or -1, the body (0) or an add's handle + 1, memory slot + 1 or 0, damage or -1, flags]
        case V.touch: {
          const more = verbs[at + 1]?.verb === V.more ? verbs[at + 1] : undefined;
          if (more !== undefined) at++;
          touch(a, b, c, d, e, more?.args);
          break;
        }
        // HA18 (0.115): [1 knocked toward x, z at speed; 2 its x and z set]
        case V.player: {
          const shove = lent(true, ports.shove, 'player');
          if (a === 1) shove.knock(b, c, d); else if (a === 2) shove.clamp(b, c); else throw new Error(`Encounter brain moved its target by ${a}`);
          break;
        }
        // HA18 (0.115): [0 restart, 1 fighting, 2 its phase; value]
        case V.decide: {
          const decision = lent(brain.decision === true, ports.decision, 'decide');
          if (king === null) break;
          if (a === 0) decision.restart(king); else if (a === 1) decision.fighting(king, b === 1); else if (a === 2) decision.phase(king, b);
          else throw new Error(`Encounter brain decided ${a}`);
          break;
        }
        case V.hold: lent(true, ports.hold, 'hold')(a, b); break;
        case V.record: lent(true, ports.record, 'record')(); break;
        case V.toast: { const line = brain.lines[a]; if (line === undefined) throw new Error(`Encounter brain toasted no line ${a}`); lent(true, ports.toast, 'toast')(line); break; }
        case V.addMark: {
          const add = adds.find(row => row.handle === a), field = brain.marks[b];
          if (field === undefined) throw new Error(`Encounter brain marked no mark ${b}`);
          if (add !== undefined) add.a.mem[field] = c;
          break;
        }
        case V.pose: { const channel = cloud?.shape.pose[a]; if (cloud === null || channel === undefined) throw new Error(`Encounter brain posed no channel ${a}`); cloud.port.pose(channel, b); break; }
        case V.strike: {
          // [strike, x, y, z, damage], then optionally more [line, 1 to throw from the saddle when it lands]
          const more = verbs[at + 1]?.verb === V.more ? verbs[at + 1] : undefined;
          if (more !== undefined) at++;
          const name = brain.strikes[a], line = more === undefined ? '' : brain.lines[more.args[0]];
          if (name === undefined || line === undefined) throw new Error(`Encounter brain struck with no strike ${a}`);
          if (lent(true, ports.contact, 'contact')(name, _p.set(b, c, d), e, line) && more?.args[1] === 1) seat().dismount();
          break;
        }
        case V.heart: if (cloud === null) throw new Error('Encounter brain opened a heart without a posed body'); cloud.heart = a === 1 ? 1 : a < 0 ? -1 : 0; break;
        // HA18 (0.115): [add handle]: its arrow, aimed by the `shot` entry from its seat, flown by the host
        case V.loose: loose(a); break;
        case V.aim: aimed = _aim.set(a, b, c); break;
        // HA18 (0.115): [view index, add handle]: the view said at that add's seat
        case V.seatView: { const add = arrowsPort().seat(addOf(b, 'seated'), _seat); view(a, 3, [add.x, add.y, add.z]); break; }
        // HA18 (0.115): [height]: the body `who` names stands there
        case V.lift: { if (k === null) throw new Error('Encounter brain lifted no body'); lent(true, ports.lift, 'lift')(k, a); break; }
        // HA18 (0.116, lane elites-2): a pouncer's steering by the host's path, and its height over its ground
        case V.path: if (k !== null) k.setMotion(lent(true, ports.path, 'path')(k, a, b, c), d, e); break;
        case V.offset: if (k !== null) { const was = k.yOffset ?? 0; k.yOffset = b < 0 ? a : was + (a - was) * b; } break;
        default: throw new Error(`Encounter brain wrote an unknown verb ${verb}`);
      }
    }
    return { multiplier, again, focus };
  };

  /** Call an entry, applying its verbs, and again while it asks (at most `MAX_ROUNDS` rounds). */
  const run = (entry: number, arg: number, flag: number, dt: number, hit?: Vector3): { multiplier: number | undefined; focus: boolean } => {
    let stage = 0, focus = false;
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const verbs = lane.call(entry, inputs(arg, flag, dt, stage, hit));
      if (verbs === null) return { multiplier: undefined, focus };
      const out = apply(verbs, dt);
      focus ||= out.focus;
      if (out.again === undefined) return { multiplier: out.multiplier, focus };
      stage = out.again;
    }
    throw new Error('Encounter brain asked again past its rounds');
  };

  calls.run = run;

  const brainOf: EncounterBodyBrain<A> = {
    think: (_a, c) => { run(BRAIN_ENTRIES.think, 0, 0, c.dt); },
    act: () => { run(BRAIN_ENTRIES.act, 0, 0, 0); },
    damageMul: (_a, point) => run(BRAIN_ENTRIES.hit, 0, 0, 0, point).multiplier ?? 0,
  };
  bound.brain = brainOf;

  const ray = new Ray(), sphere = new Sphere(), struck = new Vector3(), lockAt = new Vector3();
  const heart: EncounterHeart = {
    target: (origin, dir, maxDist) => {
      if (cloud === null || cloud.heart < 0) return null;
      sphere.set(cloud.port.focus(sphere.center), cloud.heart === 1 ? cloud.shape.open : cloud.shape.closed);
      if (ray.set(origin, dir).intersectSphere(sphere, struck) === null) return null;
      const distance = struck.distanceTo(origin);
      return distance > maxDist ? null : { point: struck.clone(), distance, open: cloud.heart === 1 };
    },
    lock: () => cloud === null || cloud.heart < 0 ? null : { position: cloud.port.focus(lockAt), range: cloud.shape.lock },
    strike: (amount, point) => {
      if (cloud === null) throw new Error('Encounter heart struck without a posed body');
      run(BRAIN_ENTRIES.hit, amount, 0, 0, point);
      return cloud.hp <= 0;
    },
  };

  const script: BossScript = {
    get hpFrac() { return cloud !== null ? Math.max(0, cloud.hp / cloud.shape.hp) : king ? Math.max(0, king.hp / king.maxHp) : 0; },
    get shielded() { return shield; },
    get dead() { return cloud !== null ? cloud.hp <= 0 : king !== null && !king.alive; },
    inArena: p => ports.arena.inArena(p),
    // HA18 (0.114): a brain with a threshold (`prompt`) hears its arena sealed after the host sealed it
    // HA18 (0.115): and a ground fight's (`presence`): its seal is its law's (the wall, the fog, the dark)
    seal: on => { ports.arena.seal(on); if (brain.prompt !== undefined || brain.presence === true) run(BRAIN_ENTRIES.seal, on ? 1 : 0, 0, 0); },
    clampHp: frac => { run(BRAIN_ENTRIES.clamp, frac, 0, 0); },
    setInvulnerable: on => { run(BRAIN_ENTRIES.guard, on ? 1 : 0, 0, 0); },
    rewardPoint: () => ports.rewardPoint(),
    respawnPoint: () => ports.respawnPoint(),
    reset: phase => { run(BRAIN_ENTRIES.reset, phase, 0, 0); },
    intro: (t, short) => {
      const out = run(BRAIN_ENTRIES.intro, t, short ? 1 : 0, 0);
      if (out.focus) return _focus;
      if (king !== null) return ports.focus === undefined ? king.headWorld(_focus) : ports.focus(king, _focus);
      return _focus;
    },
    begin: phase => { run(BRAIN_ENTRIES.begin, phase, 0, 0); },
    enterPhase: phase => { run(BRAIN_ENTRIES.phase, phase, 0, 0); },
    victory: () => { run(BRAIN_ENTRIES.victory, 0, 0, 0); },
    update: (dt, t, fighting) => { run(BRAIN_ENTRIES.update, t, fighting ? 1 : 0, dt); },
  };

  return {
    script, brain: brainOf, lane, heart, body: () => king,
    tie: (presser, standing = false) => {
      if (brain.prompt === undefined) throw new Error('Encounter brain has no prompt to press');
      run(BRAIN_ENTRIES.tie, presser, standing ? 1 : 0, 0);
    },
    presence: dt => {
      if (brain.presence !== true) throw new Error('Encounter brain has no presence to step');
      run(BRAIN_ENTRIES.presence, 0, 0, dt);
    },
    addShare: (add, scale, point) => {
      const row = adds.find(entry => entry.a === add);
      if (row === undefined) throw new Error('Encounter brain weighed a body not one of its adds');
      return run(BRAIN_ENTRIES.hit, scale, row.handle + 1, 0, point).multiplier ?? 1;
    }, adds: () => adds.map(row => row.a),
    ask: (kind, flag, at) => {
      if (brain.variants === undefined) throw new Error('Encounter brain has no roster to ask');
      const before = new Set(adds.map(row => row.a));
      run(BRAIN_ENTRIES.ask, kind, flag, 0, _asked.set(at?.x ?? 0, at?.y ?? 0, at?.z ?? 0));
      return adds.filter(row => !before.has(row.a)).map(row => row.a);
    },
    addHandle: add => adds.find(row => row.a === add)?.handle ?? -1,
    call: (entry, arg, flag, dt) => { run(entry, arg, flag, dt); },
    release: () => { king = null; },
    adopt: body => { if (bodiless || cloud !== null) throw new Error('Encounter brain adopted a body it has none of'); king = body; ports.body.bind(body, brainOf); },
    continuation: identify => ({ version: 1, memory: lane.memory(), king: king === null ? null : identify(king),
      adds: adds.map(row => ({ id: identify(row.a), handle: row.handle })), hazards: state.map(live => ({ ...live })),
      shield, hidden: king?.hidden ?? false, ...(cloud === null ? {} : { posed: { hp: cloud.hp, heart: cloud.heart } }),
      ...(brain.decision === true && king !== null && ports.decision !== undefined ? { decision: ports.decision.snapshot(king) } : {}) }),
    restore: (input, find) => {
      const saved = v.parse(ContinuationSchema, input);
      if (saved.hazards.length !== state.length || saved.adds.some(add => add.handle >= slots)) throw new Error('Incompatible encounter brain continuation');
      const ids = [...(saved.king === null ? [] : [saved.king]), ...saved.adds.map(add => add.id)];
      if (new Set(ids).size !== ids.length) throw new Error('Duplicate encounter brain body');
      const bodies = new Map(ids.map(id => { const body = find(id); if (body === null) throw new Error('Missing encounter brain body'); return [id, body] as const; }));
      if (new Set(bodies.values()).size !== bodies.size) throw new Error('Aliased encounter brain body');
      lane.adopt(saved.memory);
      // Actor memory, hp, attacks and physics were restored by their owner: no reset, no draw, no view.
      const restored = saved.king === null ? null : bodies.get(saved.king) ?? null;
      if (restored !== null) { ports.body.bind(restored, brainOf); restored.hidden = saved.hidden; if (brain.decision === true) lent(true, ports.decision, 'decide').restore(restored, saved.decision); }
      king = restored;
      adds = saved.adds.map(add => { const a = bodies.get(add.id); if (a === undefined) throw new Error('Missing encounter brain add'); return { a, handle: add.handle }; });
      shield = saved.shield;
      if ((saved.posed === undefined) !== (cloud === null)) throw new Error('Incompatible encounter brain continuation');
      if (cloud !== null && saved.posed !== undefined) { cloud.hp = saved.posed.hp; cloud.heart = saved.posed.heart; }
      saved.hazards.forEach((live, i) => { const own = state[i]; if (own !== undefined) Object.assign(own, live); });
    },
  };
}
