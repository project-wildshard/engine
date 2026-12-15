import { expect, test } from 'vitest';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { herdReference } from './helpers/herdLawReference';
import { herdWorld } from './helpers/herdWorld';

// HOST-AUDIT HA18 (lane elites-4): Nalati's argymaq in a room, run by his old projection and by his law as a lent brain
// (test/helpers/herdLawReference.ts), tick for tick (test/helpers/herdWorld.ts).
/** One memory column nudged on every call the law writes it. */
const nudge = (column: string, by: number) => (): BrainProgram => {
  const program = herdReference();
  return { prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random), values = { ...out.values };
    if (values[column] !== undefined && values[column] !== 0) values[column] += by;
    return { ...out, values };
  } };
};

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 herd: a deliberate break in his phase-two run turns the compare red', async () => {
  // the run's clock a millisecond long: he leads his herd off late
  await expect(herdWorld(nudge('g.run', 1e-3), 'beaten')).rejects.toThrow(/tick \d+/u);
}, 120_000);
