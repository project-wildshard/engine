import { expect, test } from 'vitest';
import { refuseUnreadQuestRows } from '../src/shared/game/quest/declared';

// HOST-AUDIT HA19 (format 0.96.0): the flag-only quest reader refuses quest-table rows it cannot keep, before the pin.
const step = (extra: object = {}) => ({ id: 's1', objective: 'Go', done: { all: ['f.done'] }, markers: [{ id: 'm', label: 'There', at: { poi: 'world', x: 0, z: 0 } }], ...extra });
const data = (quest: object) => ({ version: 1, quests: [{ id: 'q1', title: 'Q', steps: [step()], ...quest }], achievements: [{ id: 'a', name: 'A', goal: 'Do it', count: 1 }] });

test('HA19: a flag-only quest (a world marker, an achievement goal) passes', () => {
  expect(() => { refuseUnreadQuestRows(data({})); }).not.toThrow();
  expect(() => { refuseUnreadQuestRows(undefined); }).not.toThrow();
});

test('HA19: a world condition anywhere in a quest row is refused', () => {
  expect(() => { refuseUnreadQuestRows(data({ steps: [step({ done: { all: ['f.done'], world: { night: true } } })] })); }).toThrow(/q1 reads the world/);
  expect(() => { refuseUnreadQuestRows(data({ steps: [step({ markers: [{ id: 'm', label: 'M', at: { poi: 'world', x: 0, z: 0 }, hideWhen: { world: { phase: ['day'] } } }] })] })); }).toThrow(/reads the world/);
});

test('HA19: a step fail or goal is refused', () => {
  expect(() => { refuseUnreadQuestRows(data({ steps: [step({ fail: { when: { all: ['f.lost'] } } })] })); }).toThrow(/step s1 carries a `fail`/);
  expect(() => { refuseUnreadQuestRows(data({ steps: [step({ goal: { kind: 'kill', match: 'wolf', need: 3, sets: 'f.wolves' } })] })); }).toThrow(/carries a `goal`/);
});
