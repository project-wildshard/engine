// HOST-AUDIT HA14 (G7), lane ha14-3: Pine's two real builds, its `items` switch off and on. On drops `held/equipment`,
// `held/gear` and `held/loadout`; the readers give the same held rows, ranged loadout and gear cards from the item rows'
// documents, the catalogue's equipment row and `loadout.ranged`. Local only: WS_HA14_PINE_OFF and WS_HA14_PINE_ON name
// the two built folders (no sdk on format 0.118 can build the on product in CI yet).
import { expect, test } from 'vitest';
import { validateRegisteredJson } from '@wildshard/format/registeredJson';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { heldEquipmentRows, rangedLoadout } from '../src/shared/game/shardfile/heldItems';

const { WS_HA14_PINE_OFF: OFF, WS_HA14_PINE_ON: ON } = process.env;
const MOVED = ['held/equipment', 'held/gear', 'held/loadout'] as const;
/** The pins this reads ship the held sections the format has deleted (HA14's delete): read them by name. */
const loose = (product: unknown): { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown } =>
  product as { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown };

test.skipIf(OFF === undefined || ON === undefined)('Pine with items on reads the held rows, loadout and gear of items off', async () => {
  const off = await loadHeadlessFolder(OFF ?? ''), on = await loadHeadlessFolder(ON ?? '');
  for (const name of MOVED) expect([loose(off).has(name), loose(on).has(name)], name).toEqual([true, false]);
  const held = Object.fromEntries(on.shardfile.items.rows.flatMap(row => row.held === undefined ? [] : [[row.id, row.held]]));
  expect(held).toEqual({ 'weapon.crossbow': 'items/held/launcher/crossbow.json', 'weapon.lever': 'items/held/firearm/lever.json' });
  for (const file of Object.values(held)) {
    const document = await on.json<unknown>(file);
    expect(() => { validateRegisteredJson(file, document); }, file).not.toThrow();
  }
  expect(await heldEquipmentRows(on)).toEqual(await heldEquipmentRows(off));
  expect(rangedLoadout(on)).toEqual(rangedLoadout(off));
  const equipment = on.section('explore/catalogue').entries.find(row => row.kind === 'equipment');
  expect(equipment !== undefined && 'gear' in equipment ? equipment.gear : undefined).toEqual(loose(off).section('held/gear'));
});
