import { expect, test } from 'vitest';
import * as v from 'valibot';
import { brainFrame } from '@wildshard/format/encounterBrain';
import { returnProjectionV2Layout } from '@wildshard/format/returnProjectionV2';
import { brainProgramRow } from '../src/server/engine/ai/encounterBrain';
import { readArenaScriptData } from '../src/shared/game/boss/openArenaFight';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { builtFolder } from '../src/test/game/builtFolder';
import { titanLawBrain } from './helpers/titanLawBrain';
import { fightHostRows } from './fixtures/fightRows';

// HOST-AUDIT HA18 (lane titan-2): the Storm Titan's brain row, laid out from Nalati's built rows, fits the brain frame
// format 0.114 allows: its memory under 192 slots, and the module's fields and channels (memory, the call's inputs, the
// tracked adds, the mount, the storm and its flash, the encounter's state; memory and 14 verbs of six) inside the frame's 256 each.
const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
// HOST-AUDIT HA18 (lane f114-pins2): the fight rows as the product stands them (`server/boss`, or its encounters' stands)
const hosts = v.parse(v.array(v.looseObject({ host: v.string() })), fightHostRows(product));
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

// HA18 (lane titan-9): the law reads the ground under the spear's point and a charging rider. The brain row says so
// (`ground`, format 0.114), and its program row declares the projection's ground-height queries, which the owner host
// answers (`ReturnProgram.framed` lends `groundHeightAt`). No field or channel is spent; a brain without it (the King)
// keeps its program row as it was.
test('HA18 titan: the brain row asks the ground, its program row declares the queries', () => {
  const brain = titanLawBrain(DATA, row.geometry), frame = brainFrame(brain);
  expect(brain.ground).toBe(true);
  expect(frame.queries).toEqual(['groundHeight']);
  expect(frame.channels.length).toBe(256);
  const pages = 2, layout = returnProjectionV2Layout(frame.fields.length, pages, frame.outputCapacity, undefined, frame.queries);
  const module = { id: brain.program, module: `blobs/wasm/${'a'.repeat(64)}.wasm`, pages, ioBytes: layout.bytes, compilerRevision: 1, admissionRevision: 1 };
  const asks = brainProgramRow(brain, module) as { script: { reads: string[] }; v2: { queries?: string[] } };
  expect(asks.script.reads).toEqual(['field', 'random', 'groundHeight']);
  expect(asks.v2.queries).toEqual(['groundHeight']);
  const { ground: _ground, ...quiet } = brain;
  const plain = brainProgramRow(quiet, module) as { script: { reads: string[] }; v2: object };
  expect(plain.script.reads).toEqual(['field', 'random']);
  expect('queries' in plain.v2).toBe(false);
});
