// HOST-AUDIT HA14 (G7): the held arms from the item rows. A shard on format 0.101 declares its arms as `combat/items`
// `arms` (a stable id, slot ids over held item rows, the hands, selection, mount, refills, upgrades); each slot's item row
// names its held document (`held`, `items/held/<class>/<id>.json`). This projects them onto the one held slot grammar the
// server's arms and the page's claims already read, so neither reader branches on where the arms came from. Slot ids are
// the arms' own, so a save keyed on a slot id restores whichever way the arms were written.
import { HeldArmsSchema, parseHeldSlots, type HeldArmsRows, type HeldSlotsRows } from '@wildshard/format/heldArms';
import * as v from 'valibot';
import type { ItemArms } from '@wildshard/format/itemArms';
import { heldClassOf } from '@wildshard/format/itemTemplate';

/** What the projection reads of the items section: the arms and each row's id, kind and held document. */
export interface ArmsItems {
  readonly arms?: Readonly<ItemArms> | undefined;
  readonly rows: readonly { readonly id: string; readonly kind: string; readonly held?: string | undefined }[];
}

type SlotRow = HeldSlotsRows['slots'][number];

type ArmsSlot = ItemArms['slots'][number];

function slotRow(slot: Readonly<ArmsSlot>, items: ArmsItems): SlotRow {
  // lane ha14-3: a starter slot is a blade with no held document, in the slot grammar's own starter form
  if (slot.starter !== undefined) return { id: slot.id, kind: 'blade', item: slot.item, source: { kind: 'starter', ...slot.starter } };
  const row = items.rows.find(entry => entry.id === slot.item);
  if (row?.held === undefined) throw new Error(`Arms slot ${slot.id} names ${slot.item}, which has no held document`);
  const held = row.held, heldClass = row.kind === 'tool' ? 'grapple' : heldClassOf(held);
  if (heldClass === undefined) throw new Error(`Arms slot ${slot.id} names ${held}, which is no held class`);
  // lane ha14-3: a grapple's one held document is both its rows (`source`) and the hands' view (`presentation`)
  if (heldClass === 'grapple') return { id: slot.id, kind: 'tool', item: slot.item, tool: 'grapple', source: held, presentation: held };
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

/** A product's held slots: its declared `items.arms` (HOST-AUDIT HA14 delete: `held/slots.json` is no longer read). A
 *  plan row may still name the file it dropped; the arms stand for it. */
export function readHeldSlots(product: { readonly shardfile: { readonly items: ArmsItems } }, file: string): Promise<HeldSlotsRows> {
  const slots = armsSlots(product.shardfile.items);
  return slots === undefined ? Promise.reject(new Error(`Held slots require declared items.arms (${file} is no longer read)`)) : Promise.resolve(slots);
}

/** HOST-AUDIT HA14 (lane ha14-3): the page's held arms, the `held/arms` section or, without it, the declared primary the
 *  arms say: the primary slot's starter blade with the shard's own viewmodel, framed by its `framing` document, and every
 *  tool slot's item (Nine's wood jian and fei zhua). The section is read first while a pinned zone still ships it. */
export function heldArmsOf(product: { readonly has: (name: 'held/arms') => boolean; readonly section: (name: 'held/arms') => unknown;
  readonly shardfile: { readonly items: ArmsItems } }): HeldArmsRows {
  if (product.has('held/arms')) return v.parse(HeldArmsSchema, product.section('held/arms'));
  const items = product.shardfile.items, arms = items.arms, primary = arms?.slots.find(slot => slot.id === arms.primary);
  const starter = primary?.starter;
  if (arms === undefined || primary === undefined || starter?.viewmodel !== 'declared' || starter.framing === undefined)
    throw new Error('Held arms require the held/arms section or a declared starter primary');
  const tools = arms.slots.filter(slot => items.rows.find(row => row.id === slot.item)?.kind === 'tool').map(slot => slot.item);
  return v.parse(HeldArmsSchema, { kind: 'declared-primary', primary: { item: primary.item, blade: starter.blade, file: starter.framing }, tools });
}
