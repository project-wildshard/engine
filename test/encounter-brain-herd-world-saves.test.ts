import { expect, test } from 'vitest';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { herdReference } from './helpers/herdLawReference';
import { herdWorld } from './helpers/herdWorld';

// HOST-AUDIT HA18 (lane elites-4): Nalati's argymaq in a room, run by his old projection and by his law as a lent brain
// (test/helpers/herdLawReference.ts), tick for tick (test/helpers/herdWorld.ts). This file: a room the old projection
// saved, and the breaks (the display and beaten plays are -world).
/** One memory column nudged on every call the law writes it. */
const nudge = (column: string, by: number) => (): BrainProgram => {
  const program = herdReference();
  return { prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random), values = { ...out.values };
    if (values[column] !== undefined && values[column] !== 0) values[column] += by;
    return { ...out, values };
  } };
};

test('HA18 herd: a room the old projection saved mid-lane stands under the brain', async () => {
  expect((await herdWorld(() => herdReference(), 'display', {}, true)).savedAt).toBeGreaterThan(0);
}, 120_000);

test('HA18 herd: deliberate breaks in the brain turn the compare red', async () => {
  // the lane's far end a nanometre off
  await expect(herdWorld(nudge('g.tx', 1e-9), 'display')).rejects.toThrow(/tick \d+/u);
  // the run's clock a millisecond long: he leads his herd off late
  await expect(herdWorld(nudge('g.run', 1e-3), 'beaten')).rejects.toThrow(/tick \d+/u);
}, 120_000);
