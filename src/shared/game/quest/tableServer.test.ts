import { expect, test } from 'vitest';
import { serverChapterDirector, tableServer, withServerParts } from './tableServer';

// HOST-AUDIT HA19 (lane quest-wasm-2, 0.118): the server owners' rows read from the quest table's `servers` row, in place
// of the composition rows file's; a stand-in zone, no zone words
const SERVER = { id: 'zone', reading: { primary: 'keeper', delay: 0.4 }, board: { finish: 'cloak', claims: 3, ids: ['cloak'] },
  trade: { pack: 'pack', finish: 'cloak', speaker: 'trader' }, lead: { step: 'walk', target: 'guide' }, director: true };
const section = (servers?: readonly unknown[]): unknown => ({ version: 1, quests: { flags: [], dialogue: [], triggers: [], quests: [], ...servers === undefined ? {} : { servers } } });
const PAGE = { version: 1, quest: 'zone', observations: {}, actions: {
  dawn: [{ kind: 'flag', flag: 'dawn' }, { kind: 'phase', phase: 'day' }, { kind: 'toast', text: 'Dawn' }], quiet: [{ kind: 'toast', text: 'Hush' }],
  input: [{ kind: 'flag', flag: 'asked' }] } };

test('quest-wasm-2: a table with no server row lends no parts', () => {
  expect(tableServer(section())).toBeUndefined();
  expect(tableServer(undefined)).toBeUndefined();
});

test('quest-wasm-2: the server row\'s parts join the composition rows, and a part both declare refuses by name', () => {
  const parts = tableServer(section([SERVER]));
  expect(parts).toEqual({ reading: SERVER.reading, board: SERVER.board, trade: SERVER.trade, lead: SERVER.lead, director: true });
  const rows = { step: 'quest', cable: 'cable' }, chapter = { version: 1 };
  expect(withServerParts(rows, parts, chapter)).toEqual({ ...rows, reading: SERVER.reading, board: SERVER.board, trade: SERVER.trade, lead: SERVER.lead, chapter });
  expect(() => withServerParts({ ...rows, board: SERVER.board }, parts, chapter)).toThrow(/board/u);
  expect(() => withServerParts({ ...rows, chapter }, parts, chapter)).toThrow(/chapter/u);
  expect(() => withServerParts(rows, parts, undefined)).toThrow(/director/u);
  expect(withServerParts(rows, undefined, undefined)).toBe(rows);
});

test('quest-wasm-2: the server\'s director is the page\'s, kept to its output events\' flag and phase effects', () => {
  expect(serverChapterDirector(PAGE, ['dawn', 'quiet', 'noon'])).toEqual({ ...PAGE, actions: {
    dawn: [{ kind: 'flag', flag: 'dawn' }, { kind: 'phase', phase: 'day' }], quiet: [], noon: [] } });
});
