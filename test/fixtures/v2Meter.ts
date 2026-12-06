/** WASM-HOST H2b: meter every call into chosen ABI v2 modules wherever the engine's own hosts run them. `meterV2` swaps
 *  `WebAssembly.Module` and `WebAssembly.Instance` for the process: a module whose bytes equal one of `modules` (keyed by any id) compiles
 *  from its counting build (./v2Count.ts) instead, and its instance's work entries (`ws_init`, `ws_step`, `ws_project`,
 *  `ws_view`) record, per call, the fuel charged (budget minus the remainder the admitted bytes would return too) and the
 *  instructions executed. Hosts admit the original bytes and see the same fuel, outputs and globals; `restore` puts the
 *  two constructors back. Test and measurement code only. */
import { countingBuildV2, type V2Costs } from './v2Count';
/** The page reading bundles this file alone, so it carries the prices too. */
export { v2SplitCosts } from './v2Split';
export { v2LaneCosts } from './v2Path';

export interface V2Call { readonly entry: string; readonly charged: number; readonly executed: number; readonly charges: number; readonly trapped: boolean }
const ENTRIES = new Set(['ws_init', 'ws_step', 'ws_project', 'ws_view']);
const same = (a: Uint8Array, b: Uint8Array): boolean => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

/** `costs`: re-bill each module (by its key) with other prices instead of its admitted charges (./v2Split.ts,
 *  ./v2Path.ts); undefined keeps them. */
export function meterV2(modules: ReadonlyMap<string, Uint8Array>, costs?: (key: string) => V2Costs | undefined): { readonly calls: ReadonlyMap<string, V2Call[]>; restore: () => void } {
  const Module = WebAssembly.Module, Instance = WebAssembly.Instance, builds = new Map<string, Uint8Array<ArrayBuffer>>(), owners = new WeakMap<WebAssembly.Module, string>();
  const calls = new Map<string, V2Call[]>();
  for (const [hash, bytes] of modules) { builds.set(hash, countingBuildV2(bytes, ((prices: V2Costs | undefined) => prices === undefined ? {} : { costs: prices })(costs?.(hash)))); calls.set(hash, []); }
  const bySize = new Map<number, [string, Uint8Array][]>();
  for (const [hash, bytes] of modules) bySize.set(bytes.length, [...bySize.get(bytes.length) ?? [], [hash, bytes]]);
  function MeteredModule(source: BufferSource): WebAssembly.Module {
    const view = ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source);
    const hash = bySize.get(view.length)?.find(([, bytes]) => same(bytes, view))?.[0], build = hash === undefined ? undefined : builds.get(hash);
    if (hash === undefined || build === undefined) return new Module(source);
    const module = new Module(build); owners.set(module, hash); return module;
  }
  function MeteredInstance(module: WebAssembly.Module, imports?: WebAssembly.Imports): WebAssembly.Instance {
    const instance = new Instance(module, imports), hash = owners.get(module);
    if (hash === undefined) return instance;
    const counter = instance.exports['__count'], tally = instance.exports['__charges'], log = calls.get(hash);
    if (!(counter instanceof WebAssembly.Global) || !(tally instanceof WebAssembly.Global) || log === undefined) throw new Error('Counting build lacks its counters');
    const exports: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(instance.exports)) {
      if (name === '__count' || name === '__charges') continue;
      if (!ENTRIES.has(name) || typeof value !== 'function') { exports[name] = value; continue; }
      const entry = value as (...args: number[]) => number;
      exports[name] = (...args: number[]): number => {
        const fuel = args.at(-1) ?? 0; counter.value = 0; tally.value = 0;
        try { const remaining = entry(...args); log.push({ entry: name, charged: fuel - remaining, executed: Number(counter.value), charges: Number(tally.value), trapped: false }); return remaining; }
        catch (error) { log.push({ entry: name, charged: fuel, executed: Number(counter.value), charges: Number(tally.value), trapped: true }); throw error; }
      };
    }
    return Object.setPrototypeOf({ exports: Object.freeze(exports) }, Instance.prototype) as WebAssembly.Instance;
  }
  MeteredModule.prototype = Module.prototype; MeteredInstance.prototype = Instance.prototype;
  Object.assign(MeteredModule, { exports: Module.exports.bind(Module), imports: Module.imports.bind(Module), customSections: Module.customSections.bind(Module) });
  Reflect.set(WebAssembly, 'Module', MeteredModule); Reflect.set(WebAssembly, 'Instance', MeteredInstance);
  return { calls, restore: () => { Reflect.set(WebAssembly, 'Module', Module); Reflect.set(WebAssembly, 'Instance', Instance); } };
}
