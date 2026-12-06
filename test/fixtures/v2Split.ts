/** WASM-HOST H2c candidate: precharge each straight-line run between control boundaries instead of each acyclic region.
 *  A run starts at the body's first instruction and after every `loop`, `if`, `else`, `br_if`, `br_table` and every
 *  `end` that closes a block, if or loop; it is charged its instruction count (a call to a constant getter adds 2),
 *  so a call pays only for the runs it enters. */
import type { V2Instruction } from '@wildshard/format/scriptModuleV2';

const STARTS_AFTER = new Set([0x03, 0x04, 0x05, 0x0d, 0x0e]);
export function v2SplitCosts(code: readonly V2Instruction[], constantCalls: ReadonlyMap<number, number> = new Map()): ReadonlyMap<number, number> {
  const costs = new Map<number, number>([[0, 0]]);
  let start = 0, depth = 0;
  for (let i = 0; i < code.length; i++) {
    const value = code[i]; if (value === undefined) throw new Error('Missing v2 instruction');
    costs.set(start, (costs.get(start) ?? 0) + 1 + (value.op === 0x10 ? constantCalls.get(value.args[0] ?? -1) ?? 0 : 0));
    if (value.op === 0x02 || value.op === 0x03 || value.op === 0x04) depth++;
    const closes = value.op === 0x0b && depth > 0; if (closes) depth--;
    if ((STARTS_AFTER.has(value.op) || closes) && i + 1 < code.length) { start = i + 1; costs.set(start, 0); }
  }
  return costs;
}
