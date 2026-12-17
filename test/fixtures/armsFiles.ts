// HOST-AUDIT HA14 (lane f114-pins2): a held weapon's document as the engine finds it: the file its `combat/items` arms slot
// names (`armsSlots`: the slot's item row's `held`, format 0.101; Nalati r30 with `arms` on ships `items/held/bow/bow.json`
// where `weapons/bow-page.json` stood), else, for a product that declares no arms, the old file name.
import { armsSlots, type ArmsItems } from '../../src/shared/game/shardfile/armsSlots';
import { liveSection } from './livePin';

/** The held document of the arms slot of `kind` (blade, polearm, bow, firearm), or `old` when the items declare no arms. */
export function armsFile(items: ArmsItems, kind: string, old: string): string {
  const slots = armsSlots(items);
  if (slots === undefined) return old;
  const slot = slots.slots.find(row => row.kind === kind);
  // a blade's passes document is its source's file; a tool's is its source; every other slot names its file
  const file = slot === undefined ? undefined : slot.kind === 'blade' ? (slot.source.kind === 'passes' ? slot.source.file : undefined)
    : slot.kind === 'tool' ? slot.source : slot.file;
  if (file === undefined) throw new Error(`The arms declare no ${kind} document`);
  return file;
}

/** `armsFile` over a live pin's `combat/items` section. */
export function liveArmsFile(slug: string, kind: string, old: string): string {
  return armsFile((liveSection(slug, 'combat/items') as { readonly items: ArmsItems }).items, kind, old);
}
