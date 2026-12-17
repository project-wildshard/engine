import { expect, test } from 'vitest';
import * as v from 'valibot';
import { QuestRuntimeDocumentSchema } from '@wildshard/format/questRuntime';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { tableDeaths, tableKit, tableLead, tableLeadWalk, tableReadings, tableStepRules } from '../src/shared/game/quest/tableRuntime';
import { legacyServerQuest } from '../src/test/game/questChain';

// HOST-AUDIT HA19 (lane ha19-2, format 0.117): a zone built with its runtime parts in the quest table against the same
// zone built with its runtime document: the server composition and the page read the same step rules, deaths,
// readings, lead and interactables, key for key. It runs where both builds are named (WS_QUESTS_ON, WS_QUESTS_OFF,
// built folders); CI has no such build until one uploads.
const ON = process.env['WS_QUESTS_ON'], OFF = process.env['WS_QUESTS_OFF'];
type Read = { section: string; path: string[] };
const canon = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => item !== null && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
const at = (section: unknown, path: readonly string[]): unknown => path.reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], section);

test.skipIf(ON === undefined || OFF === undefined)('HA19 runtime parts: the table build reads the runtime document\'s parts', async () => {
  const on = await loadHeadlessFolder(ON ?? ''), off = await loadHeadlessFolder(OFF ?? '');
  const doc = v.parse(QuestRuntimeDocumentSchema, JSON.parse(new TextDecoder().decode(await off.file('quests/runtime.json'))));
  expect(on.hasFile('quests/runtime.json'), 'the table build ships no runtime document').toBe(false);
  const table = on.section('quests/quests');
  const host = legacyServerQuest(on)?.hosts.find(row => row['host'] === 'quest.composition') ?? {};
  expect(host['document']).toBeUndefined();
  const read = (name: string): unknown => { const ref = host[name] as Read; expect(ref.section).toBe('quests/quests'); return at(table, ref.path); };
  expect(canon(tableStepRules(read('steps')))).toBe(canon(doc.steps));
  expect(canon(tableDeaths(read('deaths')))).toBe(canon(doc.deaths));
  expect(canon(tableReadings(read('readings')))).toBe(canon(doc.readings));
  expect(canon(tableLeadWalk(read('lead')))).toBe(canon(doc.lead));
  expect(canon(tableKit(table))).toBe(canon(doc.table));
  expect(canon(tableLead(table).page)).toBe(canon(doc.leadPage));
});
