// HOST-AUDIT HA14 (G7), lane ha14-3: Nine's arms from its item rows. Its `held/arms` is `declared-primary` (a wood jian
// with the shard's own viewmodel, framed by `weapons/jian-row.json`, and the fei zhua); on `combat/items` `arms` the
// jian is a starter slot framed by the grapple's held document and the fei zhua a tool slot on that one document. The
// page's claims and the Explorer read the same declared primary from either; the slot grammar takes both slots.
import { expect, test } from 'vitest';
import type { ItemArms } from '@wildshard/format/itemArms';
import { armsSlots, heldArmsOf, type ArmsItems } from '../src/shared/game/shardfile/armsSlots';

const FEI_ZHUA = 'items/held/grapple/fei-zhua.json';
const SECTION = { kind: 'declared-primary', primary: { item: 'weapon.jian', blade: 'wood', file: 'weapons/jian-row.json' }, tools: ['tool.fei-zhua'] } as const;
const ARMS: ItemArms = { id: 'nine.arms', slots: [{ id: 'jian', item: 'weapon.jian', starter: { blade: 'wood', viewmodel: 'declared', framing: FEI_ZHUA } }, { id: 'fei-zhua', item: 'tool.fei-zhua' }],
  primary: 'jian', extras: [], unlock: [], mount: [], refills: [], upgrades: [] };
const ROWS: ArmsItems['rows'] = [{ id: 'weapon.jian', kind: 'weapon' }, { id: 'tool.fei-zhua', kind: 'tool', held: FEI_ZHUA }];
type HeldProduct = Parameters<typeof heldArmsOf>[0];

/** A product with the section, or with only the arms. */
function product(withSection: boolean): HeldProduct {
  return { has: (): boolean => withSection, section: (): unknown => { if (!withSection) throw new Error('no held/arms'); return SECTION; },
    shardfile: { items: withSection ? { rows: ROWS } : { arms: ARMS, rows: ROWS } } };
}

test('the declared primary reads the same from the arms as from the section, framed by the grapple document', () => {
  expect(heldArmsOf(product(true))).toEqual(SECTION);
  expect(heldArmsOf(product(false))).toEqual({ ...SECTION, primary: { ...SECTION.primary, file: FEI_ZHUA } });
});

test('a shard with neither the section nor declared arms has no held arms', () => {
  const bare: HeldProduct = { has: (): boolean => false, section: (): unknown => { throw new Error('no held/arms'); }, shardfile: { items: { rows: [] } } };
  expect(() => heldArmsOf(bare)).toThrow('Held arms require the held/arms section or a declared starter primary');
});

test('the slot grammar takes the starter blade and the one-document grapple tool', () => {
  expect(armsSlots({ arms: ARMS, rows: ROWS })?.slots).toEqual([
    { id: 'jian', kind: 'blade', item: 'weapon.jian', source: { kind: 'starter', blade: 'wood', viewmodel: 'declared', framing: FEI_ZHUA } },
    { id: 'fei-zhua', kind: 'tool', item: 'tool.fei-zhua', tool: 'grapple', source: FEI_ZHUA, presentation: FEI_ZHUA },
  ]);
});
