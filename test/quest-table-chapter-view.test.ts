import { expect, test } from 'vitest';
import { chapterViewParts, productChapterView, withTablePages } from '../src/shared/game/quest/tablePageParts';
import { serverDiscoveries } from '../src/server/game/quest/serverPlaces';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';

// HOST-AUDIT HA19 (lane nal-quests, format 0.118): a chapter view's three files (the view, its chapters' presentation,
// its carried prop) as quest table rows, and the view row's entry as the plan row's owners. Every read returns the very
// value its file held; a product that ships the files still reads them.
const VIEW = { npcs: {}, places: [{ id: 'camp', label: 'Camp', x: 4, z: 5, r: 6 }], program: { p: 1 }, view: { story: 'tulpar', carried: 'kokpar', signal: 'quest' } };
const STORY = { chapters: ['tulpar'] }, CARRIED = { quest: 'tulpar' }, ENTRY = { arena: 'arena', fight: 'fight', taming: 'riding' };
const SECTION = { quests: { chapterViews: [{ id: 'tulpar', view: VIEW, entry: ENTRY }], chapterStories: [{ id: 'tulpar', story: STORY }], carriedProps: [{ id: 'kokpar', carried: CARRIED }] } };
const FILES = { 'quests/content.json': { ...VIEW, view: { ...VIEW.view, story: 'quests/chapters.json', carried: 'quests/carried.json' } }, 'quests/chapters.json': STORY, 'quests/carried.json': CARRIED };
type Product = Pick<ShardFolder, 'section' | 'json' | 'has' | 'hasFile'>;
const product = (files: Record<string, unknown>, section?: unknown): Product => ({ section: () => section, has: (name: string) => name === 'quests/quests' && section !== undefined,
  hasFile: (name: string) => name in files, json: async <T>(name: string): Promise<T> => files[name] as T } as unknown as Product);

test('nal-quests: a chapter view reads its table rows as its files', async () => {
  const table = await chapterViewParts(product({}, SECTION), { table: 'tulpar' });
  const files = await chapterViewParts(product(FILES), { chapterView: 'quests/content.json', story: 'quests/chapters.json' });
  expect(table.story).toBe(STORY);
  expect(table.carried).toBe(CARRIED);
  expect(table.content).toBe(VIEW);
  expect(files).toEqual({ content: FILES['quests/content.json'], story: STORY, carried: CARRIED });
  await expect(chapterViewParts(product({}, SECTION), { table: 'other' })).rejects.toThrow(/chapterViews row other/u);
});

test('nal-quests: the server finds the view in the table where the content file stood', async () => {
  expect((await productChapterView(product({}, SECTION)))?.content).toBe(VIEW);
  expect((await productChapterView(product(FILES)))?.content).toBe(FILES['quests/content.json']);
  expect(await productChapterView(product({}, { quests: {} }))).toBeUndefined();
  expect(await serverDiscoveries(product({}, SECTION))).toEqual([{ id: 'camp', area: { id: 'camp', label: 'Camp', r: 6, x: 4, z: 5 } }]);
});

test('nal-quests: a view row\'s entry stands its plan row, which the plan may not name too', () => {
  const rows = withTablePages([], SECTION);
  expect(rows).toEqual([{ kind: 'quest.chapter-view', table: 'tulpar', ...ENTRY }]);
  const planned: ClientFeatureRow = { kind: 'quest.chapter-view', chapterView: 'c.json', story: 's.json', ...ENTRY };
  expect(() => withTablePages([planned], SECTION)).toThrow(/both its table entry and a plan row/u);
});
