// @vitest-environment happy-dom
// HOST-AUDIT HA28: `ui/ui` tab rows choose and dress the bag's own tabs; panel rows join the named panels.
import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import type { TabSpec } from '@wildshard/engine/ui/tabs';
import type { Tab, UiWidget } from '@wildshard/format/uiWidgets';
import { BagMenu } from './tabs';
import { readDataPanels } from '../ui/dataPanels';

function opened(options: { readonly tabs?: readonly string[]; readonly declared?: readonly Tab[] }): TabSpec[] {
  const specs: TabSpec[] = [];
  const menu = { scope: new Scope('menu'), isOpen: false, refresh: () => undefined, close: () => undefined,
    addTab: (spec: TabSpec) => { specs.push(spec); return () => undefined; }, addTabFragment: () => () => undefined };
  void new BagMenu(menu, { ...options, inventory: { slots: 4 }, progress: { rows: [{}] } } as unknown as ConstructorParameters<typeof BagMenu>[1]);
  return specs;
}

test('with no tab rows the manifest filter still holds', () => {
  expect(opened({}).map(spec => spec.id)).toEqual(['gear', 'inventory', 'achievements']);
  expect(opened({ tabs: ['pack'] }).map(spec => spec.id)).toEqual(['gear', 'inventory']);
});

test('tab rows choose the optional tabs and dress them', () => {
  const declared: Tab[] = [
    { kind: 'tab', id: 'tab.gear', panel: 'gear', order: 10 },
    { kind: 'tab', id: 'tab.pack', panel: 'pack', title: 'Satchel', icon: 'coin', order: 5 },
  ];
  const specs = opened({ tabs: ['pack', 'feats'], declared });
  expect(specs.map(spec => spec.id)).toEqual(['gear', 'inventory']);
  const pack = specs[1];
  expect([pack?.title, pack?.icon, pack?.order]).toEqual(['Satchel', 'coin', 5]);
  expect(typeof pack?.hint).toBe('string');
});

function shaped(declared: readonly Tab[]) {
  const live = new Map<string, TabSpec>(), actions = new Map<string, string>(), dresses: unknown[] = [];
  const menu = { scope: new Scope('menu'), isOpen: false, refresh: () => undefined, close: () => undefined,
    addTab: (spec: TabSpec) => { live.set(spec.id, spec); return () => { live.delete(spec.id); }; }, addTabFragment: () => () => undefined,
    dressMap: (look: unknown) => { dresses.push(look); return () => { dresses.splice(dresses.indexOf(look), 1); }; },
    addActionTab: (spec: { id: string; title: string }) => { actions.set(spec.id, spec.title); return () => { actions.delete(spec.id); }; } };
  const bag = new BagMenu(menu, { declared, inventory: { slots: 4 }, progress: { rows: [{}] } } as unknown as ConstructorParameters<typeof BagMenu>[1]);
  return { bag, live, actions, dresses };
}

test('a map row dresses the map; a journal row is a tab once an owner offers the book', () => {
  const { bag, actions, dresses } = shaped([
    { kind: 'tab', id: 'tab.map', panel: 'map', title: 'Chart', order: 50 },
    { kind: 'tab', id: 'tab.book', panel: 'journal', title: 'Book', order: 60 },
  ]);
  expect(dresses).toEqual([{ title: 'Chart', order: 50 }]);
  expect([...actions]).toEqual([]);
  const off = bag.offerPanel('journal', () => undefined);
  expect([...actions]).toEqual([['tab.book', 'Book']]);
  off();
  expect([...actions]).toEqual([]);
  expect(dresses).toHaveLength(1);
});

test('a shop row is refused by name: no engine owner draws a shop panel yet', () => {
  expect(() => shaped([{ kind: 'tab', id: 'tab.shop', panel: 'shop', order: 70 }])).toThrow('ui tab tab.shop: panel shop has no engine owner yet');
  const { bag } = shaped([]);
  expect(() => { bag.declare([{ kind: 'tab', id: 'tab.shop', panel: 'shop', order: 70 }], new Scope('stay')); }).toThrow('panel shop');
});

test('a grid stay\'s rows shape the bag while it lasts; the page\'s come back after', () => {
  const { bag, live } = shaped([{ kind: 'tab', id: 'tab.pack', panel: 'pack', order: 30 }]);
  expect([...live.keys()].sort()).toEqual(['gear', 'inventory']);
  const stay = new Scope('stay');
  bag.declare([{ kind: 'tab', id: 'tab.feats', panel: 'feats', title: 'Deeds', order: 5 }], stay);
  expect([...live.keys()].sort()).toEqual(['achievements', 'gear']);
  expect(live.get('achievements')?.title).toBe('Deeds');
  stay.dispose();
  expect([...live.keys()].sort()).toEqual(['gear', 'inventory']);
});

const FRAME = { frame: { tag: 'div', ref: 'root' }, lifetime: 'open' };
const product = (widgets: readonly unknown[], file?: unknown) => ({
  hasFile: (name: string) => name === 'quests/panels.json' && file !== undefined,
  file: () => Promise.resolve(new TextEncoder().encode(JSON.stringify(file ?? {}))),
  shardfile: { widgets: widgets as readonly UiWidget[] },
});

test('panel rows join the named panels; a name in both is refused', async () => {
  expect(Object.keys(await readDataPanels(product([{ kind: 'panel', id: 'count', panel: FRAME }])))).toEqual(['count']);
  expect(Object.keys(await readDataPanels(product([{ kind: 'panel', id: 'count', panel: FRAME }], { board: FRAME })))).toEqual(['board', 'count']);
  await expect(readDataPanels(product([{ kind: 'panel', id: 'board', panel: FRAME }], { board: FRAME }))).rejects.toThrow(/declared twice/u);
});

test('an open bag keeps its tab when an owner reshapes it', () => {
  const reopened: string[] = [];
  const menu = { scope: new Scope('menu'), isOpen: true, tab: 'gear', open: (tab: string) => { reopened.push(tab); }, refresh: () => undefined, close: () => undefined,
    addTab: () => () => undefined, addTabFragment: () => () => undefined, addActionTab: () => () => undefined };
  const bag = new BagMenu(menu, { declared: [{ kind: 'tab', id: 'tab.book', panel: 'journal', order: 60 }], inventory: { slots: 0 }, progress: { rows: [] } } as unknown as ConstructorParameters<typeof BagMenu>[1]);
  reopened.length = 0;
  bag.offerPanel('journal', () => undefined);
  expect(reopened).toEqual(['gear']);
});
