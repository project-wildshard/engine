import { expect, test } from 'vitest';
import * as v from 'valibot';
import { QuestRuntimeTableSchema } from '@wildshard/format/questRuntime';
import { tableDeaths, tableInteractions, tableKit, tableLead, tableLeadWalk, tableReadings, tableStepRules } from '../src/shared/game/quest/tableRuntime';

// HOST-AUDIT HA19 (lane ha19-2, format 0.117): the runtime document's executable parts as quest table rows. Each reads
// back as the very part the runtime file held, under the row's id; the kit's words stay the kit's.
const AT = { poi: 'world', x: 1, y: 0, z: 2, yaw: 0 } as const;
const TABLE = { external: ['dead:king'], rows: [{ id: 'gate-lever', kind: 'lever', label: 'Pull', latch: true, at: AT },
  { id: 'gate', kind: 'door', look: 'sluice', w: 2, h: 3, latch: true, opensWhen: { all: ['lever:gate-lever'] }, at: AT }] };
const RULES = { version: 1, guards: [], steps: [{ id: 'meet', kind: 'talk', target: 'ranger', effects: [{ kind: 'flag', flag: 'met:ranger' }] }] };
const DEATHS = [{ effects: [{ kind: 'kill' }] }, { when: [{ variant: 'thrall' }], effects: [{ kind: 'event', event: 'thrall' }] }];
const READINGS = { speakers: { ranger: { id: 'ranger', name: 'Ranger', dialogue: [{ lines: ['Hello'] }] } }, continuation: { bare: 'ranger', wrapped: [] } };

test('HA19 runtime: each table row reads as the runtime file\'s part', () => {
  expect(tableInteractions({ id: 'hollow', ...TABLE })).toEqual(v.parse(QuestRuntimeTableSchema, TABLE));
  expect(tableKit({ quests: { interactions: [{ id: 'hollow', ...TABLE }] } })).toEqual(v.parse(QuestRuntimeTableSchema, TABLE));
  expect(tableStepRules({ id: 'hollow', rules: RULES })).toEqual(RULES);
  expect(tableDeaths({ id: 'hollow', rows: DEATHS })).toEqual(DEATHS);
  expect(tableReadings({ id: 'hollow', ...READINGS })).toEqual(READINGS);
});

test('HA19 runtime: the kit refuses a kind it does not place, and a missing row refuses by name', () => {
  expect(() => tableInteractions({ id: 'hollow', external: [], rows: [{ id: 'spin', kind: 'spinner', at: AT }] })).toThrow();
  expect(() => tableKit({ quests: {} })).toThrow(/interactions/u);
  expect(() => tableLead({ quests: {} })).toThrow(/leads/u);
  expect(() => tableLeadWalk({ id: 'hollow' })).toThrow();
});
