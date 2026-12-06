/** WASM-HOST H23 (W18): SERVER-PARITY SS7's side check where a cell loads a
 * product. Cook, pin and release already run it; a product that slipped past
 * them is refused here, never run half on the server. */
import { scriptSideVerdict } from '@wildshard/format/scriptSides';

/** A product's named JSON files: their names, and an async reader. */
export interface LoadedNamedJson { readonly names: readonly string[]; readonly read: (name: string) => Promise<unknown> }
/** Throws when the product's scripts run on the wrong side. `slug` and
 * `sourceHash` name the exact product a grandfather line may cover. */
export async function refuseWrongScriptSides(sections: ReadonlyMap<string, unknown>, product: { readonly slug: string; readonly sourceHash: string }, json?: LoadedNamedJson): Promise<void> {
  const names = json?.names ?? [], held = new Map<string, unknown>();
  // the check reads named files synchronously: read what it asks for, until it asks for nothing new
  for (let round = 0; round < 4; round++) {
    const asked = new Set<string>();
    scriptSideVerdict(sections, { names, read: name => { if (!held.has(name)) asked.add(name); return held.get(name); } }, product);
    if (asked.size === 0) break;
    for (const name of asked) held.set(name, json !== undefined && names.includes(name) ? await json.read(name).catch(() => undefined) : undefined);
  }
  const { refused } = scriptSideVerdict(sections, { names, read: name => held.get(name) }, product);
  if (refused.length > 0) throw new Error(`Script side refused at load: ${refused.join('; ')}`);
}
