import { expect, test } from 'vitest';
import { tableQuestHost, tableServer, withServerParts } from './tableServer';

// HOST-AUDIT HA19 (lane quest-wasm-3, format 0.118): the quest table's `servers` row carries the composition's frame, so
// the engine stands the quest family's host from the table, with no `server/quest` section and no rows file.
const FRAME = { step: 'q', cable: 'c', eye: 1, counts: 'all', phases: ['commands'], saved: { names: {}, snapshot: [], restore: [], optional: [] },
  transitions: { ids: [], rowLimit: 1, flagLimit: 1, touch: 'direct', pickup: 'walk-in' } };
const at = (...path: string[]): unknown => ({ section: 'quests/quests', path: ['quests', ...path] });
const table = (server: Record<string, unknown>, rows: readonly string[]): unknown =>
  ({ version: 1, quests: { servers: [{ id: 'zone', ...server }], ...Object.fromEntries(rows.map(key => [key, [{ id: 'zone' }]])) } });

test('quest-wasm-3: no frame, no host; the table names only the rows it has', () => {
  expect(tableQuestHost(table({}, ['spots']))).toBeUndefined();
  expect(tableQuestHost(undefined)).toBeUndefined();
  expect(tableQuestHost(table({ frame: FRAME }, []))).toEqual({ host: 'quest.composition', rows: at('servers', '0', 'frame'),
    counters: { file: 'quests/achievements.json' } });
});

test('quest-wasm-3: each table row the composition reads is named, the trader barters, the director runs', () => {
  const host = tableQuestHost(table({ frame: FRAME, trade: { pack: 'p', finish: 'f', speaker: 's' }, board: { finish: 'f', claims: 1, ids: ['f'] }, director: true },
    ['spots', 'interactions', 'stepRules', 'deaths', 'readings', 'leads', 'contracts']));
  expect(host).toEqual({ host: 'quest.composition', rows: at('servers', '0', 'frame'), spots: at('spots'), placed: true,
    counters: { file: 'quests/achievements.json' }, table: at('interactions', '0'), steps: at('stepRules', '0'), deaths: at('deaths', '0'),
    readings: at('readings', '0'), lead: at('leads', '0'), contracts: at('contracts', '0'), barter: true, director: true });
});

test('quest-wasm-3: the frame is the rows, never joined as an owner', () => {
  const parts = tableServer(table({ frame: FRAME, reading: { primary: 'p', delay: 1 } }, []));
  expect(withServerParts(FRAME, parts, undefined)).toEqual({ ...FRAME, reading: { primary: 'p', delay: 1 } });
});
