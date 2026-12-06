/** WASM-HOST H21 (W26): the wall time spent inside shard script guests on this
 * thread, for the server's script budget. Every guest entry (v0 calls, v1
 * decisions and return programs, v2 steps, projections and views) runs between
 * `scriptEnter` and `scriptLeave`, its reset copies and output checks included;
 * a nested entry counts once. A cell's owner takes the total around each tick.
 * Never read by a script: it is the host's meter, not a sim input (W13). */
let depth = 0;
let started = 0;
let spent = 0;
let entries = 0;
const now = (): number => globalThis.performance.now();

export function scriptEnter(): void { if (depth++ === 0) { started = now(); entries++; } }
export function scriptLeave(): void { if (depth > 0 && --depth === 0) spent += now() - started; }
/** Milliseconds spent in guests since the last take; an entry still open counts up to now. */
export function takeScriptMs(): number {
  let total = spent;spent = 0;
  if (depth > 0) { const at = now();total += at-started;started = at; }
  return total;
}
/** Guest entries (outermost ones) since the last take. */
export function takeScriptEntries(): number { const taken = entries; entries = 0; return taken; }
/** Run `work` as guest time. */
export function inScript<T>(work: () => T): T {
  scriptEnter();
  try { return work(); } finally { scriptLeave(); }
}
