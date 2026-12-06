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
