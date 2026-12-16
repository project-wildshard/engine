// HOST-AUDIT HA14 (G7), lane ha14-2: Pine's `held/equipment` and `held/loadout` move into its item rows. The pinned
// Pine product is split the way Pine's `items` switch writes it: the crossbow row names a launcher document (its rows,
// tuning and the held rig), the lever row a cartridge firearm document, and the loadout rides `loadout.ranged`. The
// readers give the same rows from either, and the documents pass their class contracts.
import { expect, test } from 'vitest';
import { validateRegisteredJson } from '@wildshard/format/registeredJson';
import type { HeldEquipmentRows } from '@wildshard/format/heldEquipment';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { hasHeldEquipment, heldEquipmentRows, rangedLoadout } from '../src/shared/game/shardfile/heldItems';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { builtFolder } from '../src/test/game/builtFolder';

const LAUNCHER = 'items/held/launcher/crossbow.json', FIREARM = 'items/held/firearm/lever.json';
const MOVED = new Set(['held/equipment', 'held/loadout']);

/** The pinned product as Pine's `items` switch writes it: no held sections, the rows' documents in their place. */
function moved(product: ShardFolder, equipment: HeldEquipmentRows): { product: ShardFolder; documents: Map<string, unknown> } {
  const { launcher, launcherTuning, firearm, firearmTuning, ...rig } = equipment;
  const documents = new Map<string, unknown>([[LAUNCHER, { launcher, tuning: launcherTuning, rig }], [FIREARM, { firearm, tuning: firearmTuning }]]);
  const held: Readonly<Record<string, string>> = { 'weapon.crossbow': LAUNCHER, 'weapon.lever': FIREARM };
  const items = product.shardfile.items, ranged = product.section('held/loadout');
  const shardfile = { ...product.shardfile, items: { ...items, rows: items.rows.map(row => { const file = held[row.id]; return file === undefined ? row : { ...row, held: file }; }),
    loadout: { ...items.loadout, ranged } } };
  const json = (async (name: string) => documents.has(name) ? structuredClone(documents.get(name)) : await product.json(name)) as ShardFolder['json'];
  return { documents, product: { ...product, shardfile, json, has: name => !MOVED.has(name) && product.has(name) } };
}

test('Pine’s held equipment and loadout read the same from its item rows', async () => {
  const product = await loadHeadlessFolder(builtFolder('pine-hollow'));
  expect(product.has('held/equipment') && product.has('held/loadout'), 'the pin ships the sections').toBe(true);
  const before = await heldEquipmentRows(product), split = moved(product, before);
  for (const [name, document] of split.documents) expect(() => { validateRegisteredJson(name, document); }, name).not.toThrow();
  expect(hasHeldEquipment(split.product)).toBe(true);
  expect(await heldEquipmentRows(split.product)).toEqual(before);
  expect(rangedLoadout(split.product)).toEqual(rangedLoadout(product));
  expect(rangedLoadout(split.product)?.launcher.slot).toBe('declared.weapon.crossbow');
});

test('a shard with neither the section nor a launcher row has no held equipment', async () => {
  const product = await loadHeadlessFolder(builtFolder('pine-hollow')), split = moved(product, await heldEquipmentRows(product));
  const bare = { ...split.product, shardfile: { ...split.product.shardfile, items: { ...split.product.shardfile.items,
    rows: split.product.shardfile.items.rows.map(({ held: _held, ...row }) => row) } } } as ShardFolder;
  expect(hasHeldEquipment(bare)).toBe(false);
  await expect(heldEquipmentRows(bare)).rejects.toThrow('Held equipment requires one rigged launcher document');
});
