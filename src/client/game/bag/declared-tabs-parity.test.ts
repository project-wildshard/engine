// @vitest-environment happy-dom
// HOST-AUDIT HA28 (lane w2-driftwood): a shard that names the bag's own tabs as `ui/ui` tab rows, at the engine's own
// orders with no title or icon of their own, draws the same tab bar as the engine's fixed tabs: Driftwood Isle's port
// off the fixed MAP, GEAR, FINDS, PACK and FEATS (S77). The MAP row's order (0) keeps it first; only its `data-order`
// says it was placed.
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest';
import type { Tab } from '@wildshard/format/uiWidgets';
import { Scope } from '@wildshard/engine/app/scope';
import { withOwner } from '@wildshard/engine/app/ownership';
import { installAssetTables } from '@wildshard/engine/boot/tables';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';
import { bindFlatTerrain } from '@wildshard/engine/test/terrain';
import type { FullMap } from '@wildshard/engine/ui/Map';
import { GameMenu } from '@wildshard/engine/ui/Menu';
import { BagMenu } from './tabs';

const tableSlot = Symbol.for('engine.asset-tables');
const previousTables = Object.getOwnPropertyDescriptor(globalThis, tableSlot);
beforeAll(() => { installAssetTables({ bytes: {}, versions: {}, music: {}, sfx: {}, packs: {} }); });
afterAll(() => {
  if (previousTables === undefined) Reflect.deleteProperty(globalThis, tableSlot);
  else Object.defineProperty(globalThis, tableSlot, previousTables);
});
const owners: Scope[] = [];
afterEach(() => { for (const owner of owners.splice(0)) owner.dispose(); });

/** Driftwood's tab rows: its five bag tabs, by the format's panel names, at the engine's orders. */
const FIXED_TAB_ROWS: readonly Tab[] = [
  { kind: 'tab', id: 'tab.map', panel: 'map', order: 0 },
  { kind: 'tab', id: 'tab.gear', panel: 'gear', order: 10 },
  { kind: 'tab', id: 'tab.finds', panel: 'finds', order: 20 },
  { kind: 'tab', id: 'tab.pack', panel: 'pack', order: 30 },
  { kind: 'tab', id: 'tab.feats', panel: 'feats', order: 40 },
];

function tabBar(declared: readonly Tab[] | undefined): string {
  const owner = new Scope('parity'); owners.push(owner);
  owner.onDispose(bindFlatTerrain());
  const map = legacyDouble<FullMap>({ mount: () => undefined, setZoom: () => undefined, fit: () => undefined, show: () => undefined, hide: () => undefined, hasRoom: false, stops: [{ label: 1, zoom: 1 }], quest: null, zoom: 1 });
  const menu = withOwner(owner, () => new GameMenu({ fullMap: map, settings: () => ({ weapons: new Set(), melee: false, tracers: false, huntersEye: false }) }));
  const bag = new BagMenu(menu, { ...(declared === undefined ? {} : { declared }), inventory: { slots: 12, onChange: null }, progress: { rows: [{}], onChange: null },
    kit: () => [] } as unknown as ConstructorParameters<typeof BagMenu>[1]);
  bag.addFinds('driftwood', () => ({ hint: 'Driftwood today', counters: [], next: null, sections: [], glass: [] }));
  const bar = menu.root.querySelector('.ws-gmenu-tabs');
  if (bar === null) throw new Error('no tab bar');
  for (const button of bar.querySelectorAll<HTMLElement>('button')) delete button.dataset['order'];
  return bar.outerHTML;
}

test('HOST-AUDIT HA28: the bag\'s own tabs as rows draw the same tab bar as the fixed tabs', () => {
  const fixed = tabBar(undefined);
  for (const tab of ['map', 'gear', 'finds', 'inventory', 'achievements', 'settings']) expect(fixed).toContain(`data-tab="${tab}"`);
  expect(tabBar(FIXED_TAB_ROWS)).toBe(fixed);
  // the rows are what places the tabs: one out of order moves its button
  expect(tabBar(FIXED_TAB_ROWS.map(row => row.panel === 'pack' ? Object.assign(structuredClone(row), { order: 5 }) : row))).not.toBe(fixed);
});
