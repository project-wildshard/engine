/** WASM-HOST H17: replay a v2 script trace from its admitted bytes alone, the
 * way `ScriptModuleV2` runs them: a fixed memory, `ws_init(seed, fuel)`, then
 * each entry from the initialized image and globals with the traced IO frame.
 * Self-contained (no import, no closure) so a test can hand its source to a
 * headless WebKit page and run the same code on JavaScriptCore. */
import type { ScriptTraceV2 } from '../../../src/shared/engine/script/scriptTrace';

/** What a replay saw: each module's image hash and each entry's hashes and fuel. */
export interface ReplayedTraceV2 {
  readonly modules: readonly { readonly hash: string; readonly image: string; readonly calls: readonly { readonly before: string; readonly after: string; readonly remaining: number }[] }[];
}
export async function replayScriptTraceV2(trace: ScriptTraceV2): Promise<ReplayedTraceV2> {
  const bytesOf = (text: string): Uint8Array<ArrayBuffer> => {
    const bytes = new Uint8Array(new ArrayBuffer(text.length / 2));
    for (let at = 0; at < bytes.length; at++) bytes[at] = Number.parseInt(text.slice(at * 2, at * 2 + 2), 16);
    return bytes;
  };
  const hex = async (bytes: Uint8Array): Promise<string> => {
    const copy = new ArrayBuffer(bytes.length); new Uint8Array(copy).set(bytes);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', copy))].map(value => value.toString(16).padStart(2, '0')).join('');
  };
  const modules: ReplayedTraceV2['modules'][number][] = [];
  for (const row of trace.modules) {
    const source = bytesOf(row.source), memory = new WebAssembly.Memory({ initial: row.pages, maximum: row.pages });
    const instance = new WebAssembly.Instance(new WebAssembly.Module(source), { env: { memory } });
    const call = (name: string, args: readonly number[]): number => {
      const entry = instance.exports[name]; if (typeof entry !== 'function') throw new Error(`Missing ${name}`);
      return (entry as (...values: number[]) => number)(...args);
    };
    if (row.initialized !== null) new Uint8Array(memory.buffer).set(bytesOf(row.initialized), row.io);
    call('ws_init', [row.seed[0], row.seed[1], row.initFuel]);
    const image = new Uint8Array(memory.buffer).slice();
    const globals = Object.values(instance.exports).flatMap(entry => entry instanceof WebAssembly.Global ? [{ entry, value: entry.value as number | bigint }] : []);
    const calls: { before: string; after: string; remaining: number }[] = [];
    for (const traced of row.calls) {
      const live = new Uint8Array(memory.buffer);
      live.set(image); for (const global of globals) try { global.entry.value = global.value; } catch { /* an immutable global keeps its value */ }
      live.set(bytesOf(traced.frame), row.io);
      const before = await hex(live), remaining = call(traced.name, [...traced.args, traced.fuel]);
      calls.push({ before, after: await hex(new Uint8Array(memory.buffer)), remaining });
    }
    modules.push({ hash: await hex(source), image: await hex(image), calls });
  }
  return { modules };
}
