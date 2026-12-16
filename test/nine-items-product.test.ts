// HOST-AUDIT HA14 (G7), lane nine-items: Nine's two real builds, its `items` switch off and on. On drops `held/arms`,
// `weapons/jian-row.json` and `models/held-cards.json`: the jian-row bytes are the fei zhua's grapple document, the arms
// ride `items.arms`, the Explorer's held row carries the card book. The readers give the same declared primary (framed
// by the new name), the slot grammar takes both slots, and the book is the cards file's. Local only: WS_NINE_ITEMS_OFF
// and WS_NINE_ITEMS_ON name the two built folders (no sdk on format 0.118 can build the on product in CI yet).
import { expect, test } from 'vitest';
import { validateRegisteredJson } from '@wildshard/format/registeredJson';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { armsSlots, heldArmsOf } from '../src/shared/game/shardfile/armsSlots';

const { WS_NINE_ITEMS_OFF: OFF, WS_NINE_ITEMS_ON: ON } = process.env;
const JIAN = 'weapons/jian-row.json', CARDS = 'models/held-cards.json', FEI_ZHUA = 'items/held/grapple/fei-zhua.json';

test.skipIf(OFF === undefined || ON === undefined)('Nine with items on reads the held arms, grapple and cards of items off', async () => {
  const off = await loadHeadlessFolder(OFF ?? ''), on = await loadHeadlessFolder(ON ?? '');
  expect([off.has('held/arms'), on.has('held/arms')]).toEqual([true, false]);
  expect([off.hasFile(JIAN), off.hasFile(CARDS), on.hasFile(JIAN), on.hasFile(CARDS), on.hasFile(FEI_ZHUA)]).toEqual([true, true, false, false, true]);
  const grapple = await on.json<unknown>(FEI_ZHUA);
  expect(grapple).toEqual(await off.json<unknown>(JIAN));
  expect(() => { validateRegisteredJson(FEI_ZHUA, grapple); }).not.toThrow();
  const declared = heldArmsOf(off);
  if (!('primary' in declared)) throw new Error('Nine declares its primary'); // integrate: narrow the arms union
  expect(heldArmsOf(on)).toEqual({ ...declared, primary: { ...declared.primary, file: FEI_ZHUA } });
  expect(armsSlots(on.shardfile.items)?.slots).toEqual([
    { id: 'jian', kind: 'blade', item: 'weapon.jian', source: { kind: 'starter', blade: 'wood', viewmodel: 'declared', framing: FEI_ZHUA } },
    { id: 'fei-zhua', kind: 'tool', item: 'tool.fei-zhua', tool: 'grapple', source: FEI_ZHUA, presentation: FEI_ZHUA },
  ]);
  const row = on.section('explore/catalogue').entries.find(entry => entry.kind === 'held');
  expect(row !== undefined && 'book' in row ? row.book : undefined).toEqual({ ...await off.json<object>(CARDS), file: FEI_ZHUA });
});
