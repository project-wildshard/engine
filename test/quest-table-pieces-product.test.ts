import { expect, test } from 'vitest';
import { safeParse } from 'valibot';
import { parseQuestSpawnPage } from '@wildshard/format/questSteps';
import { QuestDataSchema } from '@wildshard/format/quests';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { tableQuestSpawn } from '../src/shared/game/quest/tableSpawns';
import { tableContracts } from '../src/shared/game/quest/tableContracts';
import { legacyServerQuest } from '../src/test/game/questChain';

// HOST-AUDIT HA19 (lane ha19, format 0.117): a zone built with its spawns and contract board in the quest table against
// the same zone built with its runtime and contracts files: the page hears the same spawns (less the puff look) and
// both the server composition and the page board read the same catalogue. It runs where both builds are named
// (WS_QUESTS_ON, WS_QUESTS_OFF, built folders); CI has no such build until one uploads.
const ON = process.env['WS_QUESTS_ON'], OFF = process.env['WS_QUESTS_OFF'];
type Feature = { kind: string; spawn?: string; source?: string };
const canon = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => item !== null && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);

test.skipIf(ON === undefined || OFF === undefined)('HA19 spawns and contracts: the table build reads the files\' rows', async () => {
  const on = await loadHeadlessFolder(ON ?? ''), off = await loadHeadlessFolder(OFF ?? '');
  const json = async (folder: typeof on, file: string): Promise<Record<string, unknown>> => JSON.parse(new TextDecoder().decode(await folder.file(file))) as Record<string, unknown>;
  expect(on.hasFile('quests/contracts.json'), 'the table build ships no contracts file').toBe(false);
  expect(safeParse(QuestDataSchema, (on.section('quests/quests') as { quests: unknown }).quests).issues).toBeUndefined();
  const spawnRow = (on.section('client/plan') as { features: Feature[] }).features.find(row => row.kind === 'quest.spawns');
  expect(spawnRow?.source).toBeUndefined();
  const { puffs: _puffs, ...heard } = parseQuestSpawnPage((await json(off, 'quests/runtime.json'))['spawns']);
  expect(canon(tableQuestSpawn(on.section('quests/quests'), spawnRow?.spawn ?? ''))).toBe(canon(heard));
  expect(canon(tableContracts(on.section('quests/quests')))).toBe(canon(await json(off, 'quests/contracts.json')));
  const host = (legacyServerQuest(on)?.hosts as readonly { host: string; contracts?: unknown }[] | undefined)?.find(row => row.host === 'quest.composition');
  expect(host?.contracts).toEqual({ section: 'quests/quests', path: ['quests', 'contracts', '0'] });
});
