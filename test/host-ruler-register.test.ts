// HOST-RULER HR5 (meta docs/plans/HOST-RULER-PLAN.md): the one host register and its reader.
// oxlint-disable-next-line import/no-nodejs-modules -- Reads the committed register as text.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { feedRegister, formatRegister, hostRegisterProblems, readHostRegister, RECHECK, REGISTER, type HostRegister, type RegisterRow } from '../src/scripts/host-ruler/register.mjs';

const register = readHostRegister();
const from = (line: number) => [{ source: 'list', line, selector: `x${line}` }];
const row = (key: string, extra: Partial<RegisterRow> = {}): RegisterRow => ({ key, verdict: 'game', decision: 'G1', users: [], from: from(1), ...extra });
const fixture = (rows: RegisterRow[], extra: Partial<HostRegister> = {}): HostRegister => ({
  schema: 'wildshard.host-register/1', about: 'fixture',
  decisions: { G: { source: 'fixture', ids: ['G1', 'G2'] }, J: { source: 'fixture', ids: ['J1'] } },
  sources: { list: { file: 'fixture', rows: rows.reduce((sum, entry) => sum + entry.from.length, 0) } },
  merged: [], dropped: [], counts: {}, rows, ...extra,
});
const clientPlan = 'src/client/game/shardfile/clientPlan.ts';
const format = '@wildshard/format/src/format/clientPlan.ts';

describe('the committed register', () => {
  test('every row passes the reader: module there, binding named, decision pinned, recheck placed, counts add up', () => {
    expect(hostRegisterProblems(JSON.parse(readFileSync(REGISTER, 'utf8')))).toEqual([]);
    expect(register.rows.length).toBeGreaterThan(400);
  });
  test('it carries all five sources; every row has its verdict (HOST-AUDIT HA4: no pending, no recheck left)', () => {
    expect(Object.keys(register.sources).sort()).toEqual(['chargebacks', 'host-bar', 'host-reviews', 'listed-view', 'pending-users']);
    // HOST-AUDIT HA9 deleted the herd shelter; the client ambient life host is dead since the Wave 2 pins, its delete next
    expect(new Set(register.rows.map(entry => entry.verdict))).toEqual(new Set(['engine', 'game', 'silly', 'dead']));
    expect(register.rows.filter(entry => entry.recheck !== undefined)).toEqual([]);
    // Each HA4 verdict names its SILLY-LIST row or says it is in none.
    for (const entry of register.rows.filter(row => row.note?.startsWith('HA4') === true)) expect(entry.note, entry.key).toMatch(/^HA4: (?:SILLY-LIST S\d+|generic, (?:SILLY-LIST S\d+|KEEP candidate|in no SILLY-LIST row))/u);
  });
  test('it is written in its committed layout, one row per line', () => {
    expect(formatRegister(register)).toBe(readFileSync(REGISTER, 'utf8'));
  });
});

describe('the reader refuses', () => {
  test('nothing on a valid fixture, a format module and a binding row included', () => {
    expect(hostRegisterProblems(fixture([row(clientPlan), row(`${clientPlan}#CLIENT_FEATURES`), row(format, { verdict: 'borderline', recheck: RECHECK })]))).toEqual([]);
  });
  test('a missing module, an unnamed binding and an old unsided path', () => {
    expect(hostRegisterProblems(fixture([row('src/client/game/shardfile/gone.ts'), row(`${clientPlan}#neverNamedHere`)])))
      .toEqual(['src/client/game/shardfile/gone.ts: no such module', `${clientPlan}#neverNamedHere: ${clientPlan} never names neverNamedHere`]);
    expect(hostRegisterProblems(fixture([row('src/game/shardfile/clientPlan.ts')]))[0]).toMatch(/^shape: rows\.0\.key/u);
    expect(hostRegisterProblems(fixture([row('src/client/game/shard/page-mode-boot.test.ts')]))[0]).toMatch(/^shape: rows\.0\.key/u);
  });
  test('a decision outside the pinned lists, and a recheck missing or misplaced', () => {
    expect(hostRegisterProblems(fixture([row(clientPlan, { decision: 'G9' })]))).toEqual([`${clientPlan}: decision G9 is in neither fixture nor fixture`]);
    expect(hostRegisterProblems(fixture([row(clientPlan, { verdict: 'borderline' })]))).toEqual([`${clientPlan}: borderline needs recheck date`]);
    expect(hostRegisterProblems(fixture([row(clientPlan, { verdict: 'pending' as never, recheck: RECHECK })]))[0]).toMatch(/^shape: rows\.0\.verdict/u);
    expect(hostRegisterProblems(fixture([row(clientPlan, { recheck: RECHECK })]))).toEqual([`${clientPlan}: game takes no recheck date`]);
    expect(hostRegisterProblems(fixture([row(clientPlan, { verdict: 'silly' })]))).toEqual([`${clientPlan}: silly is charged to its users, and names none`]);
    expect(hostRegisterProblems(fixture([row(clientPlan, { verdict: 'dead', users: ['a'] })]))).toEqual([`${clientPlan}: dead, yet a reach it`]);
  });
  test('a duplicate key, and counts that do not add up to the sources minus the listed dedupe', () => {
    expect(hostRegisterProblems(fixture([row(clientPlan), row(clientPlan, { from: from(2) })]))).toEqual([`${clientPlan}: duplicate row`]);
    const merged = row(clientPlan, { from: [...from(1), ...from(2)] });
    expect(hostRegisterProblems(fixture([merged]))).toEqual([`${clientPlan}: 1 merged source rows, the dedupe list says 0`]);
    expect(hostRegisterProblems(fixture([merged], { merged: [{ key: clientPlan, kept: 'game G1', merged: ['pending G2 (list:2)'] }] }))).toEqual([]);
    expect(hostRegisterProblems(fixture([row(clientPlan)], { sources: { list: { file: 'fixture', rows: 2 } } })))
      .toEqual(['count: sources list 2 rows, the register holds 1 source lines and 0 dropped', 'count: source list lists 2 rows, the register holds 1']);
    expect(hostRegisterProblems(fixture([row(clientPlan)], { sources: { list: { file: 'fixture', rows: 2 } }, dropped: [{ key: 'x', from: from(2)[0]!, reason: 'gone' }] }))).toEqual([]);
  });
});

describe('the ruler feeds the register (HOST-AUDIT HA4)', () => {
  test('users come from the modules each product reaches, the shell left out; counts are replaced; each change is told', () => {
    const before = fixture([row(clientPlan, { users: ['old'] }), row(`${clientPlan}#CLIENT_FEATURES`, { users: ['a'] }), row(format)], { counts: { one: 1, gone: 2 } });
    const modules = new Map([[clientPlan, { users: ['b', '@shell', 'a'] }]]);
    const { register: fed, changes } = feedRegister(before, modules, { one: 1, two: 2 });
    expect(fed.rows.map(entry => entry.users)).toEqual([['a', 'b'], ['a', 'b'], []]);
    expect(fed.counts).toEqual({ one: 1, two: 2 });
    expect(changes).toEqual([
      `${clientPlan}: users [old] -> measured [a, b]`, `${clientPlan}#CLIENT_FEATURES: users [a] -> measured [a, b]`,
      'counts two: none -> 2', 'counts gone: no longer measured',
    ]);
    expect(feedRegister(fed, modules, { one: 1, two: 2 }).changes).toEqual([]);
  });
});
