// @vitest-environment happy-dom
// HOST-AUDIT HA19/HA28: a client-plan page's `ui/ui` panel with `source: quests` (no tab row) is a page of the Bag's Finds
// tab. The one-shard page installs it in ShardfileClient.play (installQuestBookPanels); a grid page builds no such client,
// so its owned home entered through the regional runtime drew no Finds tab at all (staging, v0.1.144: Map, Gear, Settings).
// The entered cell's declared HUD install now puts the quest book panels in the page's Bag, on the cell's own quest table.
import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { ShardContext } from '../shard/context';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { hasDeclaredHud } from '../shardfile/declaredHud';
import { enterDataCellHud } from './dataCellHud';
import type { RegionalRuntimePage } from './regionalRuntime';

const SLUG = 'quest-book-cell';
const panel = { kind: 'panel', id: 'cell.finds', source: 'quests',
  panel: { frame: { tag: 'div', cls: 'finds' }, body: [{ tag: 'b', text: 'Finds' }], lifetime: 'persistent' } };
// a native-runtime client-plan page: its quests are the runtime's, its HUD is one readout and the finds panel
const source = { ui: [], widgets: [{ kind: 'readout', id: 'hud.day', slot: 'status', value: { read: 'day' } }, panel],
  encounters: [], state: { shared: [], player: [] }, targets: { itemFields: [] }, sim: { scripts: [], bindings: [] },
  runtime: { binds: ['quests'] } } as unknown as Shardfile;
// the cell's own folder: its quest table holds the finds book
const table = { quests: [{ id: 'finds' }], collections: [{ id: 'shells', title: 'Shells', finds: ['s1'], rewards: [] }] };
const folder = { slug: SLUG, has: (name: string) => name === 'quests/quests', section: () => ({ quests: table }) } as unknown as ShardFolder;

test('an entered client-plan cell puts its quest book panel on the page Bag\'s Finds tab, gone when the stay ends', () => {
  expect(hasDeclaredHud(source)).toBe(true); // what gates the regional runtime's install
  const fragments: { tab: string; id: string; render: (host: HTMLElement) => void }[] = [];
  const context = { app: { addContentSystem: () => undefined, levelAdapters: { hud: { widget: () => () => undefined, relabel: () => () => undefined } } },
    manifest: { slug: 'home' }, progress: undefined,
    game: { bag: { tab: () => () => undefined, fragment: (tab: string, fragment: { id: string; render: (host: HTMLElement) => void }) => {
      const row = { tab, ...fragment }; fragments.push(row);
      return () => { fragments.splice(fragments.indexOf(row), 1); };
    } } } } as unknown as ShardContext;
  const page = { context, play: { menu: {}, weapons: { setEnabled: () => undefined } } } as unknown as Pick<RegionalRuntimePage, 'context' | 'play'>;
  const stay = new Scope('grid.quest-book.fixture');
  enterDataCellHud(source, page, stay, SLUG, () => true, undefined, folder);
  expect(fragments.map(row => [row.tab, row.id])).toEqual([['finds', 'cell.finds']]);
  const host = document.createElement('div');
  fragments[0]?.render(host);
  expect(host.textContent).toBe('Finds');
  stay.dispose();
  expect(fragments).toHaveLength(0);
});
