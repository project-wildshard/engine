import { expect, test } from 'vitest';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import { withTablePages } from '../src/shared/game/quest/tablePageParts';

// HOST-AUDIT HA19 (lane quest-page, format 0.118): a quest table page row that carries its `entry` installs as the
// page's composition and its spawns with no `quest.composition` or `quest.spawns` plan row. The rows it stands for are
// the very rows the plan held, so every installer, loan and moment name runs as before.
const EQUIPMENT = { ranged: 'gate.ranged', animals: 'gate.animals', sounds: 'gate.sounds' };
const SPAWN = { id: 'night', quest: 'q', script: 'night.as', channel: 1, limit: { phone: 1, desktop: 2 }, complete: [], cues: [] };
const section = (entry?: unknown): unknown => ({ quests: { spawns: [SPAWN], pages: [{ id: 'gate.page', rows: { id: 'gate.page' }, ...entry === undefined ? {} : { entry } }] } });
const OTHER = { kind: 'quest.views', file: 'quests/views.json' } as const;
/** The plan rows a shard wrote before its page row carried them (Pine's `quests` build). */
const PLAN: readonly ClientFeatureRow[] = [OTHER, { kind: 'quest.composition', id: 'gate.page', table: 'gate.page', equipment: EQUIPMENT },
  { kind: 'quest.spawns', id: 'gate.spawns', spawn: 'night', quest: 'gate.page', animals: EQUIPMENT.animals, sounds: EQUIPMENT.sounds }];
const ENTRY = { equipment: EQUIPMENT, spawns: [{ id: 'gate.spawns', spawn: 'night' }] };

test('quest-page: a page row\'s entry is the plan rows it replaces, row for row', () => {
  expect(withTablePages([OTHER], section(ENTRY))).toEqual(PLAN);
  const figures = { file: 'quests/figures.json', draws: 'gate.draws' };
  expect(withTablePages([], section({ figures, reference: 'gate.places' }))).toEqual([{ kind: 'quest.composition', id: 'gate.page', table: 'gate.page', figures, reference: 'gate.places' }]);
});

test('quest-page: a page row without an entry, or no table, leaves the plan as written', () => {
  expect(withTablePages(PLAN, section())).toBe(PLAN);
  expect(withTablePages(PLAN, undefined)).toBe(PLAN);
});

test('quest-page: the entry and a plan row never both install one page', () => {
  expect(() => withTablePages(PLAN, section(ENTRY))).toThrow(/both/);
  expect(() => withTablePages([PLAN[2] as ClientFeatureRow], section(ENTRY))).toThrow(/both/);
});

test('quest-page: an entry spawn names a declared table spawn', () => {
  expect(() => withTablePages([], section({ equipment: EQUIPMENT, spawns: [{ id: 'gate.spawns', spawn: 'dawn' }] }))).toThrow(/dawn/);
});

// HOST-AUDIT HA19 (lane dw-quest-rows, format 0.120): the entry also stands the page's continuation, its quest world and
// the places reference it publishes to, each the very row the plan held (Driftwood's `entries` build)
test('dw-quest-rows: the entry stands the continuation, world and reference rows', () => {
  const entry = { reference: 'gate.places', figures: { draws: 'gate.draws' }, continuation: true, world: { ambient: 'gate.flock' }, referenceOwner: true };
  expect(withTablePages([OTHER], section(entry))).toEqual([OTHER,
    { kind: 'quest.composition', id: 'gate.page', table: 'gate.page', reference: 'gate.places', figures: { draws: 'gate.draws' } },
    { kind: 'quest.continuation', table: 'gate.page' }, { kind: 'quest.world', table: 'gate.page', ambient: 'gate.flock' },
    { kind: 'quest.reference', id: 'gate.places' }]);
  expect(withTablePages([], section({ world: {} }))).toEqual([{ kind: 'quest.composition', id: 'gate.page', table: 'gate.page' }, { kind: 'quest.world', table: 'gate.page' }]);
});

test('dw-quest-rows: the entry and a plan row never both stand one of the three', () => {
  expect(() => withTablePages([{ kind: 'quest.continuation', table: 'gate.page' }], section({ continuation: true }))).toThrow(/both/);
  expect(() => withTablePages([{ kind: 'quest.world', file: 'quests/page.json' }], section({ world: {} }))).toThrow(/both/);
  expect(() => withTablePages([{ kind: 'quest.reference', id: 'gate.places' }], section({ reference: 'gate.places', referenceOwner: true }))).toThrow(/both/);
  expect(() => withTablePages([], section({ referenceOwner: true }))).toThrow(/reference/);
});
