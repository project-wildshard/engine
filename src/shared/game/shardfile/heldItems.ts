// HOST-AUDIT HA14 (G7): a ranged shard's held presentation and loadout from its item rows, in place of the one-zone
// `held/equipment` and `held/loadout` sections. Each `combat/items` row names its held document (`held`,
// `items/held/<class>/<id>.json`): the launcher class carries the launcher rows, their tuning and the held rig; the
// firearm class's cartridge form carries the firearm rows and their tuning. The ranged loadout is `loadout.ranged`.
// The sections are read first while a pinned zone still ships them; the HA14 delete drops that branch.
import * as v from 'valibot';
import { HeldEquipmentSchema, type HeldEquipmentRows } from '@wildshard/format/heldEquipment';
import { HeldFirearmDocumentSchema, HeldLauncherDocumentSchema, isFirearmRowsDocument } from '@wildshard/format/heldClassDocuments';
import { heldClassOf } from '@wildshard/format/itemTemplate';
import type { LoadoutRows } from '@wildshard/format/loadout';
import type { ShardFolder } from './shardFolder';

type HeldProduct = Pick<ShardFolder, 'has' | 'section' | 'json' | 'shardfile'>;

/** The held documents the item rows name in one class, in row order. */
export function heldDocumentsOf(product: Pick<ShardFolder, 'shardfile'>, heldClass: 'launcher' | 'firearm'): string[] {
  return product.shardfile.items.rows.flatMap(row => row.held !== undefined && heldClassOf(row.held) === heldClass ? [row.held] : []);
}

/** Whether the shard has a held presentation: the section, or an item row's launcher document. */
export function hasHeldEquipment(product: Pick<ShardFolder, 'has' | 'shardfile'>): boolean {
  return product.has('held/equipment') || heldDocumentsOf(product, 'launcher').length > 0;
}

/** The held presentation rows: the `held/equipment` section, or one rigged launcher document and one cartridge firearm
 *  document assembled into the same rows. */
export async function heldEquipmentRows(product: HeldProduct): Promise<HeldEquipmentRows> {
  if (product.has('held/equipment')) return v.parse(HeldEquipmentSchema, product.section('held/equipment'));
  const launchers = await Promise.all(heldDocumentsOf(product, 'launcher').map(async file => v.parse(HeldLauncherDocumentSchema, await product.json<unknown>(file))));
  const firearms = await Promise.all(heldDocumentsOf(product, 'firearm').map(async file => v.parse(HeldFirearmDocumentSchema, await product.json<unknown>(file))));
  const [launcher, ...extraLaunchers] = launchers, [firearm, ...extraFirearms] = firearms.filter(isFirearmRowsDocument);
  if (launcher?.rig === undefined || firearm === undefined || extraLaunchers.length > 0 || extraFirearms.length > 0)
    throw new Error('Held equipment requires one rigged launcher document and one cartridge firearm document');
  return v.parse(HeldEquipmentSchema, { ...launcher.rig, launcher: launcher.launcher, launcherTuning: launcher.tuning, firearm: firearm.firearm, firearmTuning: firearm.tuning });
}

/** The ranged loadout: the `held/loadout` section, or the items' `loadout.ranged`. */
export function rangedLoadout(product: Pick<ShardFolder, 'has' | 'section' | 'shardfile'>): LoadoutRows | undefined {
  return product.has('held/loadout') ? product.section('held/loadout') : product.shardfile.items.loadout.ranged;
}
