import * as scriptLimits from '@wildshard/format/scriptLimits';
import { SCRIPT_PARAMETER_QUERY } from '@wildshard/format/scriptAbi';
import { SCRIPT_OP, type ScriptEffect, type ScriptEvent, type ScriptWorld } from './effects';
import { scriptFailure } from './strings';
import type { Scope } from '../app/scope';
import { checkpointByteText } from './checkpointBytes';
import { scriptEnter, scriptLeave } from './scriptClock';
import { ownedArray } from '../core/ownedBuffer';
import { admitScriptV2 } from '@wildshard/format/scriptAdmissionV2';
import { NumericModuleV2, NUMERIC_V2_STATE, numericModuleIsV2 } from './numericModuleV2';

/** Existing host limit type is defined by pure format admission. */
export type ScriptLimits = scriptLimits.ScriptLimits;
/** Existing host defaults retain the identical defining format object. */
export const SCRIPT_LIMITS: typeof scriptLimits.SCRIPT_LIMITS = scriptLimits.SCRIPT_LIMITS;
/** Deterministic, read-only query input/output; replies may be recorded for replay/conformance. */
export type ScriptQuery = (kind: number, input: readonly number[], entity: number) => readonly number[];
/** A complete linear-memory + mutable-global snapshot, never a live view of Wasm state. */
export interface ScriptSnapshot { memory: Uint8Array; globals: ReadonlyMap<string, number | bigint> }
/** JSON-compatible complete continuation; counters, pending events and quarantine history affect replay. */
export interface ScriptHostState {
  tick: number; used: { effects: number; spawns: number; events: number; queries: number; fuel: number }; pending: readonly ScriptEvent[];
  modules: readonly { name: string; memory: readonly number[]; globals: readonly { name: string; type: 'number' | 'bigint'; value: string }[]; failures: number; disabled: boolean }[];
}
/** Host-owned schedulers retain events for sleeping bindings and consume request-only outputs without redelivery. */
export interface ScriptEventDelivery { targets: ReadonlySet<number>; consume: ReadonlySet<number> }
/** Results expose validated requests only after the atomic world-state transaction succeeds. */
export interface ScriptCall { ok: boolean; effects: readonly ScriptEffect[]; events: readonly ScriptEvent[]; fuel: number; reason: string | undefined; disabled: boolean }
/** Host dependencies are explicitly installed; no import creates an instance or changes a service. */
export interface ScriptHostOptions {
  world: ScriptWorld; query: ScriptQuery; limits?: Partial<ScriptLimits>; development?: boolean; toast?: (text: string) => void; onDisabled?: (disabled: ScriptDisabled) => void;
  /** A call's effect records (and their list) and its query inputs are refilled by the module's next call or query: for a
   * caller and a query port that read them only inside that call (a presentation lane); anything kept must be copied. */
  transientCallData?: boolean;
}
/** A module crossed its failure limit and stays switched off (G168): told once per module, never on a restored checkpoint. */
export interface ScriptDisabled { module: string; entity: string; reason: string; failures: number }
interface Layout { input: number; inputBytes: number; output: number; outputRecords: number }
/** What a module's admission fixed (WASM-HOST H26: v2 modules keep it empty; their state is the numeric slots). */
interface ScriptAdmission { initialPages: number; maximumPages: number; globals: readonly string[]; functions: number }
interface Running { memory: WebAssembly.Memory; instance: WebAssembly.Instance }
interface OwnedSnapshot { memory: Uint8Array; globals: Map<string, number | bigint> }
interface ModuleState { bytes: Uint8Array; admission: ScriptAdmission; maximumPages: number; running: Running | undefined; layout: Layout; good: OwnedSnapshot; spare?: OwnedSnapshot; records?: ScriptEffect[]; query?: number[]; failures: number; disabled: boolean; remaining: number; depth: number; entity: number; busy: boolean;
  /** WASM-HOST H13: an ABI v2 numeric module and its committed state slots; its `good` snapshot is those slots' bytes. */
  v2?: { module: NumericModuleV2; state: Float64Array } }
const V2_STATE_BYTES = NUMERIC_V2_STATE * 8;
/** A v2 module's committed state as a snapshot: its slots' bytes, no globals. */
function stateSnapshot(state: Float64Array): OwnedSnapshot { return { memory: Uint8Array.from(new Uint8Array(state.buffer, state.byteOffset, V2_STATE_BYTES)), globals: new Map() }; }
/** Saved slots back into live state; any other shape (a v0 module's memory, W17) restarts the module's state at zero. */
function restoreSlots(target: Float64Array, memory: Uint8Array): void {
  if (memory.length !== V2_STATE_BYTES) { target.fill(0); return; }
  new Uint8Array(target.buffer, target.byteOffset, V2_STATE_BYTES).set(memory);
  if (!target.every(Number.isFinite)) target.fill(0);
}
/** Every installed module is ABI v2 (WASM-HOST H13 deleted ABI 0). */
function installed(state: ModuleState): NonNullable<ModuleState['v2']> { if (state.v2 === undefined) throw new Error('Missing v2 module'); return state.v2; }
function integer(n: number, min: number, max: number): boolean { return Number.isSafeInteger(n) && n >= min && n <= max; }
/** WASM-HOST H13: v0 leased fresh memories ahead of install; an ABI v2 module owns its fixed memory (ScriptModuleV2), so
 * a lease only checks that every module is ABI v2 and holds nothing. The owner and yield mode stay the callers' contract. */
export function prepareScriptMemoryLease(modules: readonly Uint8Array[], owner: Scope, _yieldMode: 'frame' | 'task'): Promise<() => void> {
  if (owner.disposed) return Promise.reject(new Error('Script memory preparation owner disposed'));
  if (modules.length > SCRIPT_LIMITS.instances || modules.some(bytes => !numericModuleIsV2(bytes))) return Promise.reject(new Error('Invalid script memory preparation'));
  return Promise.resolve(() => { /* nothing leased */ });
}

function finiteAll(values: readonly number[]): boolean { for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false; return true; }
const NO_NUMBERS: readonly number[] = Object.freeze([]), NO_EVENTS: readonly ScriptEvent[] = Object.freeze([]);
function clone(s: ScriptSnapshot): OwnedSnapshot { return { memory: s.memory.slice(), globals: new Map(s.globals) }; }
/** Keep the JSON byte array detached without allocating a typed-array iterator
 * result per byte or repeatedly growing the output backing store. */
function checkpointMemory(source: Uint8Array): number[] {
  const memory: number[] = []; memory.length = source.length;
  for (let index = 0; index < source.length; index++) memory[index] = source[index] ?? 0;
  return memory;
}
/** One module instance per host; every call carries its current entity handle in IN[3]. */
export class ScriptHost {
  readonly world: ScriptWorld;
  readonly limits: Readonly<ScriptLimits>;
  private readonly options: ScriptHostOptions;
  private readonly modules = new Map<string, ModuleState>();
  private tick = -1;
  private used = { effects: 0, spawns: 0, events: 0, queries: 0, fuel: 0 };
  private pending: ScriptEvent[] = [];
  private active = false;
  private reservedMemory = 0;
  private readonly observed = { revision: 0, used: [0, 0, 0, 0, 0], pending: [] as ScriptEvent[], modules: new Map<string, { memory: Uint8Array; globals: Map<string, number | bigint>; failures: number; disabled: boolean }>() };
  constructor(options: ScriptHostOptions) {
    this.options = { ...options }; this.world = options.world;
    const limits = { ...SCRIPT_LIMITS, ...options.limits };
    for (const key of Object.keys(SCRIPT_LIMITS) as (keyof ScriptLimits)[]) if (!integer(limits[key], 1, SCRIPT_LIMITS[key])) throw new Error(`Invalid script limit: ${key}`);
    this.limits = Object.freeze(limits);
  }
  /** Read the authoritative tick without copying module memories or checkpoint data. */
  get currentTick(): number { return this.tick; }

  /** Admit before installing. WASM-HOST H13 (W5): ABI 0 was deleted, so a module is ABI v2 or refused. */
  install(name: string, bytes: Uint8Array, seedLo = 0, seedHi = 0): void {
    if (this.active || this.modules.has(name) || this.modules.size >= this.limits.instances) throw new Error('Instance allowance or duplicate module');
    if (!integer(seedLo, -0x80000000, 0x7fffffff) || !integer(seedHi, -0x80000000, 0x7fffffff)) throw new Error('Invalid seed');
    const owned = new Uint8Array(bytes);
    if (!numericModuleIsV2(owned)) throw new Error('ABI 0 script modules were deleted (WASM-HOST H13): port the module to ABI v2');
    this.installV2(name, owned);
  }
  /** WASM-HOST H13: an ABI v2 numeric module keeps no instance between calls; its 16 state slots are its continuation. */
  private installV2(name: string, owned: Uint8Array): void {
    const pages = admitScriptV2(owned, { lane: 'sim' }).initialPages;
    if (pages * 65536 > this.limits.memoryBytes - this.reservedMemory) throw new Error('Aggregate script memory allowance');
    const slots = ownedArray(Float64Array, NUMERIC_V2_STATE, { owner: 'script-host-v2', kind: 'scratch' });
    const state: ModuleState = { bytes: owned, admission: { initialPages: 0, maximumPages: 0, globals: [], functions: 0 }, maximumPages: 0, running: undefined,
      layout: { input: -1, inputBytes: 0, output: -1, outputRecords: 0 }, good: stateSnapshot(slots), failures: 0, disabled: false, remaining: this.limits.fuelPerCall,
      depth: 0, entity: 0, busy: false, v2: { module: new NumericModuleV2(owned, pages), state: slots } };
    this.modules.set(name, state); this.reservedMemory += pages * 65536;
  }
  /** Reset shared allowances only for a strictly later fixed tick; return prior queued events in insertion order. */
  beginTick(tick: number, delivery?: ScriptEventDelivery): readonly ScriptEvent[] {
    if (this.active || !integer(tick, 0, Number.MAX_SAFE_INTEGER) || tick <= this.tick) throw new Error('Non-monotonic script tick');
    if (delivery !== undefined) {
      for (const id of delivery.targets) if (!integer(id, 1, 0x7fffffff) || delivery.consume.has(id)) throw new Error('Invalid scheduled event delivery');
      for (const id of delivery.consume) if (!integer(id, 1, 0x7fffffff)) throw new Error('Invalid scheduled event delivery');
    }
    // The allowance record is reset in place: checkpoints and restores copy it, nothing else holds it.
    const used = this.used; used.effects = 0; used.spawns = 0; used.queries = 0; used.fuel = 0;
    if (this.pending.length === 0) { this.tick = tick; used.events = 0; return NO_EVENTS; }
    const events: ScriptEvent[] = [], retained: ScriptEvent[] = [];
    for (const event of this.pending) {
      if (delivery?.consume.has(event.target)) continue;
      (delivery === undefined || delivery.targets.has(event.target) ? events : retained).push({ ...event });
    }
    // Retained events occupy the same allowance as deliveries and newly emitted events.
    this.tick = tick; used.events = retained.length; this.pending = retained; return events;
  }
  /** Take back events a caller read straight from its own call's result (an item hook's answer): nothing else delivers
   *  them, so left queued each would hold one of the lane's event slots for good (TEMPLATE-E2E TC-SHIP-e2). */
  consumed(events: readonly ScriptEvent[]): void { if (events.length > 0) this.pending = this.pending.filter(event => !events.includes(event)); }
  /** Drop what is queued for entities that have left, so it holds no allowance and no save names them. */
  forget(handles: readonly number[]): void { if (handles.length > 0) this.pending = this.pending.filter(event => !handles.includes(event.target)); }
  /** Queue a declared gameplay/scene event for the next script tick, under the same bounded event allowance. */
  enqueue(event: ScriptEvent): void {
    if (this.active || this.pending.length >= this.limits.events) throw new Error('Script event queue allowance');
    const checked = this.world.prepare([{ op: SCRIPT_OP.event, a: event.type, b: event.target, c: event.value, d: 0 }], event.target, 0, 1);
    this.pending.push(...checked.events);
  }
  /**
   * Advances when anything checkpoint() carries other than the tick and the ABI scratch rows (module memories and
   * globals, failure history, allowances, pending events) differs from what the previous call saw. It compares in place against the copies it
   * kept and copies only what changed, so an idle caller allocates nothing.
   */
  stateRevision(): number {
    const seen = this.observed, used = this.used, last = seen.used; let changed = false;
    if (last[0] !== used.effects || last[1] !== used.spawns || last[2] !== used.events || last[3] !== used.queries || last[4] !== used.fuel) {
      last[0] = used.effects; last[1] = used.spawns; last[2] = used.events; last[3] = used.queries; last[4] = used.fuel; changed = true;
    }
    let same = seen.pending.length === this.pending.length;
    for (let i = 0; same && i < this.pending.length; i++) { const a = seen.pending[i], b = this.pending[i]; same = a !== undefined && b !== undefined && a.type === b.type && a.target === b.target && Object.is(a.value, b.value); }
    if (!same) { seen.pending = this.pending.map((e) => ({ ...e })); changed = true; }
    for (const [name, state] of this.modules) {
      const good = state.good, row = seen.modules.get(name);
      if (row === undefined || row.memory.length !== good.memory.length) {
        seen.modules.set(name, { memory: good.memory.slice(), globals: new Map(good.globals), failures: state.failures, disabled: state.disabled }); changed = true; continue;
      }
      if (row.failures !== state.failures || row.disabled !== state.disabled) { row.failures = state.failures; row.disabled = state.disabled; changed = true; }
      let globals = row.globals.size === good.globals.size;
      if (globals) for (const [key, value] of good.globals) if (!Object.is(row.globals.get(key), value)) { globals = false; break; }
      if (!globals) { row.globals = new Map(good.globals); changed = true; }
      // The ABI input and output rows are cleared and refilled (the tick included) before any guest code runs on a call,
      // so their bytes never reach a later call or a restore's future: they are not compared.
      const memory = good.memory, kept = row.memory, { input, inputBytes, output, outputRecords } = state.layout;
      for (let i = 0; i < memory.length; i++) {
        if (i === input) { i += inputBytes - 1; continue; }
        if (i === output) { i += outputRecords * 40 - 1; continue; }
        if (memory[i] !== kept[i]) { kept.set(memory); changed = true; break; }
      }
    }
    if (changed) seen.revision++;
    return seen.revision;
  }
  /** Snapshot copies are safe to retain for deterministic replay. */
  snapshot(name: string): ScriptSnapshot { const state = this.modules.get(name); if (!state) throw new Error('Unknown module'); return clone(state.good); }
  /** Admission can detect a refused call without copying every guest memory into a checkpoint. */
  get failureCount(): number { let total = 0; for (const state of this.modules.values()) total += state.failures; return total; }
  /** Capture at a fixed-step boundary; module memory and globals are detached copies. */
  checkpoint(): ScriptHostState {
    if (this.active) throw new Error('Active script checkpoint');
    return { tick: this.tick, used: { ...this.used }, pending: this.pending.map((e) => ({ ...e })), modules: [...this.modules].map(([name, state]) => ({
      name, memory: checkpointMemory(state.good.memory), globals: [...state.good.globals].map(([key, value]) => ({ name: key, type: typeof value === 'bigint' ? 'bigint' as const : 'number' as const, value: String(value) })), failures: state.failures, disabled: state.disabled,
    })) };
  }
  /** Same historical replay wire as checkpoint(), without boxed byte arrays.
   * Public checkpoint() stays detached and mutable for in-memory callers. */
  checkpointText(): string {
    if (this.active) throw new Error('Active script checkpoint');
    const modules: string[] = [];
    for (const [name, state] of this.modules) {
      const globals = [...state.good.globals].map(([key, value]) => ({ name: key,
        type: typeof value === 'bigint' ? 'bigint' : 'number', value: String(value) }));
      modules.push(`{"name":${JSON.stringify(name)},"memory":${checkpointByteText(state.good.memory)},"globals":${JSON.stringify(globals)},"failures":${state.failures},"disabled":${state.disabled}}`);
    }
    return `{"tick":${this.tick},"used":${JSON.stringify(this.used)},"pending":${JSON.stringify(this.pending)},"modules":[${modules.join(',')}]}`;
  }
  /** Validate every module before publishing; reuse equal-sized memories without running initialization, queries or author functions. */
  restoreState(saved: ScriptHostState): void {
    if (this.active || !integer(saved.tick, -1, Number.MAX_SAFE_INTEGER) || saved.modules.length !== this.modules.size
      || new Set(saved.modules.map((m) => m.name)).size !== saved.modules.length || Object.values(saved.used).some((n) => !integer(n, 0, Number.MAX_SAFE_INTEGER))
      || saved.pending.length > this.limits.events || saved.pending.some((e) => !integer(e.type, 1, 0x7fffffff) || !integer(e.target, 1, 0x7fffffff) || !Number.isFinite(e.value))) throw new Error('Invalid host checkpoint');
    const slots: { state: ModuleState; memory: Uint8Array; failures: number; disabled: boolean }[] = [];
    for (const entry of saved.modules) {
      const state = this.modules.get(entry.name);
      // W17: a v0 module's saved memory and globals restart its v2 port's slots at zero (restoreSlots)
      if (state === undefined || !integer(entry.failures, 0, Number.MAX_SAFE_INTEGER) || entry.disabled !== (entry.failures >= this.limits.failures)
        || entry.memory.some((n) => !integer(n, 0, 255))) throw new Error('Invalid module checkpoint');
      slots.push({ state, memory: Uint8Array.from(entry.memory), failures: entry.failures, disabled: entry.disabled });
    }
    for (const entry of slots) if (entry.state.v2 !== undefined) {
      restoreSlots(entry.state.v2.state, entry.memory); entry.state.good = stateSnapshot(entry.state.v2.state);
      entry.state.failures = entry.failures; entry.state.disabled = entry.disabled; entry.state.busy = false;
    }
    this.tick = saved.tick; this.used = { ...saved.used }; this.pending = saved.pending.map((e) => ({ ...e }));
  }
  /**
   * Return a module to a snapshot of its own in place (a pure call's admitted state): the bytes are copied into the live
   * memory and the globals set, with no new instance, when the memory has not grown; otherwise as `restore`.
   */
  rewind(name: string, saved: ScriptSnapshot): void {
    const state = this.modules.get(name); if (!state || this.active) throw new Error('Unknown or active module');
    const v2 = installed(state); restoreSlots(v2.state, saved.memory); state.good = stateSnapshot(v2.state); state.remaining = this.limits.fuelPerCall;
  }
  /** Restore complete state into a new instance without running initialization again. */
  restore(name: string, saved: ScriptSnapshot): void {
    const state = this.modules.get(name); if (!state || this.active) throw new Error('Unknown or active module');
    const v2 = installed(state); restoreSlots(v2.state, saved.memory); state.good = stateSnapshot(v2.state); state.remaining = this.limits.fuelPerCall;
  }
  /** Resume only by an explicit host action; repeated offenders remain disabled. */
  resume(name: string, entity: number): void { const state = this.modules.get(name); if (!state || state.disabled || this.active) throw new Error('Disabled or active module'); this.world.freeze(entity, false); }
  /** Execute and validate a full batch, then publish numeric world state and script snapshot together. */
  call(name: string, entity: number, input: readonly number[], events: readonly number[] = NO_NUMBERS): ScriptCall {
    return this.runCall(name, entity, input, events, true);
  }
  /** The identical committed call when its caller does not consume a result
   * envelope. Validation, quotas, snapshots and failure notifications still run. */
  callWithoutResult(name: string, entity: number, input: readonly number[], events: readonly number[] = NO_NUMBERS): void {
    this.runCall(name, entity, input, events, false);
  }
  private runCall(name: string, entity: number, input: readonly number[], events: readonly number[], retain: true): ScriptCall;
  private runCall(name: string, entity: number, input: readonly number[], events: readonly number[], retain: false): void;
  private runCall(name: string, entity: number, input: readonly number[], events: readonly number[], retain: boolean): ScriptCall | void {
    const state = this.modules.get(name), available = this.world.callable(entity);
    if (!state || !available || state.disabled) return retain ? { ok: false, effects: [], events: [], fuel: 0, reason: 'Unavailable script/entity', disabled: state?.disabled ?? false } : undefined;
    if (this.used.fuel >= this.limits.fuelPerTick) return retain ? { ok: false, effects: [], events: [], fuel: 0, reason: 'Script tick fuel allowance', disabled: false } : undefined;
    if (this.active || this.tick < 0) throw new Error('Reentrant call or missing fixed tick');
    state.remaining = this.limits.fuelPerCall; state.depth = 0; state.entity = entity; state.busy = true; this.active = true;
    scriptEnter(); // WASM-HOST H21: guest time, its checks and snapshot included
    try {
      if (input.length > 32 || input[0] !== this.tick || !finiteAll(input) || events.length % 6 !== 0 || events.length / 6 + this.used.events > this.limits.events || !finiteAll(events)) throw new Error('Invalid input/events');
      this.used.events += events.length / 6;
      return this.runV2(state, installed(state), entity, input, events, retain);
    } catch (error) {
      const fuel = this.limits.fuelPerCall - state.remaining;
      state.failures++; state.disabled = state.failures >= this.limits.failures;
      state.remaining = this.limits.fuelPerCall; state.depth = 0;
      this.world.freeze(entity, true);
      const reason = error instanceof Error ? error.message : 'Script trap';
      if (this.options.development) this.options.toast?.(scriptFailure(this.world.entity(entity)?.name ?? String(entity), name, reason, state.disabled));
      // a disabled module never reaches this call, so this is its one crossing
      if (state.disabled) this.options.onDisabled?.({ module: name, entity: this.world.entity(entity)?.name ?? String(entity), reason, failures: state.failures });
      return retain ? { ok: false, effects: [], events: [], fuel, reason, disabled: state.disabled } : undefined;
    } finally { scriptLeave(); state.busy = false; this.active = false; }
  }
  /** One numeric call on an ABI v2 module: the same input row (its entity slot the content handle), events, queries,
   *  allowances and transaction v0 had; its state slots commit with the world transaction. A throw is the call's trap. */
  private runV2(state: ModuleState, v2: NonNullable<ModuleState['v2']>, entity: number, input: readonly number[], events: readonly number[], retain: boolean): ScriptCall | undefined {
    const row = [...input]; row[3] = this.world.contentHandle(entity);
    const candidate = Float64Array.from(v2.state);
    const result = v2.module.call({ tick: this.tick, entity, input: row, events, state: candidate, fuel: Math.min(this.limits.fuelPerCall, this.limits.fuelPerTick - this.used.fuel),
      query: (kind, request) => {
        if (!integer(kind, 1, 4) && kind !== SCRIPT_PARAMETER_QUERY) throw new Error('Unknown query');
        if (++this.used.queries > this.limits.queries || !request.every(n => Number.isFinite(n) && Math.abs(n) <= 10000)) throw new Error('Query allowance or input');
        return this.options.query(kind, request, entity);
      } });
    state.remaining = this.limits.fuelPerCall - result.fuel; this.used.fuel += result.fuel;
    if (this.used.fuel > this.limits.fuelPerTick) throw new Error('Script tick fuel exhausted');
    const effects = result.effects, count = effects.length;
    if (count + this.used.effects > this.limits.effects) throw new Error('Effect allowance');
    const eventAllowance = Math.min(this.limits.events - this.used.events, this.limits.events - this.pending.length);
    const tx = this.world.prepare(effects, entity, this.limits.spawns - this.used.spawns, eventAllowance);
    tx.commit(); v2.state.set(candidate); state.good = stateSnapshot(v2.state);
    this.used.effects += count; this.used.spawns += tx.spawns; this.used.events += tx.events.length; if (tx.events.length > 0) this.pending.push(...tx.events);
    // read once whether or not the caller keeps the result, as the v0 call does: a discarded result reads what a kept one does
    const publishedEvents = tx.events;
    return retain ? { ok: true, effects, events: publishedEvents, fuel: result.fuel, reason: undefined, disabled: false } : undefined;
  }

}
