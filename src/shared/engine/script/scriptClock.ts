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
/** Outermost guest time by tag since the last take (H14: a bench splits one thread's time by module). */
const tagged = new Map<string, number>();
/** Run `work` as guest time; `tag` (a module's id) also books it to that tag, when it is the outermost entry. */
export function inScript<T>(work: () => T, tag?: string): T {
  const outer = depth === 0 && tag !== undefined;
  scriptEnter();
  const from = outer ? now() : 0;
  try { return work(); } finally {
    scriptLeave();
    if (outer) tagged.set(tag, (tagged.get(tag) ?? 0) + now() - from);
  }
}

/** WASM-HOST H14 (W12): one thread's script time per displayed frame or per sim tick, kept for a bench to drain: each
 * `record` takes the time since the last take (and each tag's share), stamped `at` (ms since the time origin, so a page
 * frame and a worker tick line up). The oldest samples go once `capacity` are held. Only a thread nothing else takes on
 * records (the page, the in-page server's worker); a dedicated cell's owner takes per tick itself (H21). */
export class ScriptSamples {
  private at: number[] = [];
  private ms: number[] = [];
  private tags = new Map<string, number[]>();
  private readonly capacity: number;
  constructor(capacity = 8192) { this.capacity = capacity; }
  record(at: number): void {
    const index = this.at.length;
    this.at.push(at); this.ms.push(takeScriptMs()); takeScriptEntries();
    for (const [tag, ms] of tagged) {
      let column = this.tags.get(tag);
      if (column === undefined) { column = []; this.tags.set(tag, column); }
      while (column.length < index) column.push(0);
      column.push(ms);
    }
    tagged.clear();
    if (this.at.length > this.capacity) {
      const drop = this.at.length - this.capacity;
      this.at.splice(0, drop); this.ms.splice(0, drop);
      for (const column of this.tags.values()) { while (column.length < this.at.length + drop) column.push(0); column.splice(0, drop); }
    }
  }
  /** Every held sample, oldest first, each tag's column as long as `at` (0 where it did not run); none held after. */
  drain(): { at: number[]; ms: number[]; tags: Record<string, number[]> } {
    const tags: Record<string, number[]> = {};
    for (const [tag, column] of this.tags) { while (column.length < this.at.length) column.push(0); tags[tag] = column; }
    const out = { at: this.at, ms: this.ms, tags };
    this.at = []; this.ms = []; this.tags = new Map();
    return out;
  }
}
