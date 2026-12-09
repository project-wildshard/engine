// @vitest-environment happy-dom
// HOST-AUDIT HA28: a shard's tab rows dress the MAP tab and add action tabs; a tab glyph naming a declared atlas cell
// draws again when its atlas arrives.
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { Scope } from '../../../shared/engine/app/scope';
import { withOwner } from '../../../shared/engine/app/ownership';
import { legacyDouble } from '../../../test/engine/FakeGame';
import { GameMenu } from './Menu';
import type { FullMap } from './Map';
import { registerIconAtlas } from './icons';
import { bindFlatTerrain } from '../../../test/engine/terrain';
import { installAssetTables } from '../../../shared/engine/boot/tables';

const tableSlot = Symbol.for('engine.asset-tables');
const previousTables = Object.getOwnPropertyDescriptor(globalThis, tableSlot);
beforeAll(() => { installAssetTables({ bytes: {}, versions: {}, music: {}, sfx: {}, packs: {} }); });
afterAll(() => {
  if (previousTables === undefined) Reflect.deleteProperty(globalThis, tableSlot);
  else Object.defineProperty(globalThis, tableSlot, previousTables);
});
const owners: Scope[] = [];
afterEach(() => { for (const owner of owners.splice(0)) owner.dispose(); vi.restoreAllMocks(); });

function menuOf(): GameMenu {
  const owner = new Scope('declared-tabs'); owners.push(owner);
  owner.onDispose(bindFlatTerrain());
  const map = legacyDouble<FullMap>({ mount: () => undefined, setZoom: () => undefined, fit: () => undefined, show: () => undefined, hide: () => undefined, hasRoom: false, stops: [{ label: 1, zoom: 1 }], quest: null, zoom: 1 });
  return withOwner(owner, () => new GameMenu({ fullMap: map, settings: () => ({ weapons: new Set(), melee: false, tracers: false, huntersEye: false }) }));
}
const order = (menu: GameMenu): string[] => [...menu.root.querySelectorAll<HTMLElement>('.ws-gmenu-tabs > button')]
  .map(button => button.dataset['tab'] ?? `action:${button.dataset['action'] ?? ''}`);

test('a map row retitles and moves the MAP tab; its end puts it back', () => {
  const menu = menuOf();
  menu.addTab({ id: 'gear', title: 'GEAR', icon: 'pack', order: 10 });
  menu.addTab({ id: 'inventory', title: 'PACK', icon: 'pack', order: 30 });
  // an unordered map stays first, even ahead of a tab of a negative order
  const early = menu.addTab({ id: 'early', title: 'EARLY', icon: 'pack', order: -5 });
  expect(order(menu).slice(0, 4)).toEqual(['map', 'early', 'gear', 'inventory']);
  early();
  expect(order(menu).slice(0, 3)).toEqual(['map', 'gear', 'inventory']);
  const undress = menu.dressMap({ title: 'Chart', order: 20 });
  expect(order(menu).slice(0, 3)).toEqual(['gear', 'map', 'inventory']);
  expect(menu.root.querySelector('[data-tab="map"] .ws-gmenu-tword')?.textContent).toBe('Chart');
  undress();
  expect(order(menu).slice(0, 3)).toEqual(['map', 'gear', 'inventory']);
  expect(menu.root.querySelector('[data-tab="map"] .ws-gmenu-tword')?.textContent).not.toBe('Chart');
});

test('an action tab takes its place and runs its owner', () => {
  const menu = menuOf(), run = vi.fn();
  menu.addTab({ id: 'gear', title: 'GEAR', icon: 'pack', order: 10 });
  const off = menu.addActionTab({ id: 'tab.journal', title: 'Book', icon: 'book', order: 15 }, () => { run(); });
  expect(order(menu).slice(0, 3)).toEqual(['map', 'gear', 'action:tab.journal']);
  menu.open('gear');
  const button = menu.root.querySelector<HTMLElement>('[data-action="tab.journal"]');
  expect(button?.hidden).toBe(false);
  button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(run).toHaveBeenCalledTimes(1);
  expect(menu.isOpen).toBe(true);
  off();
  expect(menu.root.querySelector('[data-action="tab.journal"]')).toBeNull();
});

test('a glyph naming an atlas cell draws again when its atlas arrives', () => {
  const menu = menuOf();
  menu.addTab({ id: 'gear', title: 'GEAR', icon: 'look:gear', order: 10 });
  const glyph = (): string => menu.root.querySelector('[data-tab="gear"] .ws-gmenu-ticon')?.innerHTML ?? '';
  expect(glyph()).not.toContain('<image');
  const off = registerIconAtlas('look', { image: 'data:image/svg+xml,x', width: 64, height: 64, size: 32, cells: { gear: [1, 0] } });
  expect(glyph()).toContain('<image');
  off();
  expect(glyph()).not.toContain('<image');
});
