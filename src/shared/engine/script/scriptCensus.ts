/** WASM-HOST H23 (W18): the guest modules this thread instantiated, by the
 * SHA-256 of their bytes and the lane that ran each, while a census is armed.
 * The script parity test arms it, boots a pin the way a cell does, and checks
 * that every `sim` and `project` row had a server owner and that no server
 * owner admitted a `view` module. Unarmed, noting a module is one branch.
 * Never read by a script or a sim: it is the parity guard's meter (W13). */
import { sha256 } from '../core/sha256';

/** The host that instantiated a module: v0's script lane, v1's decision or
 * return module, or a v2 module of its declared lane. */
export type ScriptCensusLane = 'v0' | 'v1' | 'sim' | 'project' | 'view';
let census: Map<string, Set<ScriptCensusLane>> | null = null;

/** Start counting, dropping any earlier count. */
export function armScriptCensus(): void { census = new Map(); }
/** Stop counting: what was instantiated since `armScriptCensus`, by module hash. */
export function takeScriptCensus(): ReadonlyMap<string, ReadonlySet<ScriptCensusLane>> {
  const taken = census ?? new Map<string, Set<ScriptCensusLane>>(); census = null; return taken;
}
/** Each guest host calls this as it instantiates a module. */
export function noteScriptModule(bytes: Uint8Array, lane: ScriptCensusLane): void {
  if (census === null) return;
  const hash = sha256(bytes);
  const lanes = census.get(hash) ?? new Set<ScriptCensusLane>(); lanes.add(lane); census.set(hash, lanes);
}
