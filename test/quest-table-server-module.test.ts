import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseNativeQuestComposition } from '@wildshard/format/nativeQuestComposition';
import { tableQuestHost, tableServer, tableServerChapter, withServerParts } from '../src/shared/game/quest/tableServer';
import { questSecret, tableQuestSecret } from '../src/server/game/quest/nativeSecret';
import { directorOutputKeys } from '../src/shared/game/shard/director';

// HOST-AUDIT HA19 (lane quest-wasm-2): the first zone's server owners, old rows against new. The fixture is that zone's
// composition rows as its off build ships them (`rows`), the frame its on build ships (`policy`), its quest table
// `servers` and `directors` rows and its director declaration, written by the zone repo's test/quest-wasm.test.ts
// (WS_QUEST_WASM_OUT). The table read hands the composition the same rows, so every owner (the reading roster, the
// contract board, the exchange, the lead walk, the chapter clock) installs and steps as it did; each part is load-bearing.
interface Fixture { rows: unknown; policy: Record<string, unknown>; servers: unknown[]; directors: unknown[]; declaration: unknown;
  section: { hosts: Record<string, unknown>[] }; members: string[]; stories: unknown[];
  views: { secret: { projection: string; mid: [number, number, number]; floorY: number } }; chapter: { program: unknown } }
const fixture = JSON.parse(readFileSync(new URL('fixtures/quest-wasm/zone-server.json', import.meta.url), 'utf8')) as Fixture;
const section = (servers: readonly unknown[]): unknown => ({ version: 1, quests: { servers, directors: fixture.directors } });
const served = (servers: readonly unknown[]): unknown => {
  const table = section(servers), parts = tableServer(table);
  const chapter = parts?.director === true ? tableServerChapter(table, directorOutputKeys(fixture.declaration)) : undefined;
  return parseNativeQuestComposition(withServerParts(fixture.policy, parts, chapter));
};

test('quest-wasm-2: the zone\'s server row gives the composition its old rows', () => {
  expect(served(fixture.servers)).toEqual(parseNativeQuestComposition(fixture.rows));
});

test('quest-wasm-2: each part of the zone\'s server row is load-bearing', () => {
  const [row] = fixture.servers as [Record<string, unknown>], old = parseNativeQuestComposition(fixture.rows);
  for (const part of ['reading', 'board', 'trade', 'lead', 'director']) {
    const { [part]: _dropped, ...rest } = row;
    let rows: unknown;
    try { rows = served([rest]); } catch (error) { rows = { refused: String(error) }; }
    expect(rows, part).not.toEqual(old);
  }
  // the policy alone, read as before, is the frame only
  expect(() => parseNativeQuestComposition(withServerParts(fixture.policy, undefined, undefined))).not.toThrow();
  expect(parseNativeQuestComposition(fixture.policy)).not.toEqual(old);
});

// HOST-AUDIT HA19 (lane quest-wasm-3): the frame and the secret on the same row. The fixture adds the zone's old
// `server/quest` section row, the quest table's members, its story rows and what the page's views and composition carry.
const whole = (servers: readonly unknown[]): unknown => ({ version: 1, quests: { ...Object.fromEntries(fixture.members.map(member => [member, [{ id: 'zone' }]])),
  servers, directors: fixture.directors, stories: fixture.stories } });

test('quest-wasm-3: the table stands the zone\'s old section row, its rows the server row\'s frame', () => {
  const [old] = fixture.section.hosts, table = whole(fixture.servers);
  expect(tableQuestHost(table)).toEqual({ ...old, rows: { section: 'quests/quests', path: ['quests', 'servers', '0', 'frame'] } });
  const [row] = fixture.servers as [{ frame: unknown }], parts = tableServer(table);
  const chapter = tableServerChapter(table, directorOutputKeys(fixture.declaration));
  expect(parseNativeQuestComposition(withServerParts(row.frame, parts, chapter))).toEqual(parseNativeQuestComposition(fixture.rows));
  expect(row.frame).toEqual(fixture.policy);
});

test('quest-wasm-3: the table\'s secret is the page views\' secret, its story the table\'s story row', () => {
  const { secret } = fixture.views, [story] = fixture.stories as [{ story: unknown }];
  const old = questSecret({ signal: secret.projection, at: secret.mid, floorY: secret.floorY, program: fixture.chapter.program, story: story.story });
  expect(tableQuestSecret(whole(fixture.servers))).toEqual(old);
  const [row] = fixture.servers as [Record<string, unknown>], { secret: _secret, ...bare } = row;
  expect(tableQuestSecret(whole([bare]))).toBeUndefined();
  expect(() => tableQuestSecret(whole([{ ...row, secret: { ...row['secret'] as object, story: 'other' } }]))).toThrow();
});
