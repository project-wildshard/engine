// @vitest-environment happy-dom
// HOST-AUDIT HA19/HA28: a `ui/ui` panel with `source: quests` (no tab row) is a page of the Bag's Finds tab. d8b1032a7 put
// it in the grid's Bag through `enterDataCellHud`, but only where a regional home is a declared client page
// (`hasDeclaredClientPage`: `runtime` null). Nalati is a compiled client-plan runtime (`runtime.kind: 'client-plan'`), so on
// staging r20 (v0.1.145, panels on) its grid home drew Map and Gear and no Finds tab, as r17 had on v0.1.144. Both grid
// entries now put the panels in: a regional home whatever owns its page, and a live session's plain data cell, whose
// stay never had the cell's folder to read the quest table from.
import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { ShardContext } from '../shard/context';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { enterRegionalPageHud } from './dataCellHud';
import { LiveGridSession } from './liveSession';
import type { RegionalRuntimePage } from './regionalRuntime';
import { publishBoundQuest } from '../../../shared/game/quest/boundState';
import type { QuestState } from '@wildshard/engine/quest/core';

const SLUG = 'quest-book-home';
const panel = { kind: 'panel', id: 'home.finds', source: 'quests',
  panel: { frame: { tag: 'div', cls: 'finds' }, lifetime: 'persistent',
    body: [{ tag: 'b', text: 'Finds' }, { repeat: { source: 'collections', as: 'c' }, tag: 'i', text: { read: 'c.found' } }] } };
const rows = { ui: [], widgets: [{ kind: 'readout', id: 'hud.day', slot: 'status', value: { read: 'day' } }, panel],
  encounters: [], state: { shared: [], player: [] }, targets: { itemFields: [] }, sim: { scripts: [], bindings: [] } };
// Nalati's shape: a compiled client-plan runtime that binds its quests, with no declared quest host page
const runtimeHome = { ...rows, runtime: { kind: 'client-plan', binds: ['quests'] } } as unknown as Shardfile;
// a plain data cell: no runtime, no client page
const dataCell = { ...rows, runtime: null } as unknown as Shardfile;
// the home's own folder: its quest table holds the finds book
const table = { quests: [{ id: 'finds' }], collections: [{ id: 'shells', title: 'Shells', finds: ['s1', 's2'], rewards: [] }] };
/** The finds quest as a runtime's plan binds it (`bindPageQuest`), holding the first find. */
const found = { def: { id: 'finds' }, flags: { has: (flag: string): boolean => flag === 's1' }, isComplete: false } as unknown as QuestState;
const folder = { slug: SLUG, has: (name: string) => name === 'quests/quests', section: () => ({ quests: table }) } as unknown as ShardFolder;

/** The page's Bag, recording the fragments put in it. */
function fakePage(): { page: Pick<RegionalRuntimePage, 'context' | 'play'>; fragments: { tab: string; id: string; render: (host: HTMLElement) => void }[] } {
  const fragments: { tab: string; id: string; render: (host: HTMLElement) => void }[] = [];
  const context = { app: { addContentSystem: () => undefined, levelAdapters: { hud: { widget: () => () => undefined, relabel: () => () => undefined } } },
    manifest: { slug: 'page' }, progress: undefined,
    game: { bag: { tab: () => () => undefined, fragment: (tab: string, fragment: { id: string; render: (host: HTMLElement) => void }) => {
      const row = { tab, ...fragment }; fragments.push(row);
      return () => { fragments.splice(fragments.indexOf(row), 1); };
    } } } } as unknown as ShardContext;
  return { fragments, page: { context, play: { menu: {}, weapons: { setEnabled: () => undefined } } } as unknown as Pick<RegionalRuntimePage, 'context' | 'play'> };
}
const drawn = (fragments: readonly { render: (host: HTMLElement) => void }[]): string => {
  const host = document.createElement('div');
  for (const row of fragments) row.render(host);
  return host.textContent ?? '';
};

test('a regional home whose page is a compiled client-plan runtime puts its quest book panel on the Bag\'s Finds tab', () => {
  const { page, fragments } = fakePage(), entered = new Scope('grid.quest-book.entered'), stay = entered.child('grid.quest-book.runtime-home');
  publishBoundQuest(entered, found); // the plan's quest, bound on the entered context, as its Finds counts read it
  enterRegionalPageHud(runtimeHome, page, stay, SLUG, undefined, folder, entered);
  expect(fragments.map(row => [row.tab, row.id])).toEqual([['finds', 'home.finds']]);
  expect(drawn(fragments)).toBe('Finds1');
  stay.dispose();
  expect(fragments).toHaveLength(0);
  entered.dispose();
});

test('a regional home with no quest panel puts nothing in the Bag', () => {
  const { page, fragments } = fakePage(), stay = new Scope('grid.quest-book.runtime-home-bare');
  enterRegionalPageHud({ ...runtimeHome, widgets: [] }, page, stay, SLUG, undefined, folder, stay);
  expect(fragments).toEqual([]);
  stay.dispose();
});

test('a live session\'s data cell stay puts its quest book panel on the Bag\'s Finds tab, gone when the feet leave', () => {
  const { page, fragments } = fakePage(), scope = new Scope('grid.quest-book.live');
  const value: unknown = Object.create(LiveGridSession.prototype);
  if (!(value instanceof LiveGridSession)) throw new Error('Missing live session prototype');
  const none = { quests: null, facts: null, completion: null, declaredAudio: null, plumbing: null, loot: null, compendium: null, play: null, plan: null, climate: null };
  Reflect.set(value, 'regions', new Map([[SLUG, { ...none, hud: dataCell, hudAssets: undefined, hudProduct: () => folder }]]));
  Reflect.set(value, 'page', { runtimePage: () => page });
  Reflect.set(value, 'ports', { scope });
  Reflect.set(value, 'dataStays', new Map());
  Reflect.set(value, 'wire', null);
  const call = (name: string, ...args: unknown[]): void => {
    const method: unknown = Reflect.get(LiveGridSession.prototype, name);
    if (typeof method !== 'function') throw new Error(`Missing ${name}`);
    Reflect.apply(method, value, args);
  };
  call('enterDataPlay', SLUG);
  expect(fragments.map(row => [row.tab, row.id])).toEqual([['finds', 'home.finds']]);
  expect(drawn(fragments)).toBe('Finds0'); // a data cell's quests are its declared ones; none installed in this fixture
  call('leaveDataStays');
  expect(fragments).toHaveLength(0);
  scope.dispose();
});
