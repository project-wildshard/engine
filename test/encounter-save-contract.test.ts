// HOST-AUDIT HA18, HA29: a room saved before a zone moves its fight's wake, win and retry onto data restores after it. A save
// checks its encounter rows without `flags` and `respawn`; every other field still refuses. HA19: nor its `panel`.
import { expect, test } from 'vitest';
import { sameSavedContract, savedEncounterRow, savedEncountersContract } from '../src/shared/engine/sim/encounterSaveContract';

const row = { id: 'boss.a', entity: 'body.a', kind: 'boss', name: 'A', phases: [{ at: 1 }, { at: 0.5 }] };
const before = { ...row, respawn: { at: [1, 2, 3], yaw: 0.5 } };
const after = { ...row, flags: { wake: 'used:a', won: 'dead:a' } };

test('an encounter save restores across its flags and respawn moving onto data', () => {
  expect(sameSavedContract(JSON.stringify(before), JSON.stringify(after), savedEncounterRow)).toBe(true);
  expect(sameSavedContract(JSON.stringify(row), JSON.stringify(after), savedEncounterRow)).toBe(true);
  // key order is no part of the check
  const { phases, ...rest } = row;
  expect(sameSavedContract(JSON.stringify({ phases, ...rest }), JSON.stringify(row), savedEncounterRow)).toBe(true);
});

test('HA19: an encounter save restores across the fight gaining or changing its page panel', () => {
  const drawn = { ...row, panel: null }, paneled = { ...after, panel: 'a.bar' };
  expect(sameSavedContract(JSON.stringify(drawn), JSON.stringify(paneled), savedEncounterRow)).toBe(true);
  expect(sameSavedContract(JSON.stringify(paneled), JSON.stringify(drawn), savedEncounterRow)).toBe(true);
  expect(sameSavedContract(JSON.stringify({ ...drawn, name: 'B' }), JSON.stringify(paneled), savedEncounterRow)).toBe(false);
});

test('every other encounter field still refuses', () => {
  for (const change of [{ name: 'B' }, { phases: [{ at: 1 }] }, { entity: 'body.b' }])
    expect(sameSavedContract(JSON.stringify(before), JSON.stringify({ ...after, ...change }), savedEncounterRow)).toBe(false);
  expect(sameSavedContract('not json', 'not json!', savedEncounterRow)).toBe(false);
  expect(sameSavedContract('not json', 'not json', savedEncounterRow)).toBe(true);
});

test('a decision contract checks its encounter rows the same way, and the rest exactly', () => {
  const contract = (encounter: object, state: object = { a: 1 }): string => JSON.stringify({ rows: [{ id: 'r' }], state, encounters: [encounter] });
  expect(sameSavedContract(contract(before), contract(after), savedEncountersContract)).toBe(true);
  expect(sameSavedContract(contract(before), contract(after, { a: 2 }), savedEncountersContract)).toBe(false);
  expect(sameSavedContract(contract(before), contract({ ...after, name: 'B' }), savedEncountersContract)).toBe(false);
  expect(savedEncountersContract({ rows: [] })).toEqual({ rows: [] });
});
