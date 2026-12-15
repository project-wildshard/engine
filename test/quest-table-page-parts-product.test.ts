import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { tablePagePart, type QuestPagePartMember } from '../src/shared/game/quest/tablePageParts';

// HOST-AUDIT HA19 (lane ha19-3, format 0.117): a zone built with its quest page files in the quest table against the
// same zone built with the files: each table row the page names reads as the file it replaced, key for key, and the
// table build ships none of the files. It runs where both builds are named (WS_QUESTS_ON, WS_QUESTS_OFF, built
// folders); CI has no such build until one uploads.
const ON = process.env['WS_QUESTS_ON'], OFF = process.env['WS_QUESTS_OFF'];
const canon = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => item !== null && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
type Plan = { features: { kind: string; id?: string; file?: string; table?: string }[] };
type Page = { table?: Record<string, string>; files: Record<string, string>; pages: { file?: string; row?: string }[]; chapter: unknown };

test.skipIf(ON === undefined || OFF === undefined)('HA19 page parts: the table build reads each quest page file', async () => {
  const on = await loadHeadlessFolder(ON ?? ''), off = await loadHeadlessFolder(OFF ?? '');
  const json = async (name: string): Promise<unknown> => JSON.parse(new TextDecoder().decode(await off.file(name)));
  const table = on.section('quests/quests'), part = (member: QuestPagePartMember, id: string | undefined): unknown => tablePagePart(table, member, id ?? '');
  const plan = (folder: typeof on): Plan['features'][number] | undefined => (folder.section('client/plan') as unknown as Plan).features.find(row => row.kind === 'quest.composition');
  const onRow = plan(on), offRow = plan(off);
  expect(onRow?.file, 'the table build names no page file').toBeUndefined();
  const onPage = part('pages', onRow?.table) as Page, offPage = await json(offRow?.file ?? '') as Page;
  // the page rows differ only where they name a table row in place of a file (the kit, the board and the contracts
  // file are ha19's and ha19-2's table reads, proven by their own product tests)
  const { table: names = {}, files: onFiles, pages: onPages, kit: _k1, board: _b1, ...onRest } = onPage as Page & Record<string, unknown>;
  const { files: offFiles, pages: offPages, kit: _k2, board: _b2, ...offRest } = offPage as Page & Record<string, unknown>;
  expect(canon(onRest)).toBe(canon(offRest));
  for (const [key, member] of [['stall', 'stalls'], ['services', 'serviceActions'], ['director', 'directors'], ['story', 'stories']] as const) {
    const file = key === 'story' ? 'quests/story.json' : offFiles[key];
    expect(names[key], key).toBeDefined(); expect(onFiles[key], key).toBeUndefined();
    expect(canon(part(member, names[key])), key).toBe(canon(await json(file ?? '')));
    expect(on.hasFile(file ?? ''), `${key}: the table build ships no ${file}`).toBe(false);
  }
  expect(canon(Object.fromEntries(Object.entries(onFiles).filter(([key]) => !['stall', 'services', 'director', 'contracts'].includes(key)))))
    .toBe(canon(Object.fromEntries(Object.entries(offFiles).filter(([key]) => !['stall', 'services', 'director', 'contracts'].includes(key)))));
  expect(onPages.length).toBe(offPages.length);
  for (const [index, page] of offPages.entries()) {
    const { row, ...rest } = onPages[index] ?? {}, { file, ...offRest2 } = page;
    expect(canon(rest)).toBe(canon(offRest2));
    expect(canon(part('pageInteractions', row))).toBe(canon(await json(file ?? '')));
    expect(on.hasFile(file ?? '')).toBe(false);
  }
});
