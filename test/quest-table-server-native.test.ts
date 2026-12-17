import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { tableQuestHost, tableQuestHosts } from '../src/shared/game/quest/tableServer';
import { withTablePages } from '../src/shared/game/quest/tablePageParts';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';

// HOST-AUDIT HA19 (lane dw-quests-2, format 0.118): a zone whose `server/quest` section stood a reward chapter, kill steps
// and a composition with its own spots, props and switches ships none of it: the quest table's `servers` row carries the
// frame, the spot table, the props and the kill steps, and the engine derives the section's very rows from it. The
// fixture is the zone's own (its test writes it with `WS_DW_QUESTS_OUT`): the section its `quests` switch wrote, the four
// files' values off, and the table's rows on.
type Json = Readonly<Record<string, unknown>>;
type Read = { readonly file?: string; readonly section?: string; readonly path?: readonly string[] };
interface Fixture { readonly section: { readonly hosts: readonly Json[] }; readonly files: Json; readonly quests: Json;
  readonly plan: { readonly off: readonly ClientFeatureRow[]; readonly on: readonly ClientFeatureRow[] } }
const fixture = JSON.parse(readFileSync(new URL('fixtures/quest-server/zone-native.json', import.meta.url), 'utf8')) as Fixture;
const section = { version: 1, quests: fixture.quests };
const serverAt = (part: string): Read => ({ section: 'quests/quests', path: ['quests', 'servers', '0', part] });
/** Where each of the section's server files now stands on the table. */
const MOVED: Readonly<Record<string, Read>> = { 'server/quest-policy.json': serverAt('frame'), 'server/quest-spots.json': serverAt('spots'),
  'server/quest-props.json': serverAt('props'), 'server/kill-steps.json': serverAt('kills') };
const resolve = (read: Read): unknown => (read.path ?? []).reduce<unknown>((value, key) => (value as Json | undefined)?.[key], section);
const isRead = (value: unknown): value is Read => typeof value === 'object' && value !== null && ('file' in value || 'section' in value);

test('dw-quests-2: the derived rows are the section\'s, each file read now the table row that holds its value', () => {
  const moved = fixture.section.hosts.map(host => Object.fromEntries(Object.entries(host).map(([key, value]) =>
    [key, isRead(value) && value.file !== undefined && MOVED[value.file] !== undefined ? MOVED[value.file] : value])));
  expect(tableQuestHosts(section)).toEqual(moved);
  for (const [file, read] of Object.entries(MOVED)) expect(resolve(read), file).toEqual(fixture.files[file]);
  // the rows the section read from the table already read the same values
  for (const host of moved) for (const value of Object.values(host)) if (isRead(value) && value.section !== undefined) expect(resolve(value)).toBeDefined();
  // no file but the registered counters file is left
  const files = moved.flatMap(host => Object.values(host).filter(isRead).flatMap(read => read.file === undefined ? [] : [read.file]));
  expect([...new Set(files)]).toEqual(['quests/achievements.json']);
});

test('dw-quests-2: the composition row is still the one host a frame alone stands', () => {
  const [composition] = tableQuestHosts(section)?.filter(host => host['host'] === 'quest.composition') ?? [];
  expect(tableQuestHost(section)).toEqual(composition);
  const { kills: _kills, ...server } = (fixture.quests['servers'] as readonly Json[])[0] ?? {};
  const { reward: _reward, ...frame } = server['frame'] as Json;
  const bare = { version: 1, quests: { servers: [{ ...server, frame }] } };
  expect(tableQuestHosts(bare)?.map(host => host['host'])).toEqual(['quest.composition']);
});

test('dw-quests-2: the page row\'s entry is the composition plan row the plan no longer names', () => {
  const off = (fixture.plan.off as readonly Json[]).find(row => row['kind'] === 'quest.composition') as Json & { readonly figures: Json };
  const { file: _file, figures: { file: _figures, ...figures }, ...rest } = off;
  // HOST-AUDIT HA19 (lane dw-quest-rows, D30): and the continuation, world and reference rows the frozen on plan still
  // names are the entry's too (Driftwood's `entries` build): the plan keeps none, the entry stands each as it was
  const KINDS = ['quest.continuation', 'quest.world', 'quest.reference'];
  const kept = (fixture.plan.on as readonly Json[]).filter(row => !KINDS.includes(row['kind'] as string)) as unknown as typeof fixture.plan.on;
  const world = (fixture.plan.on as readonly Json[]).find(row => row['kind'] === 'quest.world') as Json;
  const { kind: _kind, table: _table, ...worldEntry } = world;
  const pages = (fixture.quests['pages'] as readonly Json[]).map(page => ({ ...page, entry: { ...page['entry'] as Json, continuation: true, world: worldEntry, referenceOwner: true } }));
  const entered = { ...section, quests: { ...fixture.quests, pages } };
  expect(withTablePages(kept, entered)).toEqual([...kept, { ...rest, table: rest['id'], figures },
    ...KINDS.map(kind => (fixture.plan.on as readonly Json[]).find(row => row['kind'] === kind))]);
  expect(() => withTablePages(fixture.plan.on, section)).toThrow(/not a plan row/);
});
