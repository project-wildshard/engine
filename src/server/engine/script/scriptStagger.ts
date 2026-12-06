/** WASM-HOST H21 (W26): a module's stagger ordinal. A v2 sim module runs on
 * ticks where `tick % divisor == ordinal % divisor` (SCRIPT-ABI "Tick, ordering
 * and overflow rules"), so modules of one divisor spread over its ticks instead
 * of every one firing on tick 0. The ordinal is the module's declared identity
 * hashed (FNV-1a), never a load-order index: the cell and the in-page server
 * give the same module the same ticks, whatever else they load. */
export function scriptOrdinalV2(identity: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < identity.length; i++) { hash ^= identity.codePointAt(i) ?? 0; hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash & 0x7fffffff;
}


/** H21 (W26): where one seat's 100 ms projection cadence starts, so seats take turns over the six 60 Hz steps instead
 * of every seat projecting on one (seats that arrive together start their cadences together). Returns the seconds the
 * cadence has already run: its first projection falls on a tick whose `tick % 6` is the seat's turn, its `identity`
 * (the host's cadence and the seat's player) hashed. A function of the identity and the tick alone, so a room resumed
 * from a snapshot starts a new seat where the live room would. Only when the call happens moves: the cadence stays
 * 10 Hz, and every projection still gets its own elapsed time as dt. */
export function seatCadenceStart(identity: string, tick: number): number {
  const every = 6, step = 1 / 60, turn = scriptOrdinalV2(identity) % every;
  const wait = ((((turn - tick) % every) + every) % every) || every;
  return (every - wait) * step;
}
