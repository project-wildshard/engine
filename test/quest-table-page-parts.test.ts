import { expect, test } from 'vitest';
import { pagePartOrFile, questCompositionRows, tablePagePart } from '../src/shared/game/quest/tablePageParts';
import { serverDiscoveries } from '../src/server/game/quest/serverPlaces';

// HOST-AUDIT HA19 (lane ha19-3, format 0.117): a quest page's named files as quest table rows. Each read returns the
// part the file held, the very value, so every reader parses it as it parsed the file; a missing row refuses by name.
const STALL = { name: 'Stall', reopen: true }, ACTIONS = { version: 1, actions: [] }, DIRECTOR = { quest: 'q' }, STORY = { quest: { id: 'q' } };
const PAGE = { actions: [], bindings: { calls: [], prompts: [] } }, ROWS = { id: 'gate.page', places: [{ id: 'gate', label: 'Gate', x: 1, z: 2, r: 3 }] };
const SECTION = { quests: { stalls: [{ id: 'q', stall: STALL }], serviceActions: [{ id: 'q', actions: ACTIONS }], directors: [{ id: 'q', director: DIRECTOR }],
  stories: [{ id: 'q', story: STORY }], pageInteractions: [{ id: 'gate', page: PAGE }, { id: 'lamps', page: { ...PAGE } }], pages: [{ id: 'gate.page', rows: ROWS }] } };
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
const product = (files: Record<string, unknown> = {}): Pick<ShardFolder, 'section' | 'json' | 'has' | 'hasFile'> => ({ section: () => SECTION, has: () => true, hasFile: (name: string) => name in files,
  json: async <T>(name: string): Promise<T> => files[name] as T } as unknown as Pick<ShardFolder, 'section' | 'json' | 'has' | 'hasFile'>);

test('HA19 page parts: each table row reads as the file\'s rows', () => {
  expect(tablePagePart(SECTION, 'stalls', 'q')).toBe(STALL);
  expect(tablePagePart(SECTION, 'serviceActions', 'q')).toBe(ACTIONS);
  expect(tablePagePart(SECTION, 'directors', 'q')).toBe(DIRECTOR);
  expect(tablePagePart(SECTION, 'stories', 'q')).toBe(STORY);
  expect(tablePagePart(SECTION, 'pageInteractions', 'gate')).toBe(PAGE);
  expect(tablePagePart(SECTION, 'pages', 'gate.page')).toBe(ROWS);
  expect(() => tablePagePart(SECTION, 'stories', 'other')).toThrow(/stories row other/u);
  expect(() => tablePagePart({ quests: {} }, 'stalls', 'q')).toThrow(/stalls/u);
});

test('HA19 page parts: a file stays the file, a table row is read only when named', async () => {
  const files = { 'quests/lanterns.json': { file: true } };
  expect(await pagePartOrFile(product(files), 'pageInteractions', 'quests/lanterns.json', undefined)).toEqual({ file: true });
  expect(await pagePartOrFile(product(files), 'pageInteractions', undefined, 'lamps')).toEqual(PAGE);
  await expect(pagePartOrFile(product(files), 'pageInteractions', undefined, undefined)).rejects.toThrow(/neither/u);
  expect(await questCompositionRows(product(), { table: 'gate.page' })).toBe(ROWS);
});

test('HA19 page parts: the server\'s places read the table page where its file stood', async () => {
  expect(await serverDiscoveries(product())).toEqual([{ id: 'gate', area: { id: 'gate', label: 'Gate', r: 3, x: 1, z: 2 } }]);
  const file = { 'quests/page-composition.json': { places: [{ id: 'file', label: 'File', x: 0, z: 0, r: 1 }] } };
  expect((await serverDiscoveries(product(file))).map(row => row.id)).toEqual(['file']);
});
