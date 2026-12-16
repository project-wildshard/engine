import { expect, test } from 'vitest';
import { pageEntryAdmitted, pagePartOrFile, tablePagePart } from '../src/shared/game/quest/tablePageParts';
import { startQuestPageReads } from '../src/shared/game/quest/pageReads';
import { tableInteractionsRead } from '../src/shared/game/quest/tableRuntime';
import { serverDiscoveries } from '../src/server/game/quest/serverPlaces';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

// HOST-AUDIT HA19 (lane dw-quests, format 0.118): the rest of a quest page's named files as quest table rows (the
// interaction source, the discovery list, the hints). Each read returns the very value the file held; a page that names
// a file still reads the file.
const SOURCE = { constants: { interact: { rows: [] }, interactSpots: [{ id: 'chest' }] } }, DISCOVERY = { places: [{ id: 'cove', label: 'Cove', x: 4, z: 5, r: 6 }], glassCount: 3 };
const HINTS = { hints: [], system: 'hints' }, TRADER = { actions: [], bindings: { calls: [], prompts: [] } };
const SECTION = { quests: { interactionSources: [{ id: 'q', source: SOURCE }], discoveries: [{ id: 'q', discovery: DISCOVERY }], hintSets: [{ id: 'q', hints: HINTS }],
  stalls: [{ id: 'q', stall: { name: 'Stall' } }], pageInteractions: [{ id: 'trader', page: TRADER }] } };
type Product = Pick<ShardFolder, 'section' | 'json' | 'file' | 'has' | 'hasFile'>;
const product = (files: Record<string, unknown> = {}): Product => ({ section: () => SECTION, has: () => true, hasFile: (name: string) => name in files,
  json: async <T>(name: string): Promise<T> => files[name] as T, file: async (name: string) => new TextEncoder().encode(JSON.stringify(files[name])) } as unknown as Product);

test('dw-quests page sources: each table row reads as the file\'s rows', async () => {
  expect(tablePagePart(SECTION, 'interactionSources', 'q')).toBe(SOURCE);
  expect(tablePagePart(SECTION, 'discoveries', 'q')).toBe(DISCOVERY);
  expect(tablePagePart(SECTION, 'hintSets', 'q')).toBe(HINTS);
  expect(await pagePartOrFile(product(), 'pageInteractions', undefined, 'trader')).toBe(TRADER);
  expect(await pagePartOrFile(product({ 'quests/hints.json': { file: true } }), 'hintSets', 'quests/hints.json', undefined)).toEqual({ file: true });
});

test('dw-quests page sources: the page reads take the table rows where the files stood', async () => {
  const table = startQuestPageReads(product(), {}, undefined, { discovery: 'q', assembly: 'q' });
  expect(await table.discovery()).toBe(DISCOVERY);
  expect(await table.assembly()).toBe(SOURCE.constants);
  const files = startQuestPageReads(product({ 'quests/discovery.json': { places: [] }, 'quests/interaction-source.json': { constants: { interact: 1 } } }),
    { discovery: 'quests/discovery.json', assembly: 'quests/interaction-source.json' });
  expect(await files.discovery()).toEqual({ places: [] });
  expect(await files.assembly()).toEqual({ interact: 1 });
  const none = startQuestPageReads(product(), {});
  expect(await none.discovery()).toBeNull();
  expect(await none.assembly()).toBeNull();
});

test('dw-quests page sources: the server\'s places read the table discovery where its file stood', async () => {
  expect(await serverDiscoveries(product())).toEqual([{ id: 'cove', area: { id: 'cove', label: 'Cove', r: 6, x: 4, z: 5 } }]);
  const file = { 'quests/discovery.json': { places: [{ id: 'file', label: 'File', x: 0, z: 0, r: 1 }] } };
  expect((await serverDiscoveries(product(file))).map(row => row.id)).toEqual(['file']);
});

test('dw-quests page sources: only a read of the table\'s interactions row is the interactables kit', () => {
  expect(tableInteractionsRead({ section: 'quests/quests', path: ['quests', 'interactions', '0'] })).toBe(true);
  expect(tableInteractionsRead({ section: 'quests/quests', path: ['quests', 'interactionSources', '0', 'source', 'constants', 'interact'] })).toBe(false);
  expect(tableInteractionsRead({ file: 'quests/interaction-source.json', path: ['constants', 'interact'] })).toBe(false);
});

test('dw-quests page sources: an entry row is admitted by its file or by the quest table it names', () => {
  const files = product({ 'quests/page-composition.json': {} });
  expect(pageEntryAdmitted(files, { file: 'quests/page-composition.json' })).toBe(true);
  expect(pageEntryAdmitted(files, { file: 'quests/other.json' })).toBe(false);
  expect(pageEntryAdmitted(files, { table: 'isle.page' })).toBe(true);
  expect(pageEntryAdmitted({ ...files, has: () => false }, { table: 'isle.page' })).toBe(false);
  expect(pageEntryAdmitted(files, {})).toBe(false);
  expect(pageEntryAdmitted(files, { file: 'quests/page-composition.json', table: 'isle.page' })).toBe(false);
});
