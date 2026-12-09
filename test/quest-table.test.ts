// oxlint-disable-next-line import/no-nodejs-modules -- The declared simulation runs the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { emptyShardfile } from '../src/shared/host/author';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { createShardfileSim } from '../src/server/game/shard/simulation';
import { boardOffers, lowerQuestWorlds, questTableFlags } from '../src/shared/game/quest/questTable';
import { parseQuestData, questDataRules } from '@wildshard/format/quests';

// HOST-AUDIT HA19 (G11, format 0.96.0): the quest table's world conditions, goals, fails, happenings and collections.
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
const step = (id: string, extra: object) => ({ id, objective: 'Go', ...extra });
const quest = (id: string, steps: object[]) => ({ id, title: id, steps, completeFlag: `${id}.done` });
/** Every flag the rows name (conditions, sets and clears, active flags, finds, completions). */
const FLAG_KEYS = new Set(['all', 'any', 'none', 'sets', 'clears', 'active', 'finds', 'flag', 'completeFlag']);
function named(value: unknown, out: Set<string>): Set<string> {
  if (Array.isArray(value)) for (const item of value) named(item, out);
  else if (typeof value === 'object' && value !== null) for (const [key, item] of Object.entries(value)) {
    if (FLAG_KEYS.has(key)) for (const flag of [item].flat()) { if (typeof flag === 'string') out.add(flag); }
    else named(item, out);
  }
  return out;
}
/** The rows, with every flag they name declared. */
function admit(rows: object) {
  const data = { flags: [...named(rows, new Set())], triggers: [], dialogue: [], ...rows };
  const errors = questDataRules(data as never); if (errors.length > 0) throw new Error(errors.join('; '));
  return parseQuestData(data);
}
function sim(quests: object[], table: object = {}) {
  const shard: Shardfile = emptyShardfile({ slug: 'quest-table', name: 'Quest table', author: 'Test', seed: 5, revision: 1 });
  shard.quests = admit({ quests, ...table });
  return createShardfileSim(shard, new Map(), { rapier });
}
const steps = (run: ReturnType<typeof sim>, n: number): void => { for (let i = 0; i < n; i++) run.host.step(); };

test('HA19: a world part lowers to one derived flag per distinct part, kept in the condition', () => {
  const data = admit({ quests: [quest('q', [step('a', { done: { all: ['f.a'], world: { night: true } } }), step('b', { done: { world: { night: true } } })])] });
  const { data: lowered, worlds } = lowerQuestWorlds(data);
  expect([...worlds.keys()]).toEqual(['#world:0']);
  expect(lowered.quests[0]?.steps.map(row => row.done)).toEqual([{ all: ['f.a', '#world:0'] }, { all: ['#world:0'] }]);
});

test('HA19: a step done on a world part moves when the part holds for the player, and not before', () => {
  const run = sim([quest('low', [step('s', { done: { world: { height: { max: 50 } } } })]), quest('high', [step('s', { done: { world: { height: { min: 50 } } } })])]);
  try {
    steps(run, 20);
    expect(run.host.flags.has('low.done')).toBe(true);
    expect(run.host.flags.has('high.done')).toBe(false);
  } finally { run.dispose(); }
});

test('HA19: a counted goal raises its flag at need; a timed fail gives the quest up', () => {
  const run = sim([quest('hunt', [step('s', { done: { all: ['f.three'] }, goal: { kind: 'event', match: 'ping', need: 3, sets: 'f.three' } })]),
    quest('race', [step('s', { done: { all: ['f.never'] }, fail: { after: 1, sets: ['f.late'], retry: false } })])], { events: ['ping'] });
  try {
    const player = [...run.host.players.keys()][0] ?? '';
    steps(run, 2);
    for (let i = 0; i < 2; i++) run.quest.goal(player, 'event', 'ping');
    steps(run, 2); expect(run.host.flags.has('hunt.done'), 'two of three').toBe(false);
    run.quest.goal(undefined, 'event', 'ping'); steps(run, 2); // a world signal counts for every player
    expect(run.host.flags.has('hunt.done')).toBe(true);
    steps(run, 70);
    expect(run.host.flags.has('f.late')).toBe(true);
    expect(run.quest.quests.find(row => row.def.id === 'race')?.current, 'given up').toBeNull();
  } finally { run.dispose(); }
});

test('HA19: a happening starts on its schedule, holds its active flag, and its won outcome sets world flags', () => {
  const run = sim([], { happenings: [{ id: 'storm', title: 'Storm', at: [0, 0, 0], radius: 10, every: 60, lasts: 30, active: 'h.on', won: { all: ['h.won'] }, outcome: { won: { sets: ['w.saved'] } } }] });
  try {
    steps(run, 60 * 60 - 30); expect(run.host.flags.has('h.on'), 'before its time').toBe(false);
    steps(run, 60); expect(run.host.flags.has('h.on')).toBe(true);
    run.host.flags.set('h.won'); steps(run, 20);
    expect([run.host.flags.has('h.on'), run.host.flags.has('w.saved')]).toEqual([false, true]);
  } finally { run.dispose(); }
});

test('HA19: a collection pays each reward once its count of finds is up', () => {
  const run = sim([], { collections: [{ id: 'shells', title: 'Shells', finds: ['c.a', 'c.b', 'c.c'], rewards: [{ count: 2, sets: ['c.two'] }] }] });
  try {
    run.host.flags.set('c.a'); steps(run, 20); expect(run.host.flags.has('c.two')).toBe(false);
    run.host.flags.set('c.b'); steps(run, 20); expect(run.host.flags.has('c.two')).toBe(true);
  } finally { run.dispose(); }
});

test('HA19: a board offers the same seeded pick all period', () => {
  const board = { id: 'daily', title: 'Daily', key: 'daily' as const, pick: 2, offers: ['a', 'b', 'c', 'd'] };
  expect(boardOffers(board, 7)).toEqual(boardOffers(board, 7));
  expect(boardOffers(board, 7)).toHaveLength(2);
});

test('HA19: a quest with a giver waits for the talk: its start needs the given flag, which each player keeps', () => {
  // format 0.98's `giver`; built past the 0.96 parse, which has no such field
  const data = admit({ quests: [quest('q', [step('a', { done: { all: ['f.a'] } })]), quest('r', [step('a', { done: { all: ['f.a'] } })])] });
  const given = { ...data, quests: data.quests.map(row => row.id === 'q' ? { ...row, giver: 'elder' } : row) };
  const { data: lowered, worlds } = lowerQuestWorlds(given);
  expect(lowered.quests.map(row => row.startWhen)).toEqual([{ all: ['#given:q'], none: ['#gaveup:q'] }, { none: ['#gaveup:r'] }]);
  expect(questTableFlags(lowered, worlds)).toContain('#given:q');
  expect(questTableFlags(lowered, worlds)).not.toContain('#given:r');
});

test('HA9: a weather trigger raises its flag on every player at a row turn, and at a cell turn only inside it; a strike on the players it lands on', () => {
  const run = sim([quest('wet', [step('s', { done: { all: ['f.rain'] } })])], { triggers: [
    { id: 't.rain', kind: 'weather', weather: 'sky', state: 'storm', flag: 'f.rain' },
    { id: 't.squall', kind: 'weather', weather: 'sky', state: 'storm', cell: 'squall', flag: 'f.squall' },
    { id: 't.bolt', kind: 'weather.strike', weather: 'sky', strike: 'bolt', flag: 'f.bolt' }] });
  try {
    const player = [...run.host.players.keys()][0] ?? '', has = (flag: string): boolean => run.host.flags.has(flag);
    steps(run, 1);
    run.host.events.emit('weather:state', { row: 'sky', state: 'storm', cell: 'squall', players: [] });
    run.host.events.emit('weather:strike', { row: 'sky', strike: 'bolt', at: [0, 0], players: [] });
    steps(run, 1);
    expect([has('f.rain'), has('f.squall'), has('f.bolt')], 'a cell and a strike that missed everyone').toEqual([false, false, false]);
    run.host.events.emit('weather:state', { row: 'sky', state: 'storm', cell: 'squall', players: [player] });
    run.host.events.emit('weather:strike', { row: 'sky', strike: 'bolt', at: [0, 0], players: [player] });
    steps(run, 1);
    expect([has('f.rain'), has('f.squall'), has('f.bolt')], 'inside the squall, under the bolt').toEqual([false, true, true]);
    run.host.events.emit('weather:state', { row: 'sky', state: 'storm' });
    steps(run, 1);
    expect(has('f.rain'), 'the whole sky turned').toBe(true);
  } finally { run.dispose(); }
});
