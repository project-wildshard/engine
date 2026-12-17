// HOST-AUDIT HA14 (G7): the held arms from `combat/items` `arms` and the rows' `held` documents, in place of the one-zone
// `held/slots.json`. The pinned arsenal (a blade with its passes, a bow, a polearm and a firearm) is rewritten as arms over
// item rows whose held documents carry the same bytes under `items/held/<class>/`. HA14's delete: no world reads the file,
// so the world proof (the arms world tick for tick with the file world, each restoring the other's save) is retired.
import { expect, test } from 'vitest';
import { parseHeldSlots, type HeldSlotsRows } from '@wildshard/format/heldArms';
import type { ItemArms } from '@wildshard/format/itemArms';
import { armsSlots, readHeldSlots, type ArmsItems } from '../src/shared/game/shardfile/armsSlots';

const SLOTS_FILE = 'held/slots.json';

/** The held document a slot's file moves to: `items/held/<class>/<name>`. */
const heldPath = (kind: string, file: string): string => `items/held/${kind === 'tool' ? 'grapple' : kind}/${file.split('/').at(-1) ?? file}`;
const slotFile = (row: HeldSlotsRows['slots'][number]): string =>
  row.kind === 'blade' ? (row.source.kind === 'passes' ? row.source.file : '') : row.kind === 'tool' ? row.source : row.file;

/** The slots document rewritten as arms, the held document each item row names, and where each moved from. */
function asArms(slots: HeldSlotsRows): { arms: ItemArms; held: Map<string, string>; moved: Map<string, string> } {
  const held = new Map<string, string>(), moved = new Map<string, string>();
  for (const row of slots.slots) { const to = heldPath(row.kind, slotFile(row)); held.set(row.item, to); moved.set(to, slotFile(row)); }
  const { equipment, selection } = slots;
  const arms: ItemArms = { id: slots.id, slots: slots.slots.map(row => ({ id: row.id, item: row.item })), registration: [...slots.registration],
    bindAt: slots.bindAt, pause: slots.pause, primary: equipment.primary, extras: [...equipment.extras],
    ...(equipment.rifle === undefined ? {} : { rifle: equipment.rifle }), ...(equipment.secondary === undefined ? {} : { secondary: equipment.secondary }),
    ...(equipment.order === undefined ? {} : { order: [...equipment.order] }), unlock: [...selection.unlock],
    ...(selection.initial === undefined ? {} : { initial: selection.initial }), mount: [...slots.mount], refills: [...slots.refills],
    upgrades: slots.upgrades as ItemArms['upgrades'] };
  return { arms, held, moved };
}

test('arms project onto the slot grammar the file wrote, with each row’s held document in the slot’s place', () => {
  const file = parseHeldSlots({ version: 1, id: 'kit.arsenal', bindAt: 'equipment', pause: true,
    slots: [{ id: 'blade', kind: 'blade', item: 'weapon.sword', source: { kind: 'passes', file: 'weapons/sword.json' } },
      { id: 'spear', kind: 'polearm', item: 'weapon.spear', file: 'weapons/spear.json' },
      { id: 'bow', kind: 'bow', item: 'weapon.bow', file: 'weapons/bow.json' },
      { id: 'gun', kind: 'firearm', item: 'weapon.gun', file: 'weapons/gun.json', muzzleLight: true }],
    registration: ['bow', 'blade', 'spear', 'gun'], equipment: { primary: 'blade', rifle: 'gun', extras: ['bow', 'spear'], order: ['bow', 'blade', 'spear'] },
    selection: { unlock: ['bow'], initial: 'bow' }, mount: ['bow'], refills: [{ slot: 'bow', kind: 'add-magazine' }], upgrades: [] });
  const { arms, held } = asArms(file);
  const items: ArmsItems = { arms, rows: [...held].map(([id, path]) => ({ id, kind: 'weapon', held: path })) };
  const projected = armsSlots(items);
  expect(projected?.slots.map(slotFile)).toEqual(['items/held/blade/sword.json', 'items/held/polearm/spear.json', 'items/held/bow/bow.json', 'items/held/firearm/gun.json']);
  const rename = (rows: HeldSlotsRows): unknown => ({ ...rows, slots: rows.slots.map(row => ({ ...row, file: undefined, source: undefined })) });
  expect(rename(projected as HeldSlotsRows)).toEqual(rename(file));
  // registration and the defaults fill in as the file's parser does
  const bare = armsSlots({ ...items, arms: { ...arms, registration: undefined, bindAt: undefined, pause: undefined } as unknown as ItemArms });
  expect(bare?.registration).toEqual(['blade', 'spear', 'bow', 'gun']);
  expect([bare?.bindAt, bare?.pause]).toEqual(['equipment', false]);
  expect(armsSlots({ rows: items.rows })).toBeUndefined();
  // a tool slot stands as a grapple on its one held document (lane ha14-3: Nine's fei zhua), both its rows and its view
  const hook = 'items/held/grapple/hook.json';
  const tooled = armsSlots({ arms: { ...arms, slots: [...arms.slots, { id: 'hook', item: 'tool.hook' }], registration: [...arms.registration ?? [], 'hook'] },
    rows: [...items.rows, { id: 'tool.hook', kind: 'tool', held: hook }] });
  expect(tooled?.slots.at(-1)).toEqual({ id: 'hook', kind: 'tool', item: 'tool.hook', tool: 'grapple', source: hook, presentation: hook });
  // a slot whose row has no held document is refused by name
  expect(() => armsSlots({ arms, rows: items.rows.slice(1) })).toThrow(/weapon.sword/);
});

test('a product with arms reads them; one without is refused, and the slots file is never read (HA14 delete)', async () => {
  const file = { version: 1, id: 'old.arsenal' }, read: string[] = [];
  const product = (items: ArmsItems) => ({ shardfile: { items }, json: <T>(name: string): Promise<T> => { read.push(name); return Promise.resolve(file as T); } });
  await expect(readHeldSlots(product({ rows: [] }), SLOTS_FILE)).rejects.toThrow();
  expect(read).toEqual([]);
  const arms = { id: 'new.arsenal', slots: [{ id: 'bow', item: 'weapon.bow' }], primary: 'bow', extras: [], unlock: [], mount: [], refills: [], upgrades: [] };
  const rows = await readHeldSlots(product({ arms, rows: [{ id: 'weapon.bow', kind: 'weapon', held: 'items/held/bow/bow.json' }] }), SLOTS_FILE);
  expect([rows.id, read.length]).toEqual(['new.arsenal', 0]);
});
