/**
 * WASM-HOST H9: the view frame lane (SCRIPT-ABI v2, lane 3). One admitted view module per owner, in its own fixed memory
 * that persists between frames: the host writes the v2 header, the region directory, each binding's row and its
 * stamped public sample columns, calls `ws_view(dt, alpha, fuel)` once per scheduled frame, then validates the whole
 * candidate frame (every changed transform against its host-owned target and translation / scale / shear bounds, the
 * complete channel bank finite) before anything reaches a target; `upload` runs only after the frame validated. A trap,
 * an invalid frame or a fuel refusal uploads nothing and freezes the binding the guest's hint names (else the module);
 * frozen targets never upload again. The rate is host-owned: display rate, halved after three successive scheduled
 * calls over the time target, never below 15 Hz while the display supplies it, one level back after 120 calls each
 * under half the target. Native owners may continue the host clock alongside their guest memory.
 *
 * HOST-AUDIT HA7: a view module may also propose view commands (kind 10, the sim lanes' command record: binding, id,
 * target, request, six f64 operands) when its rows lend the region a capacity and name the ids; they land through
 * `command` after the frame validated, a frozen binding's skipped. HA16: the owner's `admits` may refuse a record's
 * target or operands (a view sound's cue index and gain), which refuses the frame.
 */
import * as schema from 'valibot';
import { readV2Module } from '@wildshard/format/scriptModuleV2';
import { admitScriptV2 } from '@wildshard/format/scriptAdmissionV2';
import type { Scope } from '../app/scope';
import { FixedMemory } from './fixedMemory';
import { scriptEnter, scriptLeave } from './scriptClock';
import { noteScriptModule } from './scriptCensus';
import { prepareScriptMemory, consumeScriptStorage } from './moduleV2';

/** A native reservation kept opaque until its original view slot binds. */
export interface PreparedViewMemory { readonly pages: number }
/** Admit the exact view pages before reserving its isolated memory. */
export function prepareViewMemory(bytes: Uint8Array, pages: number, scope: Scope): PreparedViewMemory {
  const admitted = admitScriptV2(bytes, { lane: 'view' });
  if (admitted.initialPages !== pages || admitted.maximumPages !== pages) throw new Error('View memory preparation pages differ');
  return prepareScriptMemory(bytes, scope);
}

/** Region kinds and strides (SCRIPT-ABI v2 "Header and region directory"); every kind is present, unused ones empty. */
const STRIDES = [64, 8, 8, 8, 96, 16, 80, 32, 56, 64, 80, 64, 8, 1, 32, 8, 80, 8, 48, 16, 64, 64, 4, 4] as const;
const BINDINGS = 1, COMMANDS = 10, SAMPLE_DIRECTORY = 15, SAMPLE_COLUMNS = 16, TRANSFORMS = 17, CHANNELS = 18, ARRAYS = 23, BATCHES = 24;
/** one batch record's header words (total, first changed, changed, pad) before its matrices and attribute values */
const BATCH_HEADER = 4;
/** The most values one batch copy carries: two attributes of up to four components (HOST-AUDIT HA16). */
const MAX_ITEM = 8;
/** The most view command records one frame may propose. */
const MAX_COMMANDS = 256;
const MAGIC = 0x32565357, HEADER = 128, ENTRY = 24, LANE_VIEW = 3;
const align16 = (n: number): number => Math.ceil(n / 16) * 16;
/** one batch record's 32-bit words: its header, `capacity` matrices and `capacity` attribute items */
const batchWords = (row: { readonly capacity: number; readonly itemSize: number }): number => BATCH_HEADER + row.capacity * (16 + row.itemSize);

/** One view binding: its stable handle and the public sim columns it samples (previous and current, stamped). */
export interface ViewBindingRow { readonly handle: number; readonly columns: number }
/** One candidate transform position: the binding that may write it and the target output / element it lands on. */
export interface ViewTransformRow { readonly binding: number; readonly output: number; readonly element: number }
export interface ViewLaneRows {
  readonly bindings: readonly ViewBindingRow[];
  readonly transforms: readonly ViewTransformRow[];
  readonly channels: number;
  /** view arrays (kind 23): each lent array's length, in order; the host writes their current values as f32 */
  readonly arrays?: readonly number[];
  /** view batches (kind 24): per lent instanced draw, its instance count, the copies one frame may write (capacity) and
   *  its per-instance values per copy (0: none; up to 8, the components of up to two attributes in order, HOST-AUDIT HA16) */
  readonly batches?: readonly ViewBatchRow[];
  /** HOST-AUDIT HA7: view commands (kind 10): the records one frame may propose and the command ids (100 up) the module's
   *  rows declare; a record naming any other id, a binding the lane lacks or a non-finite operand refuses the frame */
  readonly commands?: { readonly capacity: number; readonly ops: readonly number[] };
  /** a changed matrix's translation magnitude, column scale range and normalized column cross-dot must stay inside */
  readonly bounds: { readonly translation: number; readonly scale: readonly [number, number]; readonly shear: number };
  /** total view cost per scheduled call (marshalling, guest, validation, targets) the rate policy holds to, ms */
  readonly targetMs: number;
  /** fuel per call */
  readonly fuel: number;
}
/** One batch: a lent instanced draw of `instances` copies; one frame writes at most `capacity` of them, each a matrix and
 *  `itemSize` values (0-8: one attribute's components, or two attributes' one after the other). */
export interface ViewBatchRow { readonly instances: number; readonly capacity: number; readonly itemSize: number }
/** Where a validated frame lands: the renderer adapter the owner supplies (an InstancedMesh, bones, look channels). */
export interface ViewTargets {
  /** one validated changed matrix (column-major) for its transform position */
  write: (position: number, matrix: Float32Array) => void;
  /** the complete validated channel bank */
  channels: (values: Float64Array) => void;
  /** one validated batch: its drawn count, then `changed` copies from `first` (matrices 16 f32 each, attribute values
   *  `itemSize` each) */
  batch?: (index: number, total: number, first: number, changed: number, matrices: Float32Array, attributes: Float32Array) => void;
  /** HA7: one validated view command record (kind 10): its binding, command id, target and six operands */
  command?: (binding: number, op: number, target: number, operands: Float64Array) => void;
  /** HA16: whether a declared command's target and operands are inside its owner's rules (absent: any finite record);
   *  false refuses the whole frame, as an undeclared id does */
  admits?: (op: number, target: number, operands: Float64Array) => boolean;
  /** the whole frame validated: mark what changed for upload */
  upload: () => void;
}
/** A binding's stamped samples for this frame: its previous / current sim ticks and 2 × columns values. */
export interface ViewSample { readonly previousTick: number; readonly currentTick: number; readonly values: ArrayLike<number> }

const natural = schema.pipe(schema.number(), schema.safeInteger(), schema.minValue(0));
/** Host state paired with a native owner's exact guest memory. */
export interface ViewLaneState {
  readonly sequence: number; readonly frames: number; readonly pendingDt: number; readonly level: number;
  readonly overruns: number; readonly healthy: number; readonly disabled: boolean;
  readonly frozen: number[]; readonly totals: number[]; readonly globals: string[];
}
export const ViewLaneStateSchema: schema.GenericSchema<ViewLaneState> = schema.strictObject({
  sequence: natural, frames: natural, pendingDt: schema.pipe(schema.number(), schema.finite(), schema.minValue(0)),
  level: schema.pipe(natural, schema.maxValue(30)), overruns: natural, healthy: natural,
  disabled: schema.boolean(), frozen: schema.array(natural), totals: schema.array(natural), globals: schema.array(schema.string()),
});

interface GlobalBits { readonly read: () => number | bigint; readonly write: (value: number | bigint) => void }
interface StateGlobal { readonly global: WebAssembly.Global; readonly type: number; bits?: GlobalBits }
const globalBridges = new Map<number, WebAssembly.Module>();
/** JS canonicalizes NaNs at a float global boundary. Reinterpret inside Wasm so even a refused guest's payload survives. */
function globalBits(entry: StateGlobal): GlobalBits {
  if (entry.bits !== undefined) return entry.bits;
  const type = entry.type, wide = type === 0x7c || type === 0x7e, integer = wide ? 0x7e : 0x7f;
  let module = globalBridges.get(type);
  if (module === undefined) {
    const section = (id: number, bytes: readonly number[]): number[] => [id, bytes.length, ...bytes];
    const get = [0, 0x23, 0, ...(type === 0x7c ? [0xbd] : type === 0x7d ? [0xbc] : []), 0x0b];
    const set = [0, 0x20, 0, ...(type === 0x7c ? [0xbf] : type === 0x7d ? [0xbe] : []), 0x24, 0, 0x0b];
    module = new WebAssembly.Module(Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0,
      ...section(1, [2, 0x60, 0, 1, integer, 0x60, 1, integer, 0]),
      ...section(2, [1, 3, 101, 110, 118, 5, 115, 116, 97, 116, 101, 3, type, 1]),
      ...section(3, [2, 0, 1]), ...section(7, [2, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1]),
      ...section(10, [2, get.length, ...get, set.length, ...set])]));
    globalBridges.set(type, module);
  }
  const instance = new WebAssembly.Instance(module, { env: { state: entry.global } });
  const read = instance.exports['get'], write = instance.exports['set'];
  if (typeof read !== 'function' || typeof write !== 'function') throw new Error('Missing native global bridge');
  const bits: GlobalBits = { read: read as () => number | bigint, write: write as (value: number | bigint) => void };
  entry.bits = bits; return bits;
}
function globalWord(entry: StateGlobal): string {
  const width = entry.type === 0x7c || entry.type === 0x7e ? 64 : 32;
  return BigInt.asUintN(width, BigInt(globalBits(entry).read())).toString(16).padStart(width / 4, '0');
}
function globalValue(word: string, type: number): number | bigint {
  const wide = type === 0x7c || type === 0x7e;
  if (!(wide ? /^[0-9a-f]{16}$/u : /^[0-9a-f]{8}$/u).test(word)) throw new Error('Invalid view global bits');
  const value = BigInt.asIntN(wide ? 64 : 32, BigInt(`0x${word}`));
  return wide ? value : Number(value);
}

export class ViewLane {
  private readonly storage: FixedMemory;
  get memory(): WebAssembly.Memory { if (this.closed) throw new Error('View memory owner has ended'); return this.storage.expose(); }
  private instance: WebAssembly.Instance | undefined;
  private busy = 0;
  private ended = false;
  private get closed(): boolean {
    const owner = this.retirement?.deref(); return this.ended || owner?.disposed === true || owner?.disposing === true;
  }
  private readonly retirement: WeakRef<Scope> | undefined;
  private retire(): void {
    this.ended = true;
    if (this.busy !== 0) return;
    this.instance = undefined; this.globals = [];
    const empty = new ArrayBuffer(0);
    this.view = new DataView(empty); this.columns = new Float64Array(empty); this.channels = new Float64Array(empty);
    this.storage.retire(this.retirement);
  }
  private view: DataView;
  private columns: Float64Array;
  private channels: Float64Array;
  private readonly io: number;
  private readonly offsets = new Map<number, number>();
  private readonly frozen = new Set<number>();
  private readonly matrix = new Float32Array(16);
  private readonly operands = new Float64Array(6);
  /** each batch's last landed total (a frame starts from it) */
  private readonly totals: number[] = [];
  private globals: StateGlobal[] = [];
  private sequence = 0;
  private frames = 0;
  private pendingDt = 0;
  private level = 0;
  private overruns = 0;
  private healthy = 0;
  private disabled = false;
  private readonly rows: ViewLaneRows;
  private readonly targets: ViewTargets;

  constructor(bytes: Uint8Array, pages: number, rows: ViewLaneRows, targets: ViewTargets, seed: readonly [number, number] = [0, 0],
    prepared?: { readonly memory: PreparedViewMemory; readonly scope: Scope },
    /** Only native adapters whose target callbacks copy ALL borrowed views. */
    owner?: Scope) {
    this.rows = rows; this.targets = targets; this.totals.push(...(rows.batches ?? []).map(() => 0));
    this.retirement = owner === undefined ? undefined : new WeakRef(owner);
    if (owner?.disposed === true || owner?.disposing === true || (owner !== undefined && prepared !== undefined && owner !== prepared.scope)) throw new Error('View memory owner has ended or differs');
    // the v2 structural reader (memory the only import, fixed pages, no start / table / SIMD); H2's fuel and entry
    // admission joins it before any shipped module runs here
    const read = readV2Module(bytes);
    for (const name of ['ws_abi', 'ws_io', 'ws_init', 'ws_view']) if (read.exports.get(name)?.kind !== 0) throw new Error(`View module lacks ${name}`);
    if (read.pages !== pages || pages < 1 || pages > 4) throw new Error('View memory is its declared 1-4 fixed pages');
    const owned = Uint8Array.from(bytes); noteScriptModule(owned, 'view');
    const module = new WebAssembly.Module(owned);
    this.storage = prepared === undefined ? new FixedMemory(pages, owner !== undefined)
      : consumeScriptStorage(prepared.memory, bytes, pages, prepared.scope);
    if (owner === undefined) this.storage.expose();
    try {
      this.instance = new WebAssembly.Instance(module, { env: { memory: this.storage.value } });
      if (this.call('ws_abi') !== 2) throw new Error('View module ABI major mismatch');
      this.io = this.call('ws_io');
      this.view = new DataView(this.storage.value.buffer);
      this.columns = new Float64Array(this.view.buffer);
      const capacity = new Map([[BINDINGS, rows.bindings.length], [SAMPLE_DIRECTORY, rows.bindings.length],
        [SAMPLE_COLUMNS, rows.bindings.reduce((n, row) => n + 2 * row.columns, 0)], [TRANSFORMS, rows.transforms.length], [CHANNELS, rows.channels],
        [COMMANDS, rows.commands?.capacity ?? 0], [ARRAYS, (rows.arrays ?? []).reduce((n, length) => n + length, 0)], [BATCHES, (rows.batches ?? []).reduce((n, row) => n + batchWords(row), 0)]]);
      // a batch's capacity may exceed its draw's instances (one row, several tiers' draws): its total never may
      for (const row of rows.batches ?? []) if (![row.instances, row.capacity, row.itemSize].every(Number.isInteger) || row.instances < 0 || row.capacity < 1 || row.itemSize < 0 || row.itemSize > MAX_ITEM) throw new Error('Invalid view batch');
      if (rows.commands !== undefined && (!Number.isInteger(rows.commands.capacity) || rows.commands.capacity < 0 || rows.commands.capacity > MAX_COMMANDS
        || rows.commands.ops.some(op => !Number.isInteger(op) || op < 100))) throw new Error('Invalid view commands');
      let end = align16(HEADER + STRIDES.length * ENTRY);
      if (!Number.isInteger(this.io) || this.io < 0 || this.io % 16 !== 0) throw new Error('View IO base is not aligned');
      const directory = this.io + HEADER;
      for (const [index, stride] of STRIDES.entries()) {
        const kind = index + 1, count = capacity.get(kind) ?? 0, at = directory + index * ENTRY;
        end = align16(end); this.offsets.set(kind, end);
        this.view.setUint32(at, kind, true); this.view.setUint32(at + 4, end, true); this.view.setUint32(at + 8, stride, true);
        this.view.setUint32(at + 12, count, true); this.view.setUint32(at + 16, 0, true); this.view.setUint32(at + 20, 0, true);
        end += stride * count;
      }
      if (this.io + end > this.storage.value.buffer.byteLength) throw new Error('View layout does not fit its fixed memory');
      this.channels = new Float64Array(this.view.buffer, this.region(CHANNELS), rows.channels);
      // minor 1: the view lane's kinds 23 (arrays) and 24 (batches)
      this.view.setUint32(this.io, MAGIC, true); this.view.setUint16(this.io + 4, 2, true); this.view.setUint16(this.io + 6, 1, true);
      this.view.setUint32(this.io + 8, HEADER, true); this.view.setUint32(this.io + 12, end, true); this.view.setUint32(this.io + 20, LANE_VIEW, true);
      this.view.setUint32(this.io + 96, STRIDES.length, true); this.view.setUint32(this.io + 100, HEADER, true);
      for (const [i, row] of rows.bindings.entries()) {
        const at = this.region(BINDINGS) + i * 64;
        this.view.setUint32(at, row.handle, true); this.view.setUint32(at + 12, 3, true); this.view.setUint32(at + 44, 1, true); // enabled | due, divisor 1
      }
      this.globals = [...read.exports].flatMap(([name, entry]) => {
        if (entry.kind !== 3 || name !== `__state_${String(entry.index)}`) return [];
        const row = read.globals[entry.index], global = this.instance?.exports[name];
        if (row?.mutable !== true || !(global instanceof WebAssembly.Global)) throw new Error('View state global differs');
        return [{ global, type: row.type }];
      });
      const left = this.call('ws_init', seed[0], seed[1], rows.fuel);
      if (!Number.isInteger(left) || left < 0 || left > rows.fuel) throw new Error('View init fuel refused');
    } catch (error) { this.retire(); throw error; }
    owner?.onDispose(() => { this.retire(); });
  }

  /** frames between scheduled calls at the current level */
  get interval(): number { return 2 ** this.level; }
  get isFrozen(): boolean { return this.disabled || this.closed; }
  frozenBindings(): ReadonlySet<number> { return this.frozen; }

  /** Capture between calls; memory remains the native owner's responsibility. */
  snapshotState(): ViewLaneState {
    if (this.closed || this.busy !== 0) throw new Error('View continuation requires an idle live owner');
    return { sequence: this.sequence, frames: this.frames, pendingDt: this.pendingDt, level: this.level,
      overruns: this.overruns, healthy: this.healthy, disabled: this.disabled, frozen: [...this.frozen], totals: [...this.totals], globals: this.globals.map(globalWord) };
  }
  /** Validate fully before replacing clocks, rate policy and landed batch counts. */
  restoreState(input: unknown): void {
    if (this.closed || this.busy !== 0) throw new Error('View continuation requires an idle live owner');
    const saved = schema.parse(ViewLaneStateSchema, input);
    if (new Set(saved.frozen).size !== saved.frozen.length || saved.frozen.some(index => index >= this.rows.bindings.length)
      || saved.totals.length !== (this.rows.batches?.length ?? 0)
      || saved.totals.some((total, index) => total > (this.rows.batches?.[index]?.instances ?? 0))) throw new Error('View continuation differs from its bindings');
    if (saved.globals.length !== this.globals.length) throw new Error('View continuation lost a state global');
    const globals = saved.globals.map((word, index) => {
      const entry = this.globals[index]; if (entry === undefined) throw new Error('Missing view global');
      return globalValue(word, entry.type);
    });
    globals.forEach((value, index) => { const entry = this.globals[index]; if (entry !== undefined) globalBits(entry).write(value); });
    this.sequence = saved.sequence; this.frames = saved.frames; this.pendingDt = saved.pendingDt; this.level = saved.level;
    this.overruns = saved.overruns; this.healthy = saved.healthy; this.disabled = saved.disabled;
    this.frozen.clear(); for (const index of saved.frozen) this.frozen.add(index);
    this.totals.splice(0, this.totals.length, ...saved.totals);
  }

  /**
   * One displayed frame: accumulate `dt` (the paused / clamped presentation delta), and on a scheduled frame write the
   * header and samples, call the guest, validate and land its frame. `displayHz` bounds the halving at 15 Hz; `now`
   * reads the clock for the rate policy (the caller's `performance.now`). Returns whether the guest ran.
   */
  frame(dt: number, alpha: number, tick: number, samples: readonly ViewSample[], displayHz: number, now: () => number, arrays: readonly ArrayLike<number>[] = []): boolean {
    if (this.disabled || this.closed) return false;
    this.busy++;
    try {
      this.pendingDt += dt;
      if (++this.frames % this.interval !== 0) return false;
      const start = now(), ok = this.run(this.pendingDt, alpha, tick, samples, arrays);
      this.pendingDt = 0;
      this.rate(now() - start, ok, displayHz);
      return true;
    } finally { this.busy--; if (this.ended) this.retire(); }
  }

  private run(dt: number, alpha: number, tick: number, samples: readonly ViewSample[], arrays: readonly ArrayLike<number>[]): boolean {
    // Guest growth is forbidden; an explicit host grow(0) can still replace
    // the buffer. Keep borrowed views per instance until that identity changes.
    const buffer = this.storage.value.buffer;
    if (this.view.buffer !== buffer) {
      this.view = new DataView(buffer); this.columns = new Float64Array(buffer);
      this.channels = new Float64Array(buffer, this.region(CHANNELS), this.rows.channels);
    }
    const v = this.view, io = this.io, origin = Math.floor(tick / 2 ** 30) * 2 ** 30;
    v.setUint32(io + 24, ++this.sequence, true); v.setInt32(io + 28, tick - origin, true); v.setFloat64(io + 104, origin, true);
    v.setUint32(io + 32, this.rows.bindings.length - this.frozen.size, true); v.setUint32(io + 64, 0, true);
    v.setUint32(io + 72, 0, true); v.setUint32(io + 76, 0, true); v.setFloat64(io + 80, dt, true); v.setFloat64(io + 88, alpha, true); v.setUint32(io + 112, this.sequence, true);
    v.setUint32(io + HEADER + (TRANSFORMS - 1) * ENTRY + 16, 0, true);
    v.setUint32(io + HEADER + (CHANNELS - 1) * ENTRY + 16, 0, true);
    v.setUint32(io + HEADER + (COMMANDS - 1) * ENTRY + 16, 0, true); v.setUint32(io + 56, 0, true);
    // arrays: each lent array's current values, f32, in declared order (a short or absent array is zero-filled)
    let word = 0;
    // Region addresses are host-owned and fixed for this lane, including
    // host buffer replacement. Resolve once before each populated loop.
    const lengths = this.rows.arrays, arrayBase = (lengths?.length ?? 0) === 0 ? 0 : this.region(ARRAYS);
    for (let i = 0; i < (lengths?.length ?? 0); i++) {
      const length = lengths?.[i]; if (length === undefined) throw new Error('Missing view array length');
      const values = arrays[i];
      for (let k = 0; k < length; k++) v.setFloat32(arrayBase + (word + k) * 4, values?.[k] ?? 0, true);
      word += length;
    }
    // batches: each record starts as its last landed total and no change (a frame that writes nothing keeps its draw)
    word = 0;
    const batches = this.rows.batches, batchBase = (batches?.length ?? 0) === 0 ? 0 : this.region(BATCHES);
    for (let i = 0; i < (batches?.length ?? 0); i++) {
      const row = batches?.[i]; if (row === undefined) throw new Error('Missing view batch');
      const at = batchBase + word * 4;
      v.setUint32(at, this.totals[i] ?? 0, true); v.setUint32(at + 4, 0, true); v.setUint32(at + 8, 0, true); v.setUint32(at + 12, 0, true);
      word += batchWords(row);
    }
    let column = this.region(SAMPLE_COLUMNS) / 8;
    const columns = this.columns, stamps = this.region(SAMPLE_DIRECTORY);
    const bindings = this.rows.bindings, bindingBase = bindings.length === 0 ? 0 : this.region(BINDINGS);
    for (let i = 0; i < bindings.length; i++) {
      const row = bindings[i]; if (row === undefined) throw new Error('Missing view binding');
      const sample = samples[i], at = stamps + i * 32, n = row.columns;
      const binding = bindingBase + i * 64;
      v.setUint32(binding + 12, this.frozen.has(i) ? 0 : 3, true);
      v.setUint32(at, i, true); v.setUint32(at + 24, n, true);
      if (sample === undefined || sample.values.length !== 2 * n) { v.setUint32(at + 4, 0, true); column += 2 * n; continue; }
      v.setUint32(at + 4, sample.currentTick > sample.previousTick ? 3 : 1, true);
      v.setInt32(at + 8, sample.previousTick - origin, true); v.setInt32(at + 12, sample.currentTick - origin, true);
      v.setUint32(at + 16, (column - io / 8) * 8, true); v.setUint32(at + 20, (column + n - io / 8) * 8, true);
      for (let k = 0; k < 2 * n; k++) columns[column + k] = sample.values[k] ?? 0;
      v.setInt32(binding + 48, sample.previousTick - origin, true); v.setInt32(binding + 52, sample.currentTick - origin, true);
      column += 2 * n;
    }
    let left: number;
    try { left = this.call('ws_view', dt, alpha, this.rows.fuel); } catch { this.freeze(); return false; }
    if (!Number.isInteger(left) || left < 0 || left > this.rows.fuel || !this.validate()) { this.freeze(); return false; }
    this.land(); return true;
  }

  /** The whole candidate frame against the host-owned table: counts, identities, finite bounded matrices, finite channels. */
  private validate(): boolean {
    const v = this.view, io = this.io, transforms = this.rows.transforms, base = this.region(TRANSFORMS);
    const count = v.getUint32(io + HEADER + (TRANSFORMS - 1) * ENTRY + 16, true), changed = v.getUint32(io + 72, true);
    if (count !== 0 && count !== transforms.length) return false;
    let seen = 0;
    for (let i = 0; i < count; i++) {
      const at = base + i * 80, row = transforms[i], flag = v.getUint32(at + 12, true);
      if (row === undefined || v.getUint32(at, true) !== row.binding || v.getUint32(at + 4, true) !== row.output || v.getUint32(at + 8, true) !== row.element || flag > 1) return false;
      if (flag === 1 && !this.frozen.has(row.binding)) { if (!this.bounded(at + 16)) return false; seen++; }
      else if (flag === 1) seen++;
    }
    if (seen !== changed) return false;
    const channels = v.getUint32(io + HEADER + (CHANNELS - 1) * ENTRY + 16, true), dirty = v.getUint32(io + 76, true);
    if (channels !== dirty || (channels !== 0 && channels !== this.rows.channels)) return false;
    const channelBase = channels === 0 ? 0 : this.region(CHANNELS);
    for (let i = 0; i < channels; i++) if (!Number.isFinite(v.getFloat64(channelBase + i * 8, true))) return false;
    // each batch: a total inside its instances, a changed range inside the total and the capacity, every written matrix
    // bounded and every written attribute value finite
    let word = 0;
    for (const row of this.rows.batches ?? []) {
      const at = this.region(BATCHES) + word * 4, total = v.getUint32(at, true), first = v.getUint32(at + 4, true), n = v.getUint32(at + 8, true);
      if (total > row.instances || n > row.capacity || first + n > total || v.getUint32(at + 12, true) !== 0) return false;
      const matrices = at + BATCH_HEADER * 4, attributes = matrices + row.capacity * 64;
      for (let k = 0; k < n; k++) if (!this.bounded(matrices + k * 64)) return false;
      for (let k = 0; k < n * row.itemSize; k++) if (!Number.isFinite(v.getFloat32(attributes + k * 4, true))) return false;
      word += batchWords(row);
    }
    // HA7: the command records: as many as the header says, inside the capacity, each a declared id from a binding the lane
    // holds, its request word zero and its operands finite
    const commands = v.getUint32(io + HEADER + (COMMANDS - 1) * ENTRY + 16, true), ops = this.rows.commands?.ops ?? [];
    if (commands !== v.getUint32(io + 56, true) || commands > (this.rows.commands?.capacity ?? 0)) return false;
    const admits = this.targets.admits;
    for (let i = 0; i < commands; i++) {
      const at = this.region(COMMANDS) + i * 64, op = v.getUint32(at + 4, true);
      if (v.getUint32(at, true) >= this.rows.bindings.length || !ops.includes(op) || v.getUint32(at + 12, true) !== 0) return false;
      for (let k = 0; k < 6; k++) { const value = v.getFloat64(at + 16 + k * 8, true); if (!Number.isFinite(value)) return false; this.operands[k] = value; }
      if (admits !== undefined && !admits(op, v.getUint32(at + 8, true), this.operands)) return false;
    }
    return true;
  }

  /** A column-major affine matrix inside the declared translation, scale and shear bounds. */
  private bounded(at: number): boolean {
    const m = this.matrix, { translation, scale, shear } = this.rows.bounds;
    for (let k = 0; k < 16; k++) { const value = this.view.getFloat32(at + k * 4, true); if (!Number.isFinite(value)) return false; m[k] = value; }
    if (m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) return false;
    if (Math.hypot(m[12] ?? 0, m[13] ?? 0, m[14] ?? 0) > translation) return false;
    const len = [0, 4, 8].map(c => Math.hypot(m[c] ?? 0, m[c + 1] ?? 0, m[c + 2] ?? 0));
    if (len.some(l => l < scale[0] || l > scale[1])) return false;
    const dot = (a: number, b: number): number => ((m[a] ?? 0) * (m[b] ?? 0) + (m[a + 1] ?? 0) * (m[b + 1] ?? 0) + (m[a + 2] ?? 0) * (m[b + 2] ?? 0)) / ((len[a / 4] ?? 1) * (len[b / 4] ?? 1));
    return Math.abs(dot(0, 4)) <= shear && Math.abs(dot(0, 8)) <= shear && Math.abs(dot(4, 8)) <= shear;
  }

  private land(): void {
    const v = this.view, base = this.region(TRANSFORMS), count = v.getUint32(this.io + HEADER + (TRANSFORMS - 1) * ENTRY + 16, true);
    for (let i = 0; i < count; i++) {
      const at = base + i * 80, row = this.rows.transforms[i];
      if (row === undefined || v.getUint32(at + 12, true) !== 1 || this.frozen.has(row.binding)) continue;
      for (let k = 0; k < 16; k++) this.matrix[k] = v.getFloat32(at + 16 + k * 4, true);
      this.targets.write(i, this.matrix);
    }
    if (v.getUint32(this.io + HEADER + (CHANNELS - 1) * ENTRY + 16, true) !== 0) this.targets.channels(this.channels);
    let word = 0;
    for (const [i, row] of (this.rows.batches ?? []).entries()) {
      const at = this.region(BATCHES) + word * 4, total = v.getUint32(at, true), first = v.getUint32(at + 4, true), n = v.getUint32(at + 8, true);
      const matrices = at + BATCH_HEADER * 4;
      this.totals[i] = total;
      this.targets.batch?.(i, total, first, n, new Float32Array(this.storage.value.buffer, matrices, n * 16), new Float32Array(this.storage.value.buffer, matrices + row.capacity * 64, n * row.itemSize));
      word += batchWords(row);
    }
    const commands = v.getUint32(this.io + HEADER + (COMMANDS - 1) * ENTRY + 16, true);
    for (let i = 0; i < commands; i++) {
      const at = this.region(COMMANDS) + i * 64, binding = v.getUint32(at, true);
      if (this.frozen.has(binding)) continue;
      for (let k = 0; k < 6; k++) this.operands[k] = v.getFloat64(at + 16 + k * 8, true);
      this.targets.command?.(binding, v.getUint32(at + 4, true), v.getUint32(at + 8, true), this.operands);
    }
    this.targets.upload();
  }

  /** Freeze the binding the guest's running hint names, else the whole module. */
  private freeze(): void {
    const hint = this.view.getUint32(this.io + 64, true);
    if (hint >= 1 && hint <= this.rows.bindings.length && !this.frozen.has(hint - 1)) this.frozen.add(hint - 1); else this.disabled = true;
    if (this.frozen.size === this.rows.bindings.length) this.disabled = true;
  }

  private rate(ms: number, ok: boolean, displayHz: number): void {
    const floor = Math.max(0, Math.floor(Math.log2(Math.max(1, displayHz) / 15)));
    if (this.level > floor) { this.level = floor; this.overruns = 0; this.healthy = 0; return; }
    if (!ok || ms > this.rows.targetMs) {
      this.healthy = 0;
      if (ok && ++this.overruns >= 3 && this.level < floor) { this.level++; this.overruns = 0; }
      return;
    }
    this.overruns = 0;
    if (this.level > 0 && ms < this.rows.targetMs / 2) { if (++this.healthy >= 120) { this.level--; this.healthy = 0; } }
    else this.healthy = 0;
  }

  private region(kind: number): number { const at = this.offsets.get(kind); if (at === undefined) throw new Error(`View region ${String(kind)} missing`); return this.io + at; }
  private call(name: string, ...args: number[]): number {
    const value = this.instance?.exports[name]; if (typeof value !== 'function') throw new Error(`View module lacks ${name}`);
    scriptEnter(); let result: unknown;
    try { result = (value as (...a: number[]) => unknown)(...args); } finally { scriptLeave(); }
    if (typeof result !== 'number' || !Number.isFinite(result)) throw new Error(`View ${name} returned no number`);
    return result;
  }
}
