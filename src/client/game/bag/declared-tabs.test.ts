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
