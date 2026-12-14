import { expect, test } from 'vitest';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { run } from './helpers/timedLawSides';

// HOST-AUDIT HA18 (lane nal-fights): the night patrol's old law (PatrolLaw and the host's ordered effects) against the
// same law as a bodiless encounter brain (test/helpers/timedLawReference.ts), over the same projections and twin
// streams, step by step: every rider's law and steering memory, the roster, the kills, each arrow's aim and each tear,
// through a kill, the player riding in among them, a held cycle and the dawn, and a save of the brain mid-patrol.
// The two sides and the scenario are test/helpers/timedLawSides.ts.
test('HA18 timed: the patrol as a brain plays the old law step for step, shots and tears alike', () => {
  const { old, brain } = run();
  expect(old.said.filter(line => line.startsWith('shot')).length).toBeGreaterThan(0);
  expect(old.said.filter(line => line.startsWith('retire')).length).toBeGreaterThan(0);
  expect(brain.bodies.length).toBe(old.bodies.length);
  expect(old.bodies.length).toBeGreaterThan(3);
  console.info(`timed compare: ${old.said.filter(line => line.startsWith('shot')).length} shots, ${old.said.filter(line => line.startsWith('tear')).length} tears, ${old.said.filter(line => line.startsWith('retire')).length} retired, ${old.bodies.length} riders`);
}, 120_000);

test('HA18 timed: saved mid-patrol and stood again, the brain plays on alike', () => {
  run(270); run(700); run(1500); run(2300);
}, 120_000);

test('HA18 timed: a deliberate break in the brain turns the compare red', () => {
  // the shot entry's aim nudged by a millimetre
  const nudged = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    return signal === 'shot' ? { ...out, values: { ...out.values, 'verb.0.1': (out.values['verb.0.1'] ?? 0) + 1e-3 } } : out;
  } });
  expect(() => run(undefined, nudged)).toThrow(/said at/u);
  // a rider's steering late by one step: its memory written before its line moved
  const late = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    return signal === 'presence' ? { ...out, values: Object.fromEntries(Object.entries(out.values).filter(([key]) => !/^r\d\.tx$/u.test(key))) } : out;
  } });
  expect(() => run(undefined, late)).toThrow(/riders at/u);
}, 120_000);
