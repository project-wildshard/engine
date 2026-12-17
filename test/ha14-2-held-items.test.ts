// HOST-AUDIT HA14 (G7), lane ha14-2: Pine's `held/equipment` and `held/loadout` move into its item rows. The pinned
// Pine product is split the way Pine's `items` switch writes it: the crossbow row names a launcher document (its rows,
// tuning and the held rig), the lever row a cartridge firearm document, and the loadout rides `loadout.ranged`. The
// readers give the same rows from either, and the documents pass their class contracts.
import { expect, test } from 'vitest';
import { validateRegisteredJson } from '@wildshard/format/registeredJson';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { hasHeldEquipment, heldEquipmentRows, rangedLoadout } from '../src/shared/game/shardfile/heldItems';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { builtFolder } from '../src/test/game/builtFolder';

/** The held sections the format has deleted (HA14 delete): asked for by name. */
const loose = (product: unknown): { readonly has: (name: string) => boolean } => product as { readonly has: (name: string) => boolean };
const LAUNCHER = 'items/held/launcher/crossbow.json', FIREARM = 'items/held/firearm/lever.json';

// Pine r39 (`items` on) ships the split itself: no held sections, the rows' documents in their place. The readers'
// equivalence to the sections was proved on r37 here and on the zone (ha14-3's items-switch product test); with no pin
// carrying the sections, the case asserts the on side: the documents pass their class contracts and the readers read them.
test('Pine’s held equipment and loadout read from its item rows', async () => {
  const product = await loadHeadlessFolder(builtFolder('pine-hollow'));
  expect(loose(product).has('held/equipment') || loose(product).has('held/loadout'), 'the pin ships no held sections').toBe(false);
  const held = new Map(product.shardfile.items.rows.flatMap(row => row.held === undefined ? [] : [[row.id, row.held] as const]));
  expect(held.get('weapon.crossbow')).toBe(LAUNCHER);
  expect(held.get('weapon.lever')).toBe(FIREARM);
  for (const name of [LAUNCHER, FIREARM]) { const document = await product.json(name); expect(() => { validateRegisteredJson(name, document); }, name).not.toThrow(); }
  expect(hasHeldEquipment(product)).toBe(true);
  const rows = await heldEquipmentRows(product);
  expect(rows.launcher).toBeDefined();
  expect(rows.firearm).toBeDefined();
  expect(rangedLoadout(product)?.launcher.slot).toBe('declared.weapon.crossbow');
});

test('a shard with neither the section nor a launcher row has no held equipment', async () => {
  const product = await loadHeadlessFolder(builtFolder('pine-hollow'));
  const bare = { ...product, shardfile: { ...product.shardfile, items: { ...product.shardfile.items,
    rows: product.shardfile.items.rows.map(({ held: _held, ...row }) => row) } } } as ShardFolder;
  expect(hasHeldEquipment(bare)).toBe(false);
  await expect(heldEquipmentRows(bare)).rejects.toThrow('Held equipment requires one rigged launcher document');
});
