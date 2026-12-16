import { SCRIPT_COMMANDS, SCRIPT_EVENTS, SCRIPT_LAYOUT, SCRIPT_LISTS, SCRIPT_READS, scriptLayout, type ScriptCommand, type ScriptCommandName, type ScriptEvent, type ScriptEventName, type ScriptListName, type ScriptReadName } from '@wildshard/format/scriptAbiIds';
import { DecisionModuleV2, type DecisionEdgeV2, type DecisionSeatV2 } from '../../../shared/engine/script/decisionModuleV2';
import { inScript } from '../../../shared/engine/script/scriptClock';

/** Resolved ids are produced from admitted rows, never looked up through a shard runtime module. */
export type DecisionIdKind = 'actors' | 'moves' | 'strikes' | 'timers' | 'cues' | 'fields' | 'flags' | 'zones' | 'spots' | 'targets' | 'spawns' | 'signals' | 'facts' | 'rewards' | 'channels' | 'impulses' | 'weather' | 'bodies' | 'colliders';
/** Durable numeric slots; JSON boolean values occupy f64 0/1 in the IO block. */
export interface DecisionStateSlot { name: string; type: 'bool' | 'i32' | 'f64'; default: number | boolean; scope: 'binding' | 'actor' | 'player'; min?: number; max?: number }
/** Renderer-free, resolved script declaration. Wire-schema admission remains the format's responsibility. */
export interface DecisionScript {
  id: string; module: string; side: 'sim'; on: readonly ScriptEventName[]; tick: number | null;
  stateVersion: number; state: readonly DecisionStateSlot[]; params: Readonly<Record<string, number>>;
  ids: Readonly<Partial<Record<DecisionIdKind, Readonly<Record<string, number>>>>>;
  reads: readonly ScriptReadName[]; lists: readonly ScriptListName[]; commands: readonly ScriptCommandName[];
  onFail: 'hold' | 'reset' | 'skip';
  /** WASM-HOST H13: '2.0' runs the row's ABI v2 module (DecisionModuleV2) over `pages` fixed pages. ABI 1 was deleted:
   *  a '1.0' row runs only under an external v2 runner (a spawn script's v2 candidate), which never calls its module. */
  abi?: '1.0' | '2.0'; pages?: number;
  /** WASM-HOST H8 (W9): an abi '2.0' row may run at 30 Hz (`tick: 30`) with its written reason. */
  tickReason?: string;
  /** WASM-HOST H8 (W28): an abi '2.0' row that reads its seats and their input edges in its frame. */
  inputs?: true;
}
/** SS7: `sim/scripts` and spawn rows are always `sim` (format refuses a `view` row there); narrow before spreading. */
export function simDecisionRow<T extends { id: string; side: 'sim' | 'view' }>(row: T): T & { side: 'sim' } {
  if (row.side !== 'sim') throw new Error(`Decision script ${row.id} is a view row; only the page runs it`);
  return row as T & { side: 'sim' };
}
/** Stable, numeric binding identity and its actor ownership. Instance seeds a fresh encounter stream. */
export interface DecisionBinding { id: number; script: string; self: number; actors: readonly number[]; instance: number }
/** Every query and transaction knows the host-owned binding, not caller-supplied actor ownership. */
export interface DecisionContext { tick: number; binding: DecisionBinding; script: DecisionScript; observed: ReadonlySet<number> }
/** Validation is read-only; commit cannot fail and is invoked only after the complete call validates. */
export interface DecisionCommit { commit: () => void }
/** Bounded ABI2 command words carried by the SAME native staged transaction.
 * The original concrete world validates operation capabilities and operands. */
export type DecisionExternalCommand = readonly [number,number,number,number,number,number];
/** Engine adapters only. Shard-authored callbacks never cross this boundary. */
export interface DecisionWorld {
  /** Host-owned observed player for bindings granted requested movement; never an owned actor. */
  readonly player?: number;
  /** OF25a: a binding is about to run or re-prepare: the world turns its player handle to the one this binding deals with. */
  enter?: (context: DecisionContext) => void;
  read: (op: number, a: number, b: number, context: DecisionContext) => number;
  list: (op: number, a: number, b: number, output: Float64Array, context: DecisionContext) => number;
  prepare: (commands: readonly ScriptCommand[], context: DecisionContext) => DecisionCommit;
  /** Explicit external/v2 mode only; all mixed command families preflight here. */
  prepareExternal?: (commands: readonly DecisionExternalCommand[], context: DecisionContext) => DecisionCommit;
  failed: (mode: DecisionScript['onFail'], context: DecisionContext, reason: string) => void;
}
/** HOST-AUDIT HA18 (spawn-script elites): a law lent in a guest's place (an in-step encounter brain), called as the guest is:
 *  on its cadence, with its queued events (the tick among them), the seconds since its last call and its state slots, and
 *  reading through the guest's own reads. It answers its next slots and the guest's commands. */
export interface DecisionBrain {
  readonly decide: (call: DecisionBrainCall) => { readonly commands: readonly ScriptCommand[]; readonly slots: Readonly<Record<string, number | boolean>> };
}
export interface DecisionBrainCall {
  readonly events: readonly (readonly number[])[]; readonly dt: number; readonly slots: Readonly<Record<string, number | boolean>>;
  readonly self: number; readonly read: (op: number, a: number, b: number) => number;
  /** the ground's height at x, z (the guest's `groundHeight` list) */
  readonly ground: (x: number, z: number) => number;
  /** the guest's own stream as a v2 continuation (algorithm 2: seed words, counter, binding, instance), and taking back
   *  the counter a module advanced it to (a module draws it in-module; `read` op 12 draws it here) */
  readonly stream: { readonly state: () => readonly [number, number, number, number, number]; readonly adopt: (counter: number) => void };
}
/** Complete logical continuation; restoring it must not enter Wasm, including ws_init. */
export interface DecisionSnapshot {
  version: 1; tick: number;
  /** Validated at a decision tick, applied only by the next fixed step. Restore re-prepares without Wasm. */
  staged: readonly {
    binding: number; tick: number; observed: readonly number[]; commands: readonly ScriptCommand[];
    external?: readonly DecisionExternalCommand[];
    slots: Readonly<Record<string, number | boolean>>; timers: Readonly<Record<string, number>>; rng: number; lastCall: number;
  }[];
  bindings: readonly {
    id: number; script: string; stateVersion: number; slots: Readonly<Record<string, number | boolean>>;
    timers: Readonly<Record<string, number>>; rng: number; failures: number; disabled: boolean;
    pending: readonly ScriptEvent[]; lastCall: number | null; enabled?: boolean;
  }[];
}
/** Trace observers are tooling ports and are absent from the allocation-free production hot path. */
export type DecisionTrace =
  | { kind: 'read'; tick: number; binding: number; op: number; a: number; b: number; result: number }
  | { kind: 'list'; tick: number; binding: number; op: number; a: number; b: number; result: readonly number[] }
  | { kind: 'call'; tick: number; binding: number; ok: boolean; fuel: number; reason: string | null;
      before: Readonly<Record<string, number | boolean>>; after: Readonly<Record<string, number | boolean>>; commands: readonly ScriptCommand[] };
export interface DecisionMetrics { binding: number; calls: number; fuel: number; maxFuel: number; commands: number; refusals: number; carried: number; disabled: boolean }
/** Constructor contract for the real host. One module instance per hash, logical state per binding. */
export interface DecisionHostOptions {
  scripts: readonly DecisionScript[]; bindings: readonly DecisionBinding[]; modules: ReadonlyMap<string, Uint8Array>;
  seed: readonly [number, number]; world: DecisionWorld; trace?: (entry: DecisionTrace) => void;
  limits?: { fuelPerCall?: number; fuelPerTick?: number };
  /** A v2 runner borrows this SAME logical continuation/command authority. */
  externalDivisor?: 2 | 6;
  /** WASM-HOST H21: the v2 runner's stagger, `ordinal % externalDivisor`: its calls and tick events fall on
   * ticks where `(tick - externalPhase) % divisor == 0`, so modules of one divisor spread over its ticks. */
  externalPhase?: number;
  /** HA18 (spawn-script elites): every binding answered by this brain from the start, in its guest's place: no module
   *  stands (a fight whose law is a brain ships no guest). */
  brain?: DecisionBrain;
}
type Command = [number, number, number, number, number];
type Slots = Record<string, number | boolean>;
const idKinds: readonly DecisionIdKind[] = ['actors', 'moves', 'strikes', 'timers', 'cues', 'fields', 'flags', 'zones', 'spots', 'targets', 'spawns', 'signals', 'facts', 'rewards', 'channels', 'impulses', 'weather', 'bodies', 'colliders'];
const readNames = new Map<number, ScriptReadName>(Object.entries(SCRIPT_READS).map(([key, value]) => [value, key as ScriptReadName]));
const listNames = new Map<number, ScriptListName>(Object.entries(SCRIPT_LISTS).map(([key, value]) => [value, key as ScriptListName]));
const commandNames = new Map<number, ScriptCommandName>(Object.entries(SCRIPT_COMMANDS).map(([key, value]) => [value, key as ScriptCommandName]));
const eventNames = new Map<number, ScriptEventName>(Object.entries(SCRIPT_EVENTS).map(([key, value]) => [value, key as ScriptEventName]));
/**
 * WASM-HOST H25, Jake's W27: a cell nobody stood in took no ticks; on its next seat every sim binding that subscribes
 * `wake` hears it once, `[SCRIPT_WAKE_EVENT, 0, secondsSlept, 0, 0, 0]`, stamped like any other event. Timers keep
 * counting sim ticks and each script decides its own catch-up; the guest still reads no clock (W13). It is opt-in: v1
 * glue traps on a kind it does not handle. shard-format main names it `wake` (20, beside `part.broken`) and sharddev's
 * glue calls `onWake(seconds)`; both ship with the cutover's release (W16), so until then the name is matched here.
 */
export const SCRIPT_WAKE_EVENT = 20;
export const subscribesWake = (script: { readonly on: readonly string[] }): boolean => script.on.includes('wake');
const subjectActors = new Set([7, 8, 9, 10, 11, 15, 16, 17, SCRIPT_EVENTS['part.broken']]);
const argumentActors = new Set([4, 5, 6, 7, 9, 14]);
// CC32: `lockable` and `heal` act on the binding's own creature; `pull` and `root` on a player it observed.
const ownedCommands = new Set([1, 2, 3, 4, 6, SCRIPT_COMMANDS.lockable, SCRIPT_COMMANDS.heal, SCRIPT_COMMANDS.ability, SCRIPT_COMMANDS.actorChannel]);
const playerCommands = new Set([7, 10, 11, 14, SCRIPT_COMMANDS.pull, SCRIPT_COMMANDS.root]);
function check(ok: boolean, reason: string): asserts ok { if (!ok) throw new Error(`Decision ${reason}`); }
function integer(value: number, min = 0, max = Number.MAX_SAFE_INTEGER): boolean { return Number.isSafeInteger(value) && value >= min && value <= max; }
function width(values: readonly number[], expected: number): boolean { return values.length === expected; }
function externalCommand(input: unknown): input is DecisionExternalCommand {
  if (!Array.isArray(input) || input.length !== 6 || !input.every((word: unknown) => typeof word === 'number' && Number.isFinite(word))) return false;
  const op: unknown = input[0], target: unknown = input[1];
  return typeof op === 'number' && integer(op,1,65535) && typeof target === 'number' && integer(target,0,0x7fffffff);
}
function externalCommands(input: unknown): input is readonly DecisionExternalCommand[] {
  return Array.isArray(input) && input.length <= 32 && input.every(externalCommand);
}
function name(value: string): boolean { return /^[a-zA-Z_][a-zA-Z0-9_.-]*$/u.test(value) && !['__proto__', 'constructor', 'prototype'].includes(value); }
function mix(input: number): number { let value = Math.imul(input ^ (input >>> 16), 0x7feb352d); value = Math.imul(value ^ (value >>> 15), 0x846ca68b); return (value ^ (value >>> 16)) >>> 0; }
/** A guest's draw (read op 12): its seed words, binding, instance and counter, mixed (the v2 RNG's algorithm 2, which a
 *  module in the guest's place draws in-module from the lent bank, HA18). */
export function guestDraw(seed: readonly [number, number], binding: number, instance: number, counter: number): number {
  return mix(mix(seed[0] ^ binding) ^ mix(seed[1] ^ instance) ^ mix(Math.floor(binding / 4294967296)) ^ mix(Math.floor(instance / 4294967296))
    ^ mix(counter % 4294967296) ^ mix(Math.floor(counter / 4294967296))) / 4294967296;
}
function slotNumber(slot: DecisionStateSlot, value: number | boolean): number {
  const number = typeof value === 'boolean' ? Number(value) : value;
  check((slot.type === 'bool' || typeof value === 'number') && Number.isFinite(number) && (slot.type !== 'bool' || number === 0 || number === 1)
    && (slot.type !== 'i32' || integer(number, -2147483648, 2147483647))
    && (slot.min === undefined || number >= slot.min) && (slot.max === undefined || number <= slot.max), 'state value outside declaration');
  return number;
}

/** Packed queue: draining a call never allocates an event array. Growth is confined to enqueue. */
class EventQueue {
  private data = new Float64Array(16 * 6);
  private head = 0;
  size = 0;
  push(kind: number, subject: number, a: number, b: number, c: number, d: number): void {
    if (this.size * 6 === this.data.length) {
      const next = new Float64Array(this.data.length * 2);
      for (let i = 0; i < this.size * 6; i++) next[i] = this.at(Math.floor(i / 6), i % 6);
      this.data = next; this.head = 0;
    }
    const start = (this.head + this.size * 6) % this.data.length;
    this.data[start] = kind; this.data[start + 1] = subject; this.data[start + 2] = a;
    this.data[start + 3] = b; this.data[start + 4] = c; this.data[start + 5] = d; this.size++;
  }
  at(row: number, column: number): number { return this.data[(this.head + row * 6 + column) % this.data.length] ?? 0; }
  consume(count: number): void { this.head = (this.head + count * 6) % this.data.length; this.size -= count; }
  clear(): void { this.head = 0; this.size = 0; }
  saved(): ScriptEvent[] {
    return Array.from({ length: this.size }, (_, i) => [this.at(i, 0), this.at(i, 1), this.at(i, 2), this.at(i, 3), this.at(i, 4), this.at(i, 5)]);
  }
}
interface BindingState {
  binding: DecisionBinding; script: DecisionScript; module: DecisionModuleV2 | null; context: DecisionContext; brain?: DecisionBrain;
  ids: ReadonlyMap<DecisionIdKind, ReadonlySet<number>>; timerIds: number[]; timerNames: string[];
  values: Float64Array; next: Float64Array; timers: Float64Array; nextTimers: Float64Array;
  io: Float64Array; layout: ReturnType<typeof scriptLayout>; params: number[];
  queue: EventQueue; observed: Set<number>; players: Set<number>; owners: Set<number>;
  pool: Command[]; commands: Command[]; external: DecisionExternalCommand[] | null; staged: DecisionCommit | null;
  rng: number; nextRng: number; lastCall: number | null; nextLastCall: number;
  failures: number; disabled: boolean; enabled?: boolean; metric: DecisionMetrics;
  /** H8 (W28): an `inputs` row's seats this tick and the edges waiting for its next call; never saved. */
  seats: DecisionSeatV2[]; edges: DecisionEdgeV2[];
}

/** Event-driven, renderer-free decision scheduler. Module memory is scratch, never save state. */
export class DecisionHost {
  private readonly options: DecisionHostOptions;
  private readonly rows: BindingState[] = [];
  private readonly bindings = new Map<number, BindingState>();
  private readonly modules = new Map<string, DecisionModuleV2>();
  private readonly listScratch = new Float64Array(96);
  private readonly listViews = Array.from({ length: 97 }, (_, length) => new Float64Array(this.listScratch.buffer, 0, length));
  private readonly callFuel: number;
  private readonly tickFuel: number;
  private remainingFuel = 0;
  private usedCommands = 0;
  private tick = 0;
  private revision = 0;
  private active: BindingState | null = null;
  private busy = false;
  private committing = false;
  /** H8: a 30 Hz row is bound, so the host also steps on fast ticks. */
  private readonly fast: boolean;
  constructor(options: DecisionHostOptions) {
    check(options.externalDivisor === undefined || [2,6].includes(options.externalDivisor), 'external schedule');
    check(options.externalPhase === undefined || (options.externalDivisor !== undefined && Number.isInteger(options.externalPhase) && options.externalPhase >= 0 && options.externalPhase < options.externalDivisor), 'external phase');
    this.options = { ...options, seed: [options.seed[0], options.seed[1]] };
    this.callFuel = options.limits?.fuelPerCall ?? 400_000;
    this.tickFuel = options.limits?.fuelPerTick ?? 2_000_000;
    check(integer(this.callFuel, 1, 2_000_000) && integer(this.tickFuel, 1, 8_000_000), 'fuel ceilings');
    check(width(options.seed, 2) && options.seed.every(value => integer(value, 0, 0xffffffff)), 'seed');
    if (options.world.player !== undefined) check(integer(options.world.player, 1), 'world player handle');
    const scripts = new Map<string, DecisionScript>();
    const scopedOwners = new Set<string>();
    for (const input of options.scripts) {
      check(!scripts.has(input.id) && input.id.length > 0, 'duplicate script');
      const script = structuredClone(input);
      check(integer(script.stateVersion, 1) && script.state.length <= 16 && Object.keys(script.params).length <= 32, 'declaration limits');
      check(script.tick === null || [1, 2, 5, 10, 30].includes(script.tick), 'tick subscription');
      // H8 (W9): 30 Hz is an ABI 2 row's, with its reason, on a host that owns its own clock
      check((script.tick === 30) === (script.tickReason !== undefined) && (script.tick !== 30 || (script.abi === '2.0' && options.externalDivisor === undefined)), 'fast sim rate');
      check(script.inputs === undefined || script.abi === '2.0', 'input edges');
      check((script.tick !== null) === script.on.includes('tick'), 'tick event/rate mismatch');
      check(['hold', 'reset', 'skip'].includes(script.onFail), 'fallback');
      const seen = new Set<string>();
      for (const slot of script.state) {
        check(name(slot.name) && !seen.has(slot.name) && ['bool', 'i32', 'f64'].includes(slot.type)
          && ['binding', 'actor', 'player'].includes(slot.scope), 'state declaration');
        check((slot.min === undefined || Number.isFinite(slot.min)) && (slot.max === undefined || Number.isFinite(slot.max))
          && (slot.min === undefined || slot.max === undefined || slot.min <= slot.max), 'state bounds');
        seen.add(slot.name); slotNumber(slot, slot.default);
      }
      for (const [key, value] of Object.entries(script.params)) check(name(key) && Number.isFinite(value), 'parameter');
      for (const [kind, ids] of Object.entries(script.ids)) {
        check(idKinds.includes(kind as DecisionIdKind), 'id kind');
        for (const [key, value] of Object.entries(ids)) check(name(key) && integer(value, 1), 'declared id');
      }
      for (const event of script.on) check((event as string) === 'wake' || Object.hasOwn(SCRIPT_EVENTS, event) && SCRIPT_EVENTS[event] < 30, 'event capability');
      for (const read of script.reads) check(Object.hasOwn(SCRIPT_READS, read), 'read capability');
      for (const list of script.lists) check(Object.hasOwn(SCRIPT_LISTS, list), 'list capability');
      for (const command of script.commands) check(Object.hasOwn(SCRIPT_COMMANDS, command) && SCRIPT_COMMANDS[command] < 100, 'command capability');
      scripts.set(script.id, script);
    }
    for (const input of options.bindings) {
      check(integer(input.id, 1) && !this.bindings.has(input.id) && integer(input.instance) && integer(input.self), 'binding identity');
      const binding = structuredClone(input), script = scripts.get(binding.script);
      check(script !== undefined, 'binding script missing');
      if (script.state.some(slot => slot.scope === 'actor' || slot.scope === 'player')) {
        const owner = `${script.id}:${binding.self}`;
        check(binding.self > 0 && !scopedOwners.has(owner), 'actor/player state needs one binding per owner');
        scopedOwners.add(owner);
      }
      const actors = new Set(Object.values(script.ids.actors ?? {}));
      check(binding.actors.every(actor => integer(actor, 1) && actors.has(actor)) && (binding.self === 0 || binding.actors.includes(binding.self)), 'binding ownership');
      // WASM-HOST H13: ABI 1 was deleted. Under an external runner the v2 candidate runs; this host keeps the row's
      // scheduler, state and validation and instantiates nothing.
      check(script.abi === '2.0' || options.externalDivisor !== undefined, 'ABI 1 decision rows were deleted; port the row to abi 2.0');
      let module = options.brain !== undefined || (options.externalDivisor !== undefined && script.abi !== '2.0') ? null : this.modules.get(script.module) ?? null;
      if (module === null && script.abi === '2.0' && options.brain === undefined) {
        check(this.modules.size < 8, 'module count');
        const bytes = options.modules.get(script.module); check(bytes !== undefined, 'module bytes missing');
        // WASM-HOST H13: an abi '2.0' row runs its v2 module through DecisionModuleV2; the rest of this host is unchanged.
        const ports = { read: (op: number, a: number, b: number) => this.read(op, a, b), list: (op: number, a: number, b: number, out: number, cap: number) => this.list(op, a, b, out, cap) };
        module = new DecisionModuleV2(bytes, script.pages ?? 1, options.seed, ports, script.inputs === true);
        this.modules.set(script.module, module);
      }
      check(module === null || module.inputs === (script.inputs === true), 'one frame per module');
      const params = Object.keys(script.params).sort().map(key => script.params[key] ?? 0), layout = scriptLayout(script.state.length, params.length);
      check(module === null || module.io + layout.bytes <= module.memory.buffer.byteLength, 'IO range');
      const observed = new Set<number>(), owners = new Set(binding.actors), ids = new Map<DecisionIdKind, ReadonlySet<number>>();
      for (const kind of idKinds) ids.set(kind, new Set(Object.values(script.ids[kind] ?? {})));
      const timerNames = Object.keys(script.ids.timers ?? {}).sort(), timerIds = timerNames.map(key => script.ids.timers?.[key] ?? 0);
      check(new Set(timerIds).size === timerIds.length, 'duplicate timer id');
      const row: BindingState = {
        binding, script, module, ids, timerNames, timerIds, context: { tick: 0, binding, script, observed },
        values: Float64Array.from(script.state.map(slot => slotNumber(slot, slot.default))), next: new Float64Array(script.state.length),
        timers: new Float64Array(timerIds.length), nextTimers: new Float64Array(timerIds.length),
        io: module === null ? new Float64Array(layout.bytes / 8) : new Float64Array(module.memory.buffer, module.io, layout.bytes / 8), layout, params,
        queue: new EventQueue(), observed, players: new Set(), owners,
        pool: Array.from({ length: 32 }, () => [0, 0, 0, 0, 0]), commands: [], external: null, staged: null,
        rng: 0, nextRng: 0, lastCall: null, nextLastCall: 0, failures: 0, disabled: false, seats: [], edges: [],
        metric: { binding: binding.id, calls: 0, fuel: 0, maxFuel: 0, commands: 0, refusals: 0, carried: 0, disabled: false },
        ...(options.brain === undefined ? {} : { brain: options.brain }),
      };
      this.rows.push(row); this.bindings.set(binding.id, row);
    }
    this.rows.sort((a, b) => a.binding.id - b.binding.id);
    this.fast = this.rows.some(row => row.script.tick === 30);
  }
  private row(id: number): BindingState { const row = this.bindings.get(id); check(row !== undefined, 'unknown binding'); return row; }
  /** Platform binding lifetime: inactive bindings receive no periodic ticks or timer events.
   * Explicit start/stop inboxes may still drain. Disabling cancels uncommitted work, never enters Wasm.
   */
  setEnabled(binding: number, enabled: boolean): void {
    check(!this.busy && typeof enabled === 'boolean', 'binding lifetime');
    const row = this.row(binding);
    this.revision++; row.enabled = enabled;
    if (!enabled) { row.staged = null; row.timers.fill(0); row.edges.length = 0; }
  }
  /** Reset a replaced actor's durable slots and stream without executing or resetting its module. */
  restart(binding: number): void {
    check(!this.busy, 'reentrant restart');
    const row = this.row(binding);
    this.revision++; row.enabled = false; row.staged = null; row.queue.clear(); row.timers.fill(0); row.nextTimers.fill(0);
    row.rng = 0; row.nextRng = 0; row.lastCall = null; row.failures = 0; row.disabled = false;
    for (const [index, slot] of row.script.state.entries()) row.values[index] = slotNumber(slot, slot.default);
    row.next.set(row.values); row.commands.length = 0; row.external = null; row.observed.clear(); row.players.clear(); row.seats = []; row.edges.length = 0;
  }
  /** H25: every live binding that subscribes `wake` hears the seconds its cell slept, once, at its next call. */
  wake(seconds: number): void {
    check(!this.busy && Number.isFinite(seconds) && seconds > 0, 'wake');
    for (const row of this.rows) if (!row.disabled && row.enabled !== false && subscribesWake(row.script)) { row.queue.push(SCRIPT_WAKE_EVENT, 0, seconds, 0, 0, 0); this.revision++; }
  }
  /** WASM-HOST H8 (W28): the seats an `inputs` row sees this tick, its target first, by this host's handles.
   *  A seat that left takes its waiting edges with it. */
  seat(binding: number, seats: readonly DecisionSeatV2[]): void {
    check(!this.busy, 'reentrant seats');
    const row = this.row(binding);
    check(row.script.inputs === true && seats.length <= 8, 'input edges');
    row.seats = [...seats]; const seen = new Set(seats.map(seat => seat.handle));
    if (row.edges.some(edge => !seen.has(edge.player))) row.edges = row.edges.filter(edge => seen.has(edge.player));
  }
  /** WASM-HOST H8 (W28): queue input edges for an active `inputs` row's next call, which they also wake. An edge of an
   *  unseen seat, or past the frame's 32, is dropped, never thrown (H24); returns how many were. */
  input(binding: number, edges: readonly DecisionEdgeV2[]): number {
    check(!this.busy, 'reentrant input');
    const row = this.row(binding);
    check(row.script.inputs === true, 'input edges');
    if (row.disabled || row.enabled === false) return edges.length;
    const seen = new Set(row.seats.map(seat => seat.handle));
    let dropped = 0;
    for (const edge of edges) { if (!seen.has(edge.player) || row.edges.length >= 32) dropped++; else row.edges.push(edge); }
    if (edges.length > dropped) this.revision++;
    return dropped;
  }
  enqueue(binding: number, event: ScriptEvent): void {
    check(!this.busy || this.committing, 'reentrant enqueue');
    const row = this.row(binding), eventName = eventNames.get(event[0]);
    check(width(event, 6) && event.every(Number.isFinite) && eventName !== undefined && event[0] < 30, 'event');
    if (event[0] === SCRIPT_EVENTS.start && row.disabled) {
      row.disabled = false; row.failures = 0; row.rng = 0; row.queue.clear(); row.timers.fill(0); row.lastCall = null;
      for (let i = 0; i < row.script.state.length; i++) { const slot = row.script.state[i]; if (slot) row.values[i] = slotNumber(slot, slot.default); }
    }
    this.revision++;
    if (!row.script.on.includes(eventName)) return;
    if (!row.disabled) row.queue.push(...event);
  }
  step(tick: number): void {
    check(this.options.externalDivisor === undefined, 'external runner owns this step');
    this.advance(tick, false);
  }
  /** Commit/timer/inbox phases only. The external engine runner executes its
   * guest after this; native movement/contact remains with the existing owner. */
  /** The borrowed native clock, without serializing its continuation. */
  get externalTick(): number {
    check(!this.busy && this.options.externalDivisor !== undefined, 'external clock ownership');return this.tick;
  }
  /** Cheap external inbox probe; no continuation copy on an idle fixed step. */
  get pendingExternal(): boolean {
    check(!this.busy && this.options.externalDivisor !== undefined, 'external inbox ownership');
    return this.rows.some(row => row.queue.size > 0);
  }
  stepExternal(tick: number): void {
    check(this.options.externalDivisor !== undefined, 'missing external runner');
    this.advance(tick, true);
  }
  private advance(tick: number, external: boolean): void {
    check(!this.busy && integer(tick, 1) && tick === this.tick + 1, 'nonconsecutive step');
    this.busy = true;
    try {
      this.revision++;this.tick = tick;
      for (const row of this.rows) {
        if (row.staged !== null) {
          // An engine transaction promises a non-throwing commit; no script executes here.
          this.committing = true;
          // H14 (W12): a call's commit is script time, as its call is
          try { const staged = row.staged; inScript(() => { staged.commit(); }, row.script.id); } finally { this.committing = false; }
          row.staged = null;
          row.values.set(row.next); row.timers.set(row.nextTimers); row.rng = row.nextRng; row.lastCall = row.nextLastCall;
        }
        row.context.tick = tick;
        if (row.disabled || row.enabled === false) continue;
        for (let i = 0; i < row.timers.length; i++) {
          const deadline = row.timers[i] ?? 0;
          if (deadline > 0 && deadline <= tick) {
            row.timers[i] = 0;
            if (row.script.on.includes('timer')) row.queue.push(3, row.timerIds[i] ?? 0, 0, 0, 0, 0);
          }
        }
      }
      const phase = this.options.externalPhase ?? 0;
      // H8 (W9): every row steps at 10 Hz; a 30 Hz row also steps on the two fast ticks between
      const slow = (tick - phase) % (this.options.externalDivisor ?? SCRIPT_LAYOUT.decisionDivisor) === 0, fast = (tick - phase) % 2 === 0;
      if (!slow && !(fast && this.fast)) return;
      this.remainingFuel = this.tickFuel; this.usedCommands = 0;
      let calls = 0;
      for (const row of this.rows) {
        if (row.disabled || !(slow || row.script.tick === 30)) continue;
        if (row.enabled !== false && row.script.tick !== null && (tick - phase) % (60 / row.script.tick) === 0) row.queue.push(2, 0, 0, 0, 0, 0);
        if (external) continue;
        // H14 (W12): the whole call is script time: its frame written and checked, the guest, its commands staged
        if ((row.queue.size > 0 || row.edges.length > 0) && calls < 64 && this.remainingFuel > 0) { calls++; inScript(() => { this.call(row); }, row.script.id); }
        row.metric.carried = row.queue.size;
      }
    } finally { this.active = null; this.busy = false; }
  }
  private observe(row: BindingState, handle: number, player = false, owned = false): void {
    check(integer(handle), 'actor handle'); if (handle === 0) return;
    row.observed.add(handle); if (player) row.players.add(handle); if (owned) row.owners.add(handle);
  }
  /** The guest's call, answered by its lent brain: the same events, reads, slots, command checks and staging. */
  private callBrain(row: BindingState, brain: DecisionBrain): void {
    this.active = row;
    row.nextTimers.set(row.timers); row.nextRng = row.rng; row.nextLastCall = this.tick;
    this.options.world.enter?.(row.context);
    row.observed.clear(); row.players.clear(); row.owners.clear();
    for (const actor of row.binding.actors) { row.observed.add(actor); row.owners.add(actor); }
    const count = Math.min(16, row.queue.size), events: number[][] = [];
    row.commands.length = 0;
    try {
      for (let i = 0; i < count; i++) {
        const event = Array.from({ length: 6 }, (_unused, j) => row.queue.at(i, j)), [kind = 0, subject = 0, a = 0] = event;
        if (subjectActors.has(kind)) this.observe(row, subject, kind === 15 || kind === 16, kind === 17);
        if (argumentActors.has(kind)) this.observe(row, a, kind === 6 || kind === 14);
        if (kind === 13) this.observe(row, row.queue.at(i, 3));
        events.push(event);
      }
      const out = brain.decide({ events, dt: (this.tick - (row.lastCall ?? 0)) / 60, slots: this.named(row, row.values), self: row.binding.self,
        read: (op, a, b) => this.read(op, a, b), ground: (x, z) => {
          const list = this.listViews[0]; check(list !== undefined && this.options.world.list(3, x, z, list, row.context) === 1, 'ground list'); return list[0] ?? Number.NaN;
        }, stream: { state: () => [this.options.seed[0], this.options.seed[1], row.nextRng, row.binding.id, row.binding.instance],
          adopt: counter => { check(integer(counter, row.nextRng, Number.MAX_SAFE_INTEGER - 1), 'RNG counter'); row.nextRng = counter; } } });
      for (let i = 0; i < row.values.length; i++) {
        const slot = row.script.state[i]; check(slot !== undefined, 'missing slot');
        const value = out.slots[slot.name]; row.next[i] = slotNumber(slot, typeof value === 'boolean' ? Number(value) : value ?? Number.NaN);
      }
      check(out.commands.length <= 32 && this.usedCommands + out.commands.length <= 128, 'command quota');
      for (const [i, written] of out.commands.entries()) {
        const command = row.pool[i]; check(command !== undefined, 'command pool');
        for (let j = 0; j < 5; j++) { const value = written[j] ?? Number.NaN; check(Number.isFinite(value), 'nonfinite command'); command[j] = value; }
        this.validateCommand(row, command); row.commands.push(command);
      }
      row.staged = this.options.world.prepare(row.commands, row.context);
      this.usedCommands += out.commands.length; row.metric.commands += out.commands.length;
    } catch (error) {
      row.staged = null; row.failures++; row.metric.refusals++;
      if (row.failures >= 3) { row.disabled = true; this.options.world.failed(row.script.onFail, row.context, error instanceof Error ? error.message : 'Decision refused'); }
    } finally {
      row.queue.consume(count); row.metric.calls++; row.metric.disabled = row.disabled; this.active = null;
    }
  }
  private call(row: BindingState): void {
    if (row.brain !== undefined) { this.callBrain(row, row.brain); return; }
    this.active = row;
    const module = row.module; check(module !== null, 'an external row has no module to call');
    module.rewind(); module.begin(Math.min(this.callFuel, this.remainingFuel));
    row.io.fill(0); row.io[0] = this.tick; row.io[1] = (this.tick - (row.lastCall ?? 0)) / 60;
    row.io[2] = row.binding.id; row.io[3] = row.binding.self;
    row.io.set(row.values, row.layout.state); row.io.set(row.params, row.layout.params);
    row.nextTimers.set(row.timers); row.nextRng = row.rng; row.nextLastCall = this.tick;
    this.options.world.enter?.(row.context);
    row.observed.clear(); row.players.clear(); row.owners.clear();
    for (const actor of row.binding.actors) { row.observed.add(actor); row.owners.add(actor); }
    const player = this.options.world.player;
    if (row.script.reads.includes('playerIntent') && player !== undefined) this.observe(row, player, true);
    const count = Math.min(16, row.queue.size); row.io[4] = count;
    const before = this.options.trace ? this.named(row, row.values) : null;
    row.commands.length = 0;
    try {
      for (let i = 0; i < count; i++) {
        const kind = row.queue.at(i, 0), subject = row.queue.at(i, 1), a = row.queue.at(i, 2);
        for (let j = 0; j < 6; j++) row.io[row.layout.inbox + i * 6 + j] = row.queue.at(i, j);
        if (subjectActors.has(kind)) this.observe(row, subject, kind === 15 || kind === 16, kind === 17);
        if (argumentActors.has(kind)) this.observe(row, a, kind === 6 || kind === 14);
        if (kind === 13) this.observe(row, row.queue.at(i, 3));
      }
      module.prepare({ binding: row.binding.id, self: row.binding.self, instance: row.binding.instance, rng: row.rng,
        lastCall: row.lastCall ?? 0, tick: this.tick, states: row.script.state.length, params: row.params.length, divisor: row.script.tick === 30 ? 2 : 6,
        ...(module.inputs ? { seats: row.seats, edges: row.edges.splice(0) } : {}) });
      const commands = module.invoke('ws_handle');
      if (module.draws > 0) {
        // a v2 guest draws in Wasm and reports how many; the stream is the binding's, counted here
        check(row.script.reads.includes('random'), 'read capability');
        row.nextRng = row.rng + module.draws;
      }
      check(integer(commands, 0, 32) && this.usedCommands + commands <= 128, 'command quota');
      for (let i = 0; i < row.values.length; i++) {
        const slot = row.script.state[i]; check(slot !== undefined, 'missing slot');
        row.next[i] = slotNumber(slot, row.io[row.layout.state + i] ?? Number.NaN);
      }
      let spawns = 0, timers = 0;
      for (let i = 0; i < commands; i++) {
        const command = row.pool[i]; check(command !== undefined, 'command pool');
        for (let j = 0; j < 5; j++) { const value = row.io[row.layout.outbox + i * 5 + j] ?? Number.NaN; check(Number.isFinite(value), 'nonfinite command'); command[j] = value; }
        this.validateCommand(row, command);
        if (command[0] === 5 || command[0] === SCRIPT_COMMANDS['body.spawn']) spawns++;
        if (command[0] === 8) {
          timers++; const index = row.timerIds.indexOf(command[2]); check(index !== -1, 'timer id');
          row.nextTimers[index] = command[3] === 0 ? 0 : this.tick + command[3] * 60;
        }
        row.commands.push(command);
      }
      check(spawns <= 4 && timers <= 8, 'spawn/timer quota');
      row.staged = this.options.world.prepare(row.commands, row.context);
      this.usedCommands += commands; row.metric.commands += commands;
      if (before) this.trace({ kind: 'call', tick: this.tick, binding: row.binding.id, ok: true, fuel: module.fuel, reason: null, before, after: this.named(row, row.next), commands: row.commands.map(command => [...command]) });
    } catch (error) {
      row.staged = null; row.failures++; row.metric.refusals++;
      const reason = error instanceof Error ? error.message : 'Decision refused';
      if (row.failures >= 3) { row.disabled = true; this.options.world.failed(row.script.onFail, row.context, reason); }
      if (before) this.trace({ kind: 'call', tick: this.tick, binding: row.binding.id, ok: false, fuel: module.fuel, reason, before, after: this.named(row, row.values), commands: [] });
    } finally {
      row.queue.consume(count); row.metric.calls++; row.metric.fuel += module.fuel;
      row.metric.maxFuel = Math.max(row.metric.maxFuel, module.fuel); row.metric.disabled = row.disabled;
      this.remainingFuel = Math.max(0, this.remainingFuel - module.fuel); this.active = null;
    }
  }
  private current(): BindingState { check(this.active !== null, 'query outside handle'); return this.active; }
  private id(row: BindingState, kind: DecisionIdKind, value: number): void {
    if (!integer(value, 1) || row.ids.get(kind)?.has(value) !== true) throw new Error(`Decision undeclared ${kind} id`);
  }
  private actor(row: BindingState, value: number): void { check(integer(value, 1) && row.observed.has(value), 'unobserved actor'); }
  private read(op: number, a: number, b: number): number {
    const row = this.current(), capability = readNames.get(op);
    check(capability !== undefined && row.script.reads.includes(capability) && Number.isFinite(a) && Number.isFinite(b), 'read capability');
    if (op <= 9 || op === 13 || op === 15 || op === 16 || op === 19) this.actor(row, a);
    if (op === 8 || op === 19) this.actor(row, b);
    if (op === 7) this.id(row, 'fields', b);
    if (op === 10) this.id(row, 'flags', a);
    if (op === 17) { this.actor(row, a); this.id(row, 'flags', b); }
    if (op === 13) this.id(row, 'zones', b);
    if (op === 14) this.id(row, 'zones', a);
    if (op === 18) this.id(row, 'spawns', a);
    if (op >= SCRIPT_READS.bodyX && op <= SCRIPT_READS.bodyVisible) { this.id(row, 'bodies', a); check(b === 0, 'body read arguments'); }
    if (op === SCRIPT_READS.playerIntent) check((a === 0 || a === 1) && b === 0, 'player intent axis');
    // HOST-AUDIT HA18: the world reads; `worldLight` at an observed actor, `weatherShare` of a declared weather
    if (op === SCRIPT_READS.worldLight) { this.actor(row, a); check(b === 0, 'world light arguments'); }
    if (op === SCRIPT_READS.weatherShare) { this.id(row, 'weather', a); check(b === 0, 'weather share arguments'); }
    if (op === SCRIPT_READS.waterLevel || op === SCRIPT_READS.night) check(a === 0 && b === 0, 'world read arguments');
    // HOST-AUDIT HA15: a weather channel by its index among the five (overcast, rain, wet, wind, fog)
    if (op === SCRIPT_READS.weatherChannel) check(integer(a, 0, 4) && b === 0, 'weather channel arguments');
    let result: number;
    if (op === 11) { this.id(row, 'timers', a); result = Math.max(0, ((row.timers[row.timerIds.indexOf(a)] ?? 0) - this.tick) / 60); }
    else if (op === 12) {
      check(integer(row.nextRng, 0, Number.MAX_SAFE_INTEGER - 1), 'RNG counter');
      result = guestDraw(this.options.seed, row.binding.id, row.binding.instance, row.nextRng);
      row.nextRng++;
    } else result = this.options.world.read(op, a, b, row.context);
    check(Number.isFinite(result), 'nonfinite read');
    if (op === 9) this.observe(row, result, true);
    if (this.options.trace) this.trace({ kind: 'read', tick: this.tick, binding: row.binding.id, op, a, b, result });
    return result;
  }
  private list(op: number, a: number, b: number, out: number, cap: number): number {
    const row = this.current(), capability = listNames.get(op), view = this.listViews[cap];
    check(capability !== undefined && row.script.lists.includes(capability) && Number.isFinite(a) && Number.isFinite(b), 'list capability');
    check(integer(cap, 0, 96) && view !== undefined && integer(out) && out % 8 === 0 && row.module !== null && out + cap * 8 <= row.module.memory.buffer.byteLength, 'list range');
    if (op === 1) this.id(row, 'zones', a);
    if (op === 2 || op === 5) this.actor(row, a);
    if (op === 2) check(b >= 0, 'list radius');
    if (op === 5) this.actor(row, b);
    view.fill(0); const count = this.options.world.list(op, a, b, view, row.context);
    check(integer(count, 0, cap), 'list count');
    const memory = row.module?.view; check(memory !== undefined, 'list without a module');
    for (let i = 0; i < count; i++) { const value = view[i] ?? Number.NaN; check(Number.isFinite(value), 'nonfinite list'); memory.setFloat64(out + i * 8, value, true); if (op === 1 || op === 2) this.observe(row, value, op === 2); }
    if (this.options.trace) this.trace({ kind: 'list', tick: this.tick, binding: row.binding.id, op, a, b, result: Array.from(view.subarray(0, count)) });
    return count;
  }
  private validateCommand(row: BindingState, command: ScriptCommand): void {
    const [op, target, a, b] = command, capability = commandNames.get(op);
    check(capability !== undefined && op < 100 && row.script.commands.includes(capability), 'command capability');
    check(integer(target), 'command target');
    if (op === SCRIPT_COMMANDS['body.spawn']) {
      check(target === 0 && b === 0 && command[4] === 0, 'body spawn arguments'); this.id(row, 'bodies', a); return;
    }
    if (op === SCRIPT_COMMANDS['body.teleport'] || op === SCRIPT_COMMANDS['body.place']) { this.id(row, 'bodies', target); return; }
    if (op === SCRIPT_COMMANDS['body.visible'] || op === SCRIPT_COMMANDS['body.retire']) {
      this.id(row, 'bodies', target); check(b === 0 && command[4] === 0 && (op === SCRIPT_COMMANDS['body.visible'] ? a === 0 || a === 1 : a === 0), 'body state arguments'); return;
    }
    if (op === SCRIPT_COMMANDS['collider.enabled']) {
      check(target === 0 && (b === 0 || b === 1) && command[4] === 0, 'collider arguments'); this.id(row, 'colliders', a); return;
    }
    // HOST-AUDIT HA15: a camp is named among the row's spawns; a goal's radius is 0 (let go) or more, a centre has none
    if (op === SCRIPT_COMMANDS['camp.goal'] || op === SCRIPT_COMMANDS['camp.centre']) {
      this.id(row, 'spawns', target); const r = command[4];
      check(Number.isFinite(a) && Number.isFinite(b) && (op === SCRIPT_COMMANDS['camp.goal'] ? Number.isFinite(r) && r >= 0 : r === 0), 'camp arguments'); return;
    }
    // TE-ENG1: `field` on target 0 writes the scene's public shared field (panels and colliders read it), never an actor's.
    if (ownedCommands.has(op) && !(op === 4 && target === 0)) check(row.owners.has(target), 'command ownership');
    else if (target !== 0) { this.actor(row, target); check(playerCommands.has(op) || row.players.has(target) || row.owners.has(target), 'command ownership'); }
    if (op === 1 || op === 2) { this.id(row, op === 1 ? 'moves' : 'strikes', a); if (b !== 0) this.actor(row, b); }
    if (op === 4) this.id(row, 'fields', a);
    if (op === 5) { check(target === 0, 'spawn target'); this.id(row, 'spawns', a); }
    if (op === 7) { this.id(row, 'flags', a); check(b === 0 || b === 1, 'flag value'); }
    if (op === 8) { check(target === 0 && b >= 0 && b <= (Number.MAX_SAFE_INTEGER - this.tick) / 60, 'timer duration'); this.id(row, 'timers', a); }
    if (op === 9) this.id(row, 'signals', a);
    if (op === 10) this.id(row, 'facts', a);
    if (op === 11) this.id(row, 'rewards', a);
    if (op === 12) this.id(row, 'cues', a);
    if (op === 13) this.id(row, 'channels', a);
    if (op === 14) this.id(row, 'impulses', a);
    // phase, win, fail, guard and (HOST-AUDIT HA18) begin: a scripted fight's start (`ENCOUNTER_BEGIN_VERB`)
    if (op === 15) check(target === 0 && integer(a, 1, 5), 'encounter verb');
    if (op === 16) this.id(row, 'weather', a);
    if (op === SCRIPT_COMMANDS.lockable) check((a === 0 || a === 1) && b === 0 && command[4] === 0, 'lockable value');
    if (op === SCRIPT_COMMANDS.heal) check(a > 0 && a <= 1_000_000 && b === 0 && command[4] === 0, 'heal amount');
    if (op === SCRIPT_COMMANDS.pull) check(target !== 0 && a > 0 && a <= 30 && row.owners.has(b) && command[4] === 0, 'pull arguments');
    if (op === SCRIPT_COMMANDS.ability) { this.id(row, 'strikes', a); check(b === 0 && command[4] === 0, 'ability arguments'); }
    if (op === SCRIPT_COMMANDS.actorChannel) check(integer(a, 0, 3) && b >= 0 && b <= 1 && command[4] === 0, 'actor channel value');
    if (op === SCRIPT_COMMANDS.root) check(target !== 0 && a > 0 && a <= 10 && b === 0 && command[4] === 0, 'root time');
  }
  private named(row: BindingState, values: Float64Array): Slots {
    const out: Slots = {};
    for (let i = 0; i < row.script.state.length; i++) { const slot = row.script.state[i]; if (slot) out[slot.name] = slot.type === 'bool' ? values[i] === 1 : values[i] ?? 0; }
    return out;
  }
  private savedTimers(row: BindingState, values: Float64Array): Record<string, number> {
    const out: Record<string, number> = {};
    for (let i = 0; i < values.length; i++) { const key = row.timerNames[i], deadline = values[i] ?? 0; if (key !== undefined && deadline > 0) out[key] = Math.max(0, (deadline - this.tick) / 60); }
    return out;
  }
  state(binding: number): Readonly<Slots> { check(!this.busy, 'state during call'); const row = this.row(binding); return this.named(row, row.values); }
  metrics(): readonly DecisionMetrics[] { return this.rows.map(row => ({ ...row.metric, disabled: row.disabled, carried: row.queue.size })); }
  snapshot(): DecisionSnapshot {
    check(!this.busy, 'snapshot during call');
    return { version: 1, tick: this.tick,
      bindings: this.rows.map(row => ({ id: row.binding.id, script: row.script.id, stateVersion: row.script.stateVersion,
        slots: this.named(row, row.values), timers: this.savedTimers(row, row.timers), rng: row.rng, failures: row.failures,
        disabled: row.disabled, pending: row.queue.saved(), lastCall: row.lastCall, ...(row.enabled === undefined ? {} : { enabled: row.enabled }) })),
      staged: this.rows.filter(row => row.staged !== null).map(row => {
        const saved: DecisionSnapshot['staged'][number] = { binding: row.binding.id, tick: this.tick,
          observed: [...row.observed], commands: row.commands.map(command => [...command]), slots: this.named(row, row.next),
          timers: this.savedTimers(row, row.nextTimers), rng: row.nextRng, lastCall: row.nextLastCall };
        if (row.external !== null) saved.external = row.external.map(command => [...command]);
        return saved;
      }),
    };
  }
  restore(input: DecisionSnapshot): void { this.prepareRestore(input)(); }
  /** Validate the complete continuation and native command suffix without
   * mutation or Wasm. The nonthrowing owner commit is guarded against a stale
   * capture. Used by the v2 runner as well as quiet restore, never content. */
  prepareRestore(input: DecisionSnapshot): (() => void) & { readonly validate: () => void } {
    check(!this.busy, 'restore during call'); this.busy = true;
    try {
    const snapshot = structuredClone(input);
    check(integer(snapshot.version, 1, 1) && integer(snapshot.tick) && snapshot.bindings.length === this.rows.length, 'snapshot identity');
    const staged = new Map<number, DecisionSnapshot['staged'][number]>();
    let commands = 0;
    for (const value of snapshot.staged) { check(!staged.has(value.binding) && this.bindings.has(value.binding), 'staged binding'); staged.set(value.binding, value); commands += value.commands.length + (value.external?.length ?? 0); }
    check(staged.size <= 64 && commands <= 128, 'snapshot quotas');
    const prepared = this.rows.map(row => {
      const saved = snapshot.bindings.find(value => value.id === row.binding.id);
      check(saved !== undefined && saved.script === row.script.id && saved.stateVersion === row.script.stateVersion, 'snapshot binding/version');
      check(integer(saved.rng) && integer(saved.failures, 0, 3) && saved.disabled === (saved.failures >= 3)
        && (saved.enabled === undefined || typeof saved.enabled === 'boolean')
        && (saved.lastCall === null || integer(saved.lastCall, 0, snapshot.tick)), 'snapshot counters');
      const decodeSlots = (slots: Readonly<Slots>): Float64Array => {
        check(Object.keys(slots).length === row.script.state.length, 'snapshot slots');
        return Float64Array.from(row.script.state.map(slot => { const value = slots[slot.name]; check(value !== undefined, 'snapshot slot missing'); return slotNumber(slot, value); }));
      };
      const decodeTimers = (timers: Readonly<Record<string, number>>): Float64Array => {
        for (const [key, value] of Object.entries(timers)) check(row.timerNames.includes(key) && Number.isFinite(value) && value >= 0 && value <= (Number.MAX_SAFE_INTEGER - snapshot.tick) / 60, 'snapshot timer');
        return Float64Array.from(row.timerNames.map(key => Object.hasOwn(timers, key) ? snapshot.tick + (timers[key] ?? 0) * 60 : 0));
      };
      const values = decodeSlots(saved.slots), timers = decodeTimers(saved.timers), queue = new EventQueue();
      for (const event of saved.pending) { const eventName = eventNames.get(event[0]); check(width(event, 6) && event.every(Number.isFinite) && (event[0] === SCRIPT_WAKE_EVENT ? subscribesWake(row.script) : eventName !== undefined && row.script.on.includes(eventName)), 'snapshot event'); queue.push(...event); }
      const pending = staged.get(row.binding.id);
      let transaction: DecisionCommit | null = null, next = values, nextTimers = timers;
      if (pending) {
        check(!saved.disabled && (snapshot.tick - (this.options.externalPhase ?? 0)) % (this.options.externalDivisor ?? 6) === 0 && pending.tick === snapshot.tick && pending.lastCall === snapshot.tick
          && integer(pending.rng) && pending.commands.length <= 32, 'snapshot staged tick');
        next = decodeSlots(pending.slots); nextTimers = decodeTimers(pending.timers);
        const observed = new Set(pending.observed); for (const actor of observed) check(integer(actor, 1), 'snapshot observed actor');
        const validation = { ...row, observed, players: observed, owners: observed };
        let spawns = 0, timerCount = 0;
        for (const command of pending.commands) {
          check(width(command, 5) && command.every(Number.isFinite), 'snapshot command');
          this.validateCommand(validation, command);
          if (command[0] === 5 || command[0] === SCRIPT_COMMANDS['body.spawn']) spawns++;
          if (command[0] === 8) timerCount++;
        }
        check(spawns <= 4 && timerCount <= 8, 'snapshot spawn/timer quotas');
        const context: DecisionContext = { tick: snapshot.tick, script: row.script, binding: row.binding, observed };
        // The authoritative world revalidates the entire mixed bank before any
        // branch can publish. V1 retains its exact command tuple and save wire.
        this.options.world.enter?.(context);
        if (pending.external === undefined) transaction = this.options.world.prepare(pending.commands, context);
        else {
          const prepare = this.options.world.prepareExternal;
          check(this.options.externalDivisor !== undefined && prepare !== undefined && pending.commands.length === 0
            && externalCommands(pending.external), 'external command authority');
          let externalSpawns = 0, externalTimers = 0;
          for (const command of pending.external) {
            if (command[0] <= 13) {
              check(Object.is(command[5],0), 'external native command padding');
              this.validateCommand(validation,[command[0],command[1],command[2],command[3],command[4]]);
              if (command[0] === 5) externalSpawns++;
              if (command[0] === 8) externalTimers++;
            }
          }
          check(externalSpawns <= 4 && externalTimers <= 8, 'external spawn/timer quotas');
          transaction = prepare(pending.external,context);
        }
      }
      return { row, saved, values, timers, queue, pending, transaction, next, nextTimers };
    });
    const revision = this.revision;
    const validate = (): void => { check(!this.busy && this.revision === revision, 'stale prepared continuation'); };
    return Object.assign(() => {
      validate();
      this.busy = true;
      try {
    this.tick = snapshot.tick;
    for (const value of prepared) {
      const { row, saved, pending } = value;
      row.values.set(value.values); row.timers.set(value.timers); row.queue = value.queue;
      // H8: seats and waiting input edges are this tick's, never saved; the room seats the row again before its next step
      row.seats = []; row.edges.length = 0;
      row.rng = saved.rng; row.failures = saved.failures; row.disabled = saved.disabled; row.lastCall = saved.lastCall;
      if (saved.enabled === undefined) delete row.enabled; else row.enabled = saved.enabled;
      row.next.set(value.next); row.nextTimers.set(value.nextTimers); row.staged = value.transaction;
      row.nextRng = pending?.rng ?? saved.rng; row.nextLastCall = pending?.lastCall ?? 0; row.commands.length = 0;
      row.external = pending?.external?.map(command => [...command]) ?? null;
      row.observed.clear(); for (const actor of pending?.observed ?? []) row.observed.add(actor);
      for (const command of pending?.commands ?? []) row.commands.push([...command]);
      row.context.tick = snapshot.tick;
    }
      this.revision++;
      } finally { this.busy = false; }
    }, { validate });
    } finally { this.busy = false; }
  }
  private trace(entry: DecisionTrace): void {
    // Diagnostics cannot change refusal/commit semantics if a tooling observer throws.
    try { this.options.trace?.(entry); } catch { /* Tooling is outside the simulation transaction. */ }
  }
}
