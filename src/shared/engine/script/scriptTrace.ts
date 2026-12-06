/** WASM-HOST H17 (W13, W22): an observation trace of the v2 guest calls this
 * thread made, while a trace is armed. A v2 module is stateless between
 * calls (each entry rewinds to its initialized image), so one call is fully
 * named by the module, its init, the IO frame the host wrote and the call's
 * arguments; its output is the whole memory after the call and the fuel left.
 * `test/script-trace-replay.test.ts` replays a trace recorded on a dedicated
 * cell in Node and in headless WebKit and wants every hash equal.
 * Unarmed, each hook is one branch. Never read by a script or a sim. */
import { sha256 } from '../core/sha256';

/** One guest entry: the IO frame in, the memory and the fuel out. */
export interface TracedCallV2 {
  readonly name: 'ws_step' | 'ws_project';
  readonly args: readonly number[];
  readonly fuel: number;
  /** hex of the IO frame [io, io + ioBytes) after the host wrote it */
  readonly frame: string;
  /** SHA-256 of the whole memory after the host wrote the frame: proves the frame is the only input */
  readonly before: string;
  /** SHA-256 of the whole memory after the entry */
  readonly after: string;
  readonly remaining: number;
}
/** One admitted module as its owner instantiated it. */
export interface TracedModuleV2 {
  readonly hash: string;
  /** hex of the admitted bytes */
  readonly source: string;
  readonly lane: 'sim' | 'project';
  readonly pages: number;
  readonly io: number;
  readonly ioBytes: number;
  readonly seed: readonly [number, number];
  readonly initFuel: number;
  /** hex of the IO frame the owner's initializer wrote before `ws_init`, when it has one */
  readonly initialized: string | null;
  /** SHA-256 of the whole memory after `ws_init` */
  readonly image: string;
  readonly calls: TracedCallV2[];
}
export interface ScriptTraceV2 { readonly version: 1; readonly modules: TracedModuleV2[] }

let trace: { readonly modules: TracedModuleV2[]; readonly perModule: number; readonly flush: ((trace: ScriptTraceV2) => void) | undefined; calls: number } | null = null;
const HEX = Array.from({ length: 256 }, (_unused, value) => value.toString(16).padStart(2, '0'));
const hex = (bytes: Uint8Array): string => { let text = ''; for (const value of bytes) text += HEX[value] ?? ''; return text; };
const whole = (memory: WebAssembly.Memory): Uint8Array => new Uint8Array(memory.buffer, 0, memory.buffer.byteLength);
/** Every `FLUSH` traced calls, an armed owner's `flush` gets the trace so far (a cell worker writes it to disk). */
const FLUSH = 64;

/** Start a trace, keeping at most `perModule` calls of each module instance; `flush` hears the trace every 64 calls. */
export function armScriptTrace(perModule = 120, flush?: (trace: ScriptTraceV2) => void): void { trace = { modules: [], perModule, flush, calls: 0 }; }
/** Whether a trace is armed. */
export function scriptTraceArmed(): boolean { return trace !== null; }
/** What was traced so far; `stop` disarms. */
export function takeScriptTrace(stop = true): ScriptTraceV2 {
  const taken: ScriptTraceV2 = { version: 1, modules: trace?.modules ?? [] };
  if (stop) trace = null; return taken;
}
/** A v2 module's owner calls this right after `ws_init`; the handle it gets back traces its calls. */
export function traceModuleV2(source: Uint8Array, memory: WebAssembly.Memory, row: { readonly lane: 'sim' | 'project'; readonly io: number; readonly ioBytes: number;
  readonly seed: readonly [number, number]; readonly initFuel: number; readonly initialized: string | null }): TracedModuleV2 | null {
  if (trace === null) return null;
  const module: TracedModuleV2 = { hash: sha256(source), source: hex(source), lane: row.lane, pages: memory.buffer.byteLength / 65536, io: row.io, ioBytes: row.ioBytes,
    seed: [row.seed[0], row.seed[1]], initFuel: row.initFuel, initialized: row.initialized, image: sha256(whole(memory)), calls: [] };
  trace.modules.push(module); return module;
}
/** The IO frame an owner's initializer wrote before `ws_init`, while a trace is armed. */
export function traceInitialized(memory: WebAssembly.Memory, io: number, ioBytes: number): string | null {
  return trace === null ? null : hex(new Uint8Array(memory.buffer, io, ioBytes));
}
/** Read before the entry: the frame and the memory's hash. */
export function traceFrame(module: TracedModuleV2 | null, memory: WebAssembly.Memory): { readonly frame: string; readonly before: string } | null {
  if (module === null || trace === null || module.calls.length >= trace.perModule) return null;
  const bytes = whole(memory);
  return { frame: hex(bytes.subarray(module.io, module.io + module.ioBytes)), before: sha256(bytes) };
}
/** Read after the entry. */
export function traceCall(module: TracedModuleV2 | null, read: { readonly frame: string; readonly before: string } | null, memory: WebAssembly.Memory,
  call: { readonly name: string; readonly args: readonly number[]; readonly fuel: number; readonly remaining: number }): void {
  if (module === null || read === null || trace === null || (call.name !== 'ws_step' && call.name !== 'ws_project')) return;
  module.calls.push({ name: call.name, args: [...call.args], fuel: call.fuel, frame: read.frame, before: read.before, after: sha256(whole(memory)), remaining: call.remaining });
  if (++trace.calls % FLUSH === 0) trace.flush?.({ version: 1, modules: trace.modules });
}
