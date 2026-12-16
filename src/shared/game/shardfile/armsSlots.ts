// HOST-AUDIT HA14 (G7): the held arms from the item rows. A shard on format 0.101 declares its arms as `combat/items`
// `arms` (a stable id, slot ids over held item rows, the hands, selection, mount, refills, upgrades); each slot's item row
// names its held document (`held`, `items/held/<class>/<id>.json`). This projects them onto the one held slot grammar the
// server's arms and the page's claims already read, so neither reader branches on where the arms came from. Slot ids are
// the arms' own, so a save keyed on a slot id restores whichever way the arms were written.
import { parseHeldSlots, type HeldSlotsRows } from '@wildshard/format/heldArms';
import type { ItemArms } from '@wildshard/format/itemArms';
import { heldClassOf } from '@wildshard/format/itemTemplate';

/** What the projection reads of the items section: the arms and each row's id, kind and held document. */
export interface ArmsItems {
  readonly arms?: Readonly<ItemArms> | undefined;
  readonly rows: readonly { readonly id: string; readonly kind: string; readonly held?: string | undefined }[];
}

type SlotRow = HeldSlotsRows['slots'][number];

function slotRow(slot: Readonly<{ id: string; item: string }>, items: ArmsItems): SlotRow {
  const row = items.rows.find(entry => entry.id === slot.item);
  if (row?.held === undefined) throw new Error(`Arms slot ${slot.id} names ${slot.item}, which has no held document`);
  const held = row.held, heldClass = row.kind === 'tool' ? 'grapple' : heldClassOf(held);
  if (heldClass === undefined) throw new Error(`Arms slot ${slot.id} names ${held}, which is no held class`);
  if (heldClass === 'grapple') throw new Error(`Arms slot ${slot.id} holds a tool, whose presentation items.arms does not carry yet`);
  // a launcher's document is the held presentation's (heldItems.ts), not an arms slot's
  if (heldClass === 'launcher') throw new Error(`Arms slot ${slot.id} names a launcher, which items.arms does not carry`);
  // a blade's held document is its passes (the swept moves and their program)
  if (heldClass === 'blade') return { id: slot.id, kind: 'blade', item: slot.item, source: { kind: 'passes', file: held } };
  // the muzzle flash lights the scene, as the firearm's own presentation does when nothing says otherwise
  if (heldClass === 'firearm') return { id: slot.id, kind: 'firearm', item: slot.item, file: held, muzzleLight: true };
  return { id: slot.id, kind: heldClass, item: slot.item, file: held };
}

/** The held slots `items.arms` declares, in the held slot grammar, or `undefined` when the section declares no arms. */
export function armsSlots(items: ArmsItems): HeldSlotsRows | undefined {
  const arms = items.arms;
  if (arms === undefined) return undefined;
  return parseHeldSlots({
    version: 1, id: arms.id, slots: arms.slots.map(slot => slotRow(slot, items)),
    registration: arms.registration ?? arms.slots.map(slot => slot.id),
    bindAt: arms.bindAt ?? 'equipment', pause: arms.pause ?? false,
    equipment: { primary: arms.primary, extras: arms.extras, ...(arms.rifle === undefined ? {} : { rifle: arms.rifle }),
      ...(arms.secondary === undefined ? {} : { secondary: arms.secondary }), ...(arms.order === undefined ? {} : { order: arms.order }) },
    selection: { unlock: arms.unlock, ...(arms.initial === undefined ? {} : { initial: arms.initial }) },
    mount: arms.mount, refills: arms.refills, upgrades: arms.upgrades,
  });
}

/** A product's held slots: its declared `items.arms` when it has them, else the slots document `file` names (a shard
 *  written before 0.101). The arms win over a file, so a port can keep the old plan row naming the file it dropped. */
export async function readHeldSlots(product: { readonly shardfile: { readonly items: ArmsItems }; readonly json: <T = unknown>(name: string) => Promise<T> }, file: string): Promise<HeldSlotsRows> {
  return armsSlots(product.shardfile.items) ?? parseHeldSlots(await product.json(file));
}
