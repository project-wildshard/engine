/** WASM-HOST H13: an event decision row on ABI v2. The decision owner (DecisionHost) keeps its scheduler,
 * state, timers, RNG counter and command validation; this runs one binding's call through a v2 sim module
 * with a real v2 frame: no guest imports, in-Wasm fuel, whole-image rewind before every entry.
 *
 * Reads keep their v1 meaning exactly. A guest read the frame cannot answer is a miss: the guest records it
 * (bank 11) and goes on with zero. Every round with a miss, trapped or not, is answered by the owner's own
 * validated read and list (bank 12 replies, bank 13 list data) and stepped again from the rewound image.
 * A round with no miss is final: its outputs publish, or its trap is the call's failure. */
import { ownedBuffer } from '../core/ownedBuffer';
import { scriptV1Layout } from '@wildshard/format/scriptAbiV1';
import { admitScriptContract } from '@wildshard/format/scriptContract';
import { decisionContract, decisionLayoutV2, DECISION_V2_CAPACITIES, DECISION_V2_LIST_KEY } from '@wildshard/format/decisionFrameV2';
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2';
import { layoutV2, writeV2Frame, validateV2Frame, relativeTickV2, type V2Layout, type V2FrameAuthority } from '@wildshard/format/scriptWireV2';
import { ScriptModuleV2 } from './moduleV2';

/** Rounds a call may take to answer its reads before it fails. */
export const DECISION_V2_ROUNDS = 16;
/** v1's list buffer: no list answers more values. */
const LIST_CAP = 96;
const v1Max = scriptV1Layout(16, 32);
/** WASM-HOST H8 (W28): a row with `inputs` adds 8 seats (bank 7) and 32 input edges (bank 8) to the decision frame.
 *  shard-format a4479cc's decisionLayoutV2(pages, true); this mirror goes when engine takes that format (W16). */
export const DECISION_V2_INPUT_CAPACITIES: ReadonlyMap<number, number> = new Map([...DECISION_V2_CAPACITIES, [7, 8], [8, 32]]);
function inputsLayoutV2(pages: number): V2Layout { return layoutV2(0, pages, DECISION_V2_INPUT_CAPACITIES); }


interface Answer { readonly op: number; readonly a: number; readonly b: number; readonly ok: boolean; readonly value: number; readonly list: readonly number[] }
type Miss = readonly [number, number, number];
interface Outcome { readonly misses: readonly Miss[]; readonly commands: readonly (readonly number[])[]; readonly state: readonly number[]; readonly draws: number }
/** The call's identity the v1 IO block does not carry. */
export interface DecisionCallV2 {
  readonly binding: number; readonly self: number; readonly instance: number; readonly rng: number; readonly lastCall: number; readonly tick: number; readonly states: number; readonly params: number;
  /** H8 (W9): the row's sim rate as a divisor of 60 Hz, 6 (10 Hz) unless it runs at 30 Hz (2). */
  readonly divisor?: 2 | 6;
  /** H8 (W28): an `inputs` row's seats, its target first, and their input edges since its last call. */
  readonly seats?: readonly DecisionSeatV2[]; readonly edges?: readonly DecisionEdgeV2[];
}
/** One seat a decision row sees: its handle for this binding, where it stands and faces, as the room last stepped it. */
export interface DecisionSeatV2 { readonly handle: number; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly atTick: number }
/** One input edge of a seen seat (scriptSeatsV2's action ids and phases), on the tick the room stepped it. */
export interface DecisionEdgeV2 { readonly player: number; readonly action: number; readonly phase: 1 | 2; readonly x: number; readonly y: number; readonly atTick: number }

export class DecisionModuleV2 {
  /** Host-owned scratch in the v1 IO shape: the owner writes header, state, params and inbox, and reads
   *  state and outbox back, exactly as it does for a v1 module. Lists land after it. */
  readonly memory: { readonly buffer: ArrayBuffer } = { buffer: ownedBuffer(v1Max.bytes + LIST_CAP * 8, { owner: 'decision-module-v2', kind: 'scratch' }) };
  readonly io = 0;
  readonly view: DataView = new DataView(this.memory.buffer);
  /** Fuel the final round spent; RNG draws the call made. */
  fuel = 0;
  draws = 0;
  private limit = 0;
  private call: DecisionCallV2 | null = null;
  private authority: V2FrameAuthority | null = null;
  private readonly module: ScriptModuleV2;
  private readonly layout: V2Layout;
  private readonly seed: readonly [number, number];
  private readonly ports: { read: (op: number, a: number, b: number) => number; list: (op: number, a: number, b: number, out: number, cap: number) => number };
  /** H8: whether the frame carries seats and input edges. */
  readonly inputs: boolean;
  constructor(bytes: Uint8Array, pages: number, seed: readonly [number, number], ports: DecisionModuleV2['ports'], inputs = false) {
    // The fixed decision frame (format decision-frame-v2.ts): I/O at 0, its size from the pages alone (and `inputs`).
    this.inputs = inputs; this.layout = inputs ? inputsLayoutV2(pages) : decisionLayoutV2(pages);
    const contract = inputs
      ? { abi: 2 as const, lane: 'sim' as const, pages, ioBytes: this.layout.bytes, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission }
      : decisionContract({ abi: '2.0', pages });
    const admitted = admitScriptContract(bytes, contract);
    if (!('io' in admitted) || admitted.io !== 0) throw new Error('Decision v2 I/O is not at 0');
    this.seed = [seed[0], seed[1]]; this.ports = ports;
    this.module = new ScriptModuleV2(bytes, { seed: this.seed, initFuel: 1_000_000, ioBytes: this.layout.bytes, output: [] });
  }
  rewind(): void { new Uint8Array(this.memory.buffer, 0).fill(0); }
  begin(limit: number): void { this.limit = limit; this.fuel = 0; this.draws = 0; }
  prepare(call: DecisionCallV2): void { this.call = call; }
  /** `ws_handle` in v1 terms: run the prepared call, write state and commands back, return the command count. */
  invoke(name: string): number {
    const call = this.call; this.call = null;
    if (name !== 'ws_handle' || call === null) throw new Error('Decision v2 call was not prepared');
    const io = new Float64Array(this.memory.buffer, 0, v1Max.bytes / 8), v1 = scriptV1Layout(call.states, call.params);
    const events = Math.trunc(io[4] ?? 0);
    if (!Number.isInteger(events) || events < 0 || events > 16) throw new Error('Decision v2 inbox');
    const answers: Answer[] = [];
    for (let round = 1; round <= DECISION_V2_ROUNDS; round++) {
      let result: Outcome | undefined;
      let trapped: unknown;
      this.authority = null;
      try {
        const step = this.module.step(relativeTickV2(call.tick, Math.floor(call.tick / 2 ** 30) * 2 ** 30), this.limit, view => { this.write(view, call, io, v1, events, answers); },
          view => this.read(view, call));
        result = step.value; this.fuel = this.limit - step.remaining;
      } catch (error) { trapped = error; }
      const misses = result?.misses ?? this.trappedMisses(call);
      if (misses.length === 0) {
        if (result === undefined) throw trapped instanceof Error ? trapped : new Error('Decision v2 trap');
        for (let i = 0; i < call.states; i++) io[v1.state + i] = result.state[i] ?? Number.NaN;
        for (const [i, row] of result.commands.entries()) for (let j = 0; j < 5; j++) io[v1.outbox + i * 5 + j] = row[j] ?? Number.NaN;
        this.draws = result.draws;
        return result.commands.length;
      }
      for (const [op, a, b] of misses) {
        if (answers.some(row => row.op === op && row.a === a && row.b === b)) continue;
        answers.push(this.answer(op, a, b));
      }
    }
    throw new Error('Decision v2 read rounds');
  }
  private answer(op: number, a: number, b: number): Answer {
    try {
      if (op < DECISION_V2_LIST_KEY) return { op, a, b, ok: true, value: this.ports.read(op, a, b), list: [] };
      const out = v1Max.bytes, count = this.ports.list(op - DECISION_V2_LIST_KEY, a, b, out, LIST_CAP);
      return { op, a, b, ok: true, value: count, list: Array.from({ length: count }, (_, i) => this.view.getFloat64(out + i * 8, true)) };
    } catch { return { op, a, b, ok: false, value: 0, list: [] }; }
  }
  private write(view: DataView, call: DecisionCallV2, io: Float64Array, v1: ReturnType<typeof scriptV1Layout>, events: number, answers: readonly Answer[]): void {
    const layout = this.layout, at = (kind: number): number => layout.io + (layout.regions[kind - 1]?.offset ?? Number.NaN);
    const data = answers.reduce((sum, row) => sum + row.list.length, 0);
    if (answers.length > (layout.regions[11]?.capacity ?? 0) || data > (layout.regions[12]?.capacity ?? 0)) throw new Error('Decision v2 answers exceed the frame');
    const origin = Math.floor(call.tick / 2 ** 30) * 2 ** 30;
    const seats = this.inputs ? call.seats ?? [] : [], edges = this.inputs ? call.edges ?? [] : [];
    if (!this.inputs && (call.seats !== undefined || call.edges !== undefined)) throw new Error('Decision v2 inputs undeclared');
    this.authority = writeV2Frame(view, layout, { lane: 1, module: 1, sequence: 1, tick: call.tick, due: 1 },
      new Map([[1, 1], [2, call.states], [4, call.params], ...(this.inputs ? [[7, seats.length], [8, edges.length]] as const : []), [9, events], [12, answers.length], [13, data], [21, 1]]));
    const binding = at(1);
    if (this.inputs) this.writeInputs(view, at, origin, call.tick, seats, edges);
    [call.binding, call.self, seats[0]?.handle ?? 0, 3, 0, call.states, 0, call.params, 0, 0, 0, call.divisor ?? 6].forEach((value, i) => { view.setUint32(binding + i * 4, value, true); });
    view.setInt32(binding + 48, relativeTickV2(call.lastCall, origin), true); view.setInt32(binding + 52, relativeTickV2(call.tick, origin), true); view.setUint32(binding + 56, this.limit, true);
    for (let i = 0; i < call.states; i++) view.setFloat64(at(2) + i * 8, io[v1.state + i] ?? Number.NaN, true);
    for (let i = 0; i < call.params; i++) view.setFloat64(at(4) + i * 8, io[v1.params + i] ?? Number.NaN, true);
    for (let i = 0; i < events; i++) {
      const row = at(9) + i * 56, base = v1.inbox + i * 6, subject = io[base + 1] ?? Number.NaN;
      if (!Number.isInteger(subject) || subject < 0 || subject > 0xffffffff) throw new Error('Decision v2 event subject');
      view.setUint32(row, io[base] ?? 0, true); view.setUint32(row + 4, call.binding, true); view.setUint32(row + 8, subject, true); view.setUint32(row + 12, 0, true);
      view.setInt32(row + 16, relativeTickV2(call.tick, origin), true); view.setUint32(row + 20, i, true);
      for (let j = 0; j < 4; j++) view.setFloat64(row + 24 + j * 8, io[base + 2 + j] ?? Number.NaN, true);
    }
    let base = 0;
    for (const [i, row] of answers.entries()) {
      const reply = at(12) + i * 64;
      view.setUint32(reply, call.binding, true); view.setUint32(reply + 4, i + 1, true); view.setUint32(reply + 8, row.ok ? 1 : 2, true);
      view.setUint32(reply + 12, row.list.length, true); view.setInt32(reply + 16, relativeTickV2(call.tick, origin), true); view.setUint32(reply + 20, base, true);
      [row.op, row.a, row.b, row.value, 0].forEach((value, j) => { view.setFloat64(reply + 24 + j * 8, value, true); });
      for (const value of row.list) { view.setFloat64(at(13) + base * 8, value, true); base++; }
    }
    const rng = at(21);
    view.setUint32(rng, call.binding, true); view.setUint32(rng + 4, 1, true); view.setUint32(rng + 8, 2, true);
    [this.seed[0], this.seed[1], call.rng, call.binding, call.instance, 0].forEach((value, j) => { view.setFloat64(rng + 16 + j * 8, value, true); });
  }
  /** H8 (W28): seat rows (handle, pose bit, stamp, x y z yaw) and edge rows (player, action, stamp, phase, x, y),
   *  edges in stamp order; a seat or edge stamped after the call's tick, or an edge of an unseen seat, is refused. */
  private writeInputs(view: DataView, at: (kind: number) => number, origin: number, tick: number, seats: readonly DecisionSeatV2[], edges: readonly DecisionEdgeV2[]): void {
    const stamp = (value: number): number => { if (!Number.isInteger(value) || value > tick) throw new Error('Decision v2 input stamp'); return relativeTickV2(value, origin); };
    const handles = new Set<number>();
    for (const [i, seat] of seats.entries()) {
      if (!Number.isInteger(seat.handle) || seat.handle < 1 || seat.handle > 0xffffffff || handles.has(seat.handle)) throw new Error('Decision v2 seat handle');
      handles.add(seat.handle);
      const row = at(7) + i * 80;
      view.setUint32(row, seat.handle, true); view.setUint32(row + 4, 1, true); view.setInt32(row + 8, stamp(seat.atTick), true);
      [seat.x, seat.y, seat.z, seat.yaw].forEach((value, j) => { if (!Number.isFinite(value)) throw new Error('Decision v2 seat pose'); view.setFloat64(row + 16 + j * 8, value, true); });
    }
    const ordered = edges.map((edge, sequence) => ({ edge, sequence })).sort((a, b) => a.edge.atTick - b.edge.atTick || a.sequence - b.sequence);
    for (const [i, { edge }] of ordered.entries()) {
      if (!handles.has(edge.player) || !Number.isInteger(edge.action) || edge.action < 1 || ![1, 2].includes(edge.phase) || !Number.isFinite(edge.x) || !Number.isFinite(edge.y)) throw new Error('Decision v2 input edge');
      const row = at(8) + i * 32;
      view.setUint32(row, edge.player, true); view.setUint32(row + 4, edge.action, true); view.setInt32(row + 8, stamp(edge.atTick), true); view.setUint32(row + 12, edge.phase, true);
      view.setFloat64(row + 16, edge.x, true); view.setFloat64(row + 24, edge.y, true);
    }
  }
  private misses(view: DataView, call: DecisionCallV2, count: number): Miss[] {
    const out: Miss[] = [], region = this.layout.regions[10];
    if (region === undefined || count > region.capacity) throw new Error('Decision v2 misses');
    for (let i = 0; i < count; i++) {
      const at = this.layout.io + region.offset + i * 80, op = view.getInt32(at + 8, true), a = view.getFloat64(at + 24, true), b = view.getFloat64(at + 32, true);
      if (view.getUint32(at, true) !== call.binding || op < 1 || op > DECISION_V2_LIST_KEY + 100 || !Number.isFinite(a) || !Number.isFinite(b)) throw new Error('Decision v2 miss record');
      out.push([op, a, b]);
    }
    return out;
  }
  /** After a trap the frame is the guest's last word: trust only its validated directory. */
  private trappedMisses(call: DecisionCallV2): Miss[] {
    try {
      const authority = this.authority; if (authority === null) return [];
      const view = new DataView(this.module.memory.buffer);
      return this.misses(view, call, validateV2Frame(view, this.layout, authority)[10] ?? 0);
    } catch { return []; }
  }
  private read(view: DataView, call: DecisionCallV2): Outcome {
    const layout = this.layout, at = (kind: number): number => layout.io + (layout.regions[kind - 1]?.offset ?? Number.NaN);
    if (this.authority === null) throw new Error('Decision v2 frame authority');
    const counts = validateV2Frame(view, layout, this.authority);
    const misses = this.misses(view, call, counts[10] ?? 0);
    if (counts[2] !== call.states || counts[21] !== 1) throw new Error('Decision v2 candidate banks');
    const commands: number[][] = [];
    for (let i = 0; i < (counts[9] ?? 0); i++) {
      const row = at(10) + i * 64;
      if (view.getUint32(row, true) !== call.binding || view.getUint32(row + 12, true) !== 0) throw new Error('Decision v2 command owner');
      commands.push([view.getInt32(row + 4, true), view.getInt32(row + 8, true), view.getFloat64(row + 16, true), view.getFloat64(row + 24, true), view.getFloat64(row + 32, true)]);
    }
    const state = Array.from({ length: call.states }, (_, i) => view.getFloat64(at(3) + i * 8, true));
    const rng = at(22), draws = view.getUint32(rng + 12, true);
    if (view.getUint32(rng, true) !== call.binding || view.getFloat64(rng + 32, true) !== call.rng + draws) throw new Error('Decision v2 RNG advance');
    return { misses, commands, state, draws };
  }
}
