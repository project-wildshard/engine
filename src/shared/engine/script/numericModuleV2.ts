/** WASM-HOST H13: a numeric script (script-lane binding, item hook, chapter director) on ABI v2. ScriptHost keeps the
 * numeric call it always made (inputs, events, effect records, queries, allowances, failures); this runs one call
 * through a v2 sim module over the fixed numeric frame (format numeric-frame-v2.ts): no guest imports, in-Wasm fuel,
 * whole-image rewind before every entry. What a v0 module kept in its memory between calls, a v2 one keeps in 16
 * declared state slots its host owns, saves and restores.
 *
 * A query the frame does not answer is a miss: the guest records it (kind 11) and goes on with zeros. A round with a
 * miss, trapped or not, is answered by the host's own query port (kind 12 replies; kind 13 holds each reply's request,
 * its kind and seven inputs, then the answer) and stepped again from the rewound image. A round with no miss is final. */
import { admitScriptContract } from '@wildshard/format/scriptContract';
import { SCRIPT_PARAMETER_QUERY } from '@wildshard/format/scriptAbi';
import { numericContract, numericLayoutV2 } from '@wildshard/format/numericFrameV2';
import { writeV2Frame, validateV2Frame, relativeTickV2, type V2Layout, type V2FrameAuthority } from '@wildshard/format/scriptWireV2';
import type { ScriptEffect } from './effects';
import { ScriptModuleV2 } from './moduleV2';

/** Declared state slots a numeric module keeps between calls. */
export const NUMERIC_V2_STATE = 16;
/** Rounds a call may take to answer its queries before it fails. */
export const NUMERIC_V2_ROUNDS = 8;
/** A request is its kind and seven inputs; replies carry them ahead of the answer so the guest matches by value. */
const KEY = 8;
/** The parameter query's request: the declared constants of the calling entity, no inputs. */
const PARAMETERS: readonly number[] = Object.freeze([SCRIPT_PARAMETER_QUERY, 0, 0, 0, 0, 0, 0, 0]);

/** One numeric call: the host's input row (at most 32 values), its event rows (six values each) and its state. */
export interface NumericCallV2 {
  readonly tick: number; readonly entity: number; readonly input: readonly number[]; readonly events: readonly number[];
  /** Committed state in, candidate state out (written only when the call returns). */
  readonly state: Float64Array;
  readonly query: (kind: number, input: readonly number[]) => readonly number[];
  readonly fuel: number;
}
interface Answer { readonly key: readonly number[]; readonly ok: boolean; readonly values: readonly number[] }
interface Outcome { readonly misses: readonly (readonly number[])[]; readonly effects: readonly ScriptEffect[]; readonly state: readonly number[] }

/** Is `bytes` an ABI v2 module (ws_step) rather than an ABI v0 one (on_tick)? Admission still decides what it may do. */
export function numericModuleIsV2(bytes: Uint8Array): boolean {
  try { return WebAssembly.Module.exports(new WebAssembly.Module(Uint8Array.from(bytes))).some(row => row.name === 'ws_step'); } catch { return false; }
}

export class NumericModuleV2 {
  readonly pages: number;
  private readonly module: ScriptModuleV2;
  private readonly layout: V2Layout;
  private authority: V2FrameAuthority | null = null;
  /** Entities whose calls have asked their declared parameters: each later call is answered them up front, from the
   *  host's query port as any reply, so it takes one round, not a miss and a second step. */
  private readonly asksParameters = new Set<number>();
  constructor(bytes: Uint8Array, pages: number) {
    const admitted = admitScriptContract(bytes, numericContract(pages));
    if (admitted.io !== 0) throw new Error('Numeric v2 I/O is not at 0');
    this.pages = pages; this.layout = numericLayoutV2(pages);
    this.module = new ScriptModuleV2(bytes, { seed: [0, 0], initFuel: 1_000_000, ioBytes: this.layout.bytes, output: [] });
  }
  /** Run one call; return its effect records and the fuel the final round spent. Throws as the v0 call trapped. */
  call(call: NumericCallV2): { effects: readonly ScriptEffect[]; fuel: number } {
    if (call.input.length > 32 || call.events.length % 6 !== 0 || call.events.length / 6 > 32 || call.state.length !== NUMERIC_V2_STATE) throw new Error('Numeric v2 call shape');
    const answers: Answer[] = this.asksParameters.has(call.entity) ? [answer(call, PARAMETERS)] : [];
    for (let round = 1; round <= NUMERIC_V2_ROUNDS; round++) {
      let result: Outcome | undefined, trapped: unknown, fuel = 0;
      this.authority = null;
      try {
        const step = this.module.step(relativeTickV2(call.tick, origin(call.tick)), call.fuel, view => { this.write(view, call, answers); }, view => this.read(view));
        result = step.value; fuel = call.fuel - step.remaining;
      } catch (error) { trapped = error; }
      const misses = result?.misses ?? this.trappedMisses();
      if (misses.length === 0) {
        if (result === undefined) throw trapped instanceof Error ? trapped : new Error('Numeric v2 trap');
        for (let i = 0; i < NUMERIC_V2_STATE; i++) call.state[i] = result.state[i] ?? Number.NaN;
        return { effects: result.effects, fuel };
      }
      for (const key of misses) {
        if (key.every((value, i) => value === PARAMETERS[i])) this.asksParameters.add(call.entity);
        if (answers.some(row => row.key.every((value, i) => value === key[i]))) continue;
        answers.push(answer(call, key));
      }
    }
    throw new Error('Numeric v2 query rounds');
  }
  private at(kind: number): number { return this.layout.io + (this.layout.regions[kind - 1]?.offset ?? Number.NaN); }
  private write(view: DataView, call: NumericCallV2, answers: readonly Answer[]): void {
    const data = answers.reduce((sum, row) => sum + KEY + row.values.length, 0), events = call.events.length / 6;
    if (answers.length > (this.layout.regions[11]?.capacity ?? 0) || data > (this.layout.regions[12]?.capacity ?? 0)) throw new Error('Numeric v2 answers exceed the frame');
    const tick = relativeTickV2(call.tick, origin(call.tick));
    this.authority = writeV2Frame(view, this.layout, { lane: 1, module: 1, sequence: 1, tick: call.tick, due: 1 },
      new Map([[1, 1], [2, NUMERIC_V2_STATE], [6, call.input.length], [9, events], [12, answers.length], [13, data]]));
    const binding = this.at(1), self = call.entity >>> 0;
    [1, self, 0, 3, 0, NUMERIC_V2_STATE, 0, 0, 0, 0, call.input.length, 1].forEach((value, i) => { view.setUint32(binding + i * 4, value, true); });
    view.setInt32(binding + 48, tick, true); view.setInt32(binding + 52, tick, true); view.setUint32(binding + 56, call.fuel, true);
    for (let i = 0; i < NUMERIC_V2_STATE; i++) view.setFloat64(this.at(2) + i * 8, call.state[i] ?? Number.NaN, true);
    for (const [i, value] of call.input.entries()) {
      const row = this.at(6) + i * 16; view.setUint32(row, i, true); view.setUint32(row + 4, 1, true); view.setFloat64(row + 8, value, true);
    }
    for (let i = 0; i < events; i++) {
      const row = this.at(9) + i * 56, type = call.events[i * 6] ?? Number.NaN, target = call.events[i * 6 + 1] ?? Number.NaN;
      if (!Number.isInteger(type) || type < 0 || type > 0xffffffff || !Number.isInteger(target) || target < 0 || target > 0xffffffff) throw new Error('Numeric v2 event');
      view.setUint32(row, type, true); view.setUint32(row + 4, 1, true); view.setUint32(row + 8, target, true); view.setUint32(row + 12, 0, true);
      view.setInt32(row + 16, tick, true); view.setUint32(row + 20, i, true);
      for (let j = 0; j < 4; j++) view.setFloat64(row + 24 + j * 8, call.events[i * 6 + 2 + j] ?? Number.NaN, true);
    }
    let base = 0;
    for (const [i, row] of answers.entries()) {
      const reply = this.at(12) + i * 64;
      view.setUint32(reply, 1, true); view.setUint32(reply + 4, i + 1, true); view.setUint32(reply + 8, row.ok ? 1 : 2, true);
      view.setUint32(reply + 12, KEY + row.values.length, true); view.setInt32(reply + 16, tick, true); view.setUint32(reply + 20, base, true);
      for (let j = 0; j < 5; j++) view.setFloat64(reply + 24 + j * 8, 0, true);
      for (const value of [...row.key, ...row.values]) { view.setFloat64(this.at(13) + base * 8, value, true); base++; }
    }
  }
  private misses(view: DataView, count: number): number[][] {
    const out: number[][] = [], region = this.layout.regions[10];
    if (region === undefined || count > region.capacity) throw new Error('Numeric v2 misses');
    for (let i = 0; i < count; i++) {
      const at = this.layout.io + region.offset + i * 80, key = [view.getUint32(at + 8, true)];
      for (let j = 0; j < KEY - 1; j++) key.push(view.getFloat64(at + 24 + j * 8, true));
      if (view.getUint32(at, true) !== 1 || !key.every(Number.isFinite)) throw new Error('Numeric v2 miss record');
      out.push(key);
    }
    return out;
  }
  /** After a trap the frame is the guest's last word: trust only its validated directory. */
  private trappedMisses(): number[][] {
    try {
      const authority = this.authority; if (authority === null) return [];
      const view = new DataView(this.module.memory.buffer);
      return this.misses(view, validateV2Frame(view, this.layout, authority)[10] ?? 0);
    } catch { return []; }
  }
  private read(view: DataView): Outcome {
    if (this.authority === null) throw new Error('Numeric v2 frame authority');
    const counts = validateV2Frame(view, this.layout, this.authority), misses = this.misses(view, counts[10] ?? 0);
    if (counts[2] !== NUMERIC_V2_STATE) throw new Error('Numeric v2 candidate state');
    const effects: ScriptEffect[] = [];
    for (let i = 0; i < (counts[9] ?? 0); i++) {
      const row = this.at(10) + i * 64;
      if (view.getUint32(row, true) !== 1 || view.getUint32(row + 8, true) !== 0 || view.getUint32(row + 12, true) !== 0) throw new Error('Numeric v2 effect owner');
      effects.push({ op: view.getUint32(row + 4, true), a: view.getFloat64(row + 16, true), b: view.getFloat64(row + 24, true), c: view.getFloat64(row + 32, true), d: view.getFloat64(row + 40, true) });
    }
    const state = Array.from({ length: NUMERIC_V2_STATE }, (_, i) => view.getFloat64(this.at(3) + i * 8, true));
    return { misses, effects, state };
  }
}
function origin(tick: number): number { return Math.floor(tick / 2 ** 30) * 2 ** 30; }
function answer(call: NumericCallV2, key: readonly number[]): Answer {
  try {
    const values = call.query(key[0] ?? 0, [...key.slice(1), 0]);
    if (values.length > 96 || !values.every(Number.isFinite)) return { key, ok: false, values: [] };
    return { key, ok: true, values };
  } catch { return { key, ok: false, values: [] }; }
}
