/** WASM-HOST H2b: a counting build of an admitted ABI v2 module, for measuring over-billing. It keeps every byte of the
 *  admitted module, its fuel charges included, and adds two mutable i32 globals: `__count`, bumped before every other
 *  instruction of every guest body, and `__charges`, bumped before every fuel charge. The entry wrappers (host-only, uncharged) are not counted.
 *  So one call through the counting build returns exactly the fuel the admitted module returns, and `__count` holds the
 *  instructions it executed: the charged/executed ratio on that input. Test-only: admission refuses this build. */
import { readV2Module, type V2Instruction } from '@wildshard/format/scriptModuleV2';
import { inspectV2Fuel } from '@wildshard/format/scriptFuelV2';

const uint = (input: number): number[] => { let value = input; const out: number[] = []; do { const byte = value % 128; value = Math.floor(value / 128); out.push(byte | (value > 0 ? 128 : 0)); } while (value > 0); return out; };
/** Append without spreading: a module's code section is far past the engine's argument limit. */
const append = (out: number[], bytes: ArrayLike<number>): void => { for (let i = 0; i < bytes.length; i++) out.push(bytes[i] ?? 0); };
const vector = (rows: readonly (readonly number[])[]): number[] => { const out = uint(rows.length); for (const row of rows) append(out, row); return out; };
const section = (id: number, bytes: readonly number[]): number[] => { const out = [id, ...uint(bytes.length)]; append(out, bytes); return out; };
const named = (name: string): number[] => { const bytes = new TextEncoder().encode(name); return [...uint(bytes.length), ...bytes]; };

/** The ten-instruction fuel charge `instrumentV2Fuel` writes (shard-format `scriptFuelV2.ts` chargeAt). */
function chargeAt(code: readonly V2Instruction[], at: number, fuel: number): boolean {
  const shape: readonly [number, number | undefined][] = [[0x23, fuel], [0x41, undefined], [0x6b, undefined], [0x24, fuel], [0x23, fuel], [0x41, 0], [0x48, undefined], [0x04, 0x40], [0x00, undefined], [0x0b, undefined]];
  return shape.every(([op, arg], i) => {
    const value = code[at + i]; if (value?.op !== op) return false;
    if (arg === undefined) return true;
    return op === 0x41 ? value.literal === arg : value.args[0] === arg;
  });
}

/** Bytes of a section's vector payload after its leading count. */
function afterCount(bytes: Uint8Array): Uint8Array {
  let at = 0; for (;;) { const byte = bytes[at++]; if (byte === undefined) throw new Error('Missing vector count'); if (byte < 128) break; }
  return bytes.subarray(at);
}

const signed = (input: number): number[] => {
  let value = input; const out: number[] = []; let more = true;
  while (more) { let byte = value & 127; value >>= 7; more = !((value === 0 && (byte & 64) === 0) || (value === -1 && (byte & 64) !== 0)); if (more) byte |= 128; out.push(byte); }
  return out;
};
/** A fuel precharge: per region start index (into a body's code with its charges taken out), the fuel charged there. */
export type V2Costs = (code: readonly V2Instruction[], constantCalls: ReadonlyMap<number, number>) => ReadonlyMap<number, number>;

/** `costs` re-bills the module (its charges taken out and new ones written where `costs` says) to price another split. */
export function countingBuildV2(bytes: Uint8Array, options: { readonly costs?: V2Costs } = {}): Uint8Array<ArrayBuffer> {
  const inspected = inspectV2Fuel(bytes), image = readV2Module(bytes), fuel = inspected.fuel, counter = image.globals.length;
  const wrappers = new Set(inspected.entries.values()), getters = new Map<number, number>();
  for (const name of ['ws_abi', 'ws_io']) { const row = image.exports.get(name); if (row !== undefined) getters.set(row.index, 2); }
  const charge = (cost: number): number[] => [0x23, ...uint(fuel), 0x41, ...signed(cost), 0x6b, 0x24, ...uint(fuel), 0x23, ...uint(fuel), 0x41, 0, 0x48, 0x04, 0x40, 0x00, 0x0b];
  const bump = [0x23, ...uint(counter), 0x41, 1, 0x6a, 0x24, ...uint(counter)], charges = counter + 1;
  const tally = [0x23, ...uint(charges), 0x41, 1, 0x6a, 0x24, ...uint(charges)];
  const bodies = image.bodies.map((body, index) => {
    if (wrappers.has(index)) { const whole = uint(body.bytes.length); append(whole, body.bytes); return whole; }
    const out: number[] = []; append(out, body.bytes.subarray(0, body.prefix));
    if (options.costs !== undefined && !getters.has(index)) {
      const plain: V2Instruction[] = [];
      for (let at = 0; at < body.code.length;) { if (chargeAt(body.code, at, fuel)) { at += 10; continue; } const value = body.code[at++]; if (value !== undefined) plain.push(value); }
      const costs = options.costs(plain, getters);
      plain.forEach((value, at) => {
        const cost = costs.get(at); if (cost !== undefined && cost > 0) { append(out, tally); append(out, charge(cost)); }
        append(out, bump); append(out, body.bytes.subarray(value.at, value.end));
      });
      const whole = uint(out.length); append(whole, out); return whole;
    }
    for (let at = 0; at < body.code.length;) {
      if (chargeAt(body.code, at, fuel)) {
        const first = body.code[at], last = body.code[at + 9]; if (first === undefined || last === undefined) throw new Error('Missing charge');
        append(out, tally); append(out, body.bytes.subarray(first.at, last.end)); at += 10; continue;
      }
      const value = body.code[at++]; if (value === undefined) throw new Error('Missing instruction');
      append(out, bump); append(out, body.bytes.subarray(value.at, value.end));
    }
    const whole = uint(out.length); append(whole, out); return whole;
  });
  const globals = image.sections.find(row => row.id === 6), exports = image.sections.find(row => row.id === 7);
  if (globals === undefined || exports === undefined) throw new Error('Missing v2 globals or exports');
  const replacements = new Map<number, number[]>([
    [6, (() => { const out = uint(counter + 2); append(out, afterCount(globals.bytes)); append(out, [0x7f, 1, 0x41, 0, 0x0b, 0x7f, 1, 0x41, 0, 0x0b]); return out; })()],
    [7, (() => { const out = uint(image.exports.size + 2); append(out, afterCount(exports.bytes)); append(out, [...named('__count'), 3, ...uint(counter), ...named('__charges'), 3, ...uint(charges)]); return out; })()],
    [10, vector(bodies)],
  ]);
  const out: number[] = []; append(out, bytes.subarray(0, 8));
  for (const row of image.sections) if (row.id !== 0) append(out, section(row.id, replacements.get(row.id) ?? [...row.bytes]));
  return Uint8Array.from(out);
}
