import { expect, test } from 'vitest';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import type { SimHost } from '@wildshard/engine/sim';
import { pouncerReference, type PouncerRows } from './helpers/pouncerLawReference';
import { pouncerWorld } from './helpers/pouncerWorld';

// HOST-AUDIT HA18 (lane elites-2): Nalati's Aqbars in a room, from its product, run by his old kernel (StalkerBrain's
// pouncer) and by the same law as a lent brain (test/helpers/pouncerLawReference.ts), tick for tick: every body, his
// row, the streams, the player and every word said; the brain's world saved mid-fight and stood again plays on alike
// (test/helpers/pouncerWorld.ts).
const reference = (wrap: (program: BrainProgram) => BrainProgram = program => program) => (rows: PouncerRows) => (host: SimHost) =>
  wrap(pouncerReference(rows, (x, z) => host.groundHeightAt(x, z)));

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 pouncer: a deliberate break in his swipe\'s think turns the compare red', async () => {
  let dropped = false;
  const late = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    if (dropped || signal !== 'think' || out.values['p.st'] !== 5 || observations['p.st'] === 5) return out;
    dropped = true;
    return { values: Object.fromEntries(Object.entries(observations).filter(([name]) => name.startsWith('p.'))), accept: out.accept };
  } });
  await expect(pouncerWorld(reference(late), 'swipe')).rejects.toThrow(/tick \d+/u);
}, 120_000);
