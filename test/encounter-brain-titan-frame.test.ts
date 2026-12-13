import { expect, test } from 'vitest';
import * as v from 'valibot';
import { brainFrame } from '@wildshard/format/encounterBrain';
import { readArenaScriptData } from '../src/shared/game/boss/openArenaFight';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { builtFolder } from '../src/test/game/builtFolder';
import { titanLawBrain } from './helpers/titanLawBrain';

// HOST-AUDIT HA18 (lane titan-2): the Storm Titan's brain row, laid out from Nalati's built rows, fits the brain frame
// format 0.114 allows: its memory under 192 slots, and the module's fields and channels (memory, the call's inputs, the
// tracked adds, the mount, the storm and its flash, the encounter's state; memory and 14 verbs of six) inside the frame's 256 each.
const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
const { hosts } = v.parse(v.object({ hosts: v.array(v.looseObject({ host: v.string() })) }), product.section('server/boss'));
const row = v.parse(v.looseObject({ fight: v.string(), geometry: v.string() }), hosts.find(entry => entry.host === 'boss.open-arena'));
const DATA = await readArenaScriptData(product, row);

test('HA18 titan: the brain row from the real rows fits the 0.114 frame', () => {
  const brain = titanLawBrain(DATA, row.geometry), frame = brainFrame(brain);
  const names = brain.memory.map(slot => slot.field);
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  expect(brain.memory.length).toBeLessThanOrEqual(192);
  expect(frame.fields.length).toBeLessThanOrEqual(256);
  expect(frame.channels.length).toBeLessThanOrEqual(256);
  // the counts, for the record (the design's 159 missed the accumulators; titan-3 added 6 slots an update carries across
  // its rounds; titan-5 the boundary answer's 4, which took the 14th verb, and the view slot's 3 pose cells): 3 riders
  // tracked, 13 verbs a call: the channels are full
  expect({ memory: brain.memory.length, fields: frame.fields.length, channels: frame.channels.length }).toEqual({ memory: 178, fields: 251, channels: 256 });
});
