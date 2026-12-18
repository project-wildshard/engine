import { expect, test } from 'vitest';
import type { SimHost } from '@wildshard/engine/sim';
import { Scope } from '../src/shared/engine/app/scope';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { timedLawModule } from './helpers/timedLawModule';
import { BRAIN, night, patrol, run } from './helpers/timedLawSides';

// HOST-AUDIT HA18 (lane nal-fights): the night patrol's law as Nalati writes it (behaviour/timedBrain.as over its
// weather projections, test/helpers/timedLawModule.ts) against the TS reference (test/helpers/timedLawReference.ts,
// held to the old law step for step until final-sweep deleted it): line for line through the same night, saved
// mid-patrol, and broken red.
const AS = await timedLawModule(patrol, night.motion, BRAIN, { phases: ['night'], aim: 'aim' });
const law = (): BrainProgram => AS.program({ scope: new Scope('timed-as'), groundHeightAt: () => 0 } as unknown as SimHost);

test('HA18 timed: the AS law plays the TS reference step for step, shots and tears alike', () => {
  const { old, brain } = run(undefined, undefined, law);
  const count = (kind: string): number => old.said.filter(line => line.startsWith(kind)).length;
  expect(count('shot')).toBeGreaterThan(0);
  expect(count('retire')).toBeGreaterThan(0);
  expect(count('tear')).toBeGreaterThan(0);
  expect(brain.bodies.length).toBe(old.bodies.length);
  expect(old.bodies.length).toBeGreaterThan(3);
  console.info(`timed AS compare: ${count('shot')} shots, ${count('tear')} tears, ${count('retire')} retired, ${old.bodies.length} riders`);
}, 300_000);

test('HA18 timed: the AS law saved mid-patrol and stood again plays on alike', () => {
  run(270, undefined, law); run(700, undefined, law); run(1500, undefined, law); run(2100, undefined, law);
}, 300_000);

test('HA18 timed: a deliberate break in the AS law turns the compare red', () => {
  // the shot entry's aim nudged by a millimetre
  const nudged = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    return signal === 'shot' ? { ...out, values: { ...out.values, 'verb.0.1': (out.values['verb.0.1'] ?? 0) + 1e-3 } } : out;
  } });
  expect(() => run(undefined, nudged, law)).toThrow(/said at/u);
  // a rider's steering late by one step: its memory written before its line moved
  const late = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    return signal === 'presence' ? { ...out, values: Object.fromEntries(Object.entries(out.values).filter(([key]) => !/^r\d\.tx$/u.test(key))) } : out;
  } });
  expect(() => run(undefined, late, law)).toThrow(/riders at/u);
}, 300_000);

// HA18 (lane nal-fights-2): Nalati folds the law into its weather module, whose batch leaves an output room of 102
// (format 0.115: memory, a verb and `again`); the same law in that room spends more `again` rounds and plays alike
const ROOM = await timedLawModule(patrol, night.motion, { ...BRAIN, shares: { fields: [], channels: [], signals: [], outputCapacity: 102 } },
  { phases: ['night'], aim: 'aim' });
const roomLaw = (): BrainProgram => ROOM.program({ scope: new Scope('timed-as-room'), groundHeightAt: () => 0 } as unknown as SimHost);

test('HA18 timed: the AS law in the weather fold\'s output room (102) plays the TS reference alike, saved mid-patrol too', () => {
  expect(ROOM.row.v2).toMatchObject({ outputCapacity: 102 });
  run(undefined, undefined, roomLaw); run(700, undefined, roomLaw); run(1500, undefined, roomLaw);
}, 300_000);
