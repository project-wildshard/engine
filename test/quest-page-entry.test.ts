import { expect, test } from 'vitest';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { EngineFeatureRow } from '../src/shared/game/shardfile/engineFeatureRow';
import { withTablePages } from '../src/shared/game/quest/tablePageParts';

// HOST-AUDIT HA19 (lane quest-page, format 0.118): a quest table page row that carries its `entry` installs as the
// page's composition and its spawns with no `quest.composition` or `quest.spawns` plan row. The rows it stands for are
// the very rows the plan held, so every installer, loan and moment name runs as before.
const EQUIPMENT = { ranged: 'gate.ranged', animals: 'gate.animals', sounds: 'gate.sounds' };
const SPAWN = { id: 'night', quest: 'q', script: 'night.as', channel: 1, limit: { phone: 1, desktop: 2 }, complete: [], cues: [] };
const section = (entry?: unknown): unknown => ({ quests: { spawns: [SPAWN], pages: [{ id: 'gate.page', rows: { id: 'gate.page' }, ...entry === undefined ? {} : { entry } }] } });
const OTHER = { kind: 'quest.views', file: 'quests/views.json' } as const;
/** The plan rows a shard wrote before its page row carried them (Pine's `quests` build). */
const PLAN: readonly EngineFeatureRow[] = [OTHER, { kind: 'quest.composition', id: 'gate.page', table: 'gate.page', equipment: EQUIPMENT },
  { kind: 'quest.spawns', id: 'gate.spawns', spawn: 'night', quest: 'gate.page', animals: EQUIPMENT.animals, sounds: EQUIPMENT.sounds }];
const ENTRY = { equipment: EQUIPMENT, spawns: [{ id: 'gate.spawns', spawn: 'night' }] };

test('quest-page: a page row\'s entry is the plan rows it replaces, row for row', () => {
  expect(withTablePages([OTHER], section(ENTRY))).toEqual(PLAN);
  const figures = { file: 'quests/figures.json', draws: 'gate.draws' };
  expect(withTablePages([], section({ figures, reference: 'gate.places' }))).toEqual([{ kind: 'quest.composition', id: 'gate.page', table: 'gate.page', figures, reference: 'gate.places' }]);
});

test('quest-page: a page row without an entry, or no table, leaves the plan as written', () => {
  const plan: readonly ClientFeatureRow[] = [OTHER];
  expect(withTablePages(plan, section())).toBe(plan);
  expect(withTablePages(plan, undefined)).toBe(plan);
});

// HOST-AUDIT HA19 (lane gaps): the delete. A plan naming a page row itself is refused, entry or not; the rows are the
// engine's own (`EngineFeatureRow`), which the format's plan no longer carries.
test('quest-page: a plan row never installs a page, with or without the entry', () => {
  for (const row of PLAN.slice(1)) {
    expect(() => withTablePages([row as unknown as ClientFeatureRow], section(ENTRY))).toThrow(/not a plan row/);
    expect(() => withTablePages([row as unknown as ClientFeatureRow], section())).toThrow(/not a plan row/);
  }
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

test('dw-quest-rows: a plan names none of the three (D30), and a page owns only the reference it publishes to', () => {
  expect(() => withTablePages([{ kind: 'quest.continuation', table: 'gate.page' }] as never, section({ continuation: true }))).toThrow(/not a plan row/);
  expect(() => withTablePages([{ kind: 'quest.world', table: 'gate.page' }] as never, section({ world: {} }))).toThrow(/not a plan row/);
  expect(() => withTablePages([{ kind: 'quest.reference', id: 'gate.places' }] as never, section({ reference: 'gate.places', referenceOwner: true }))).toThrow(/not a plan row/);
  expect(() => withTablePages([], section({ referenceOwner: true }))).toThrow(/reference/);
});
