import { expect, test } from 'vitest';
import { BRAIN_VERBS } from '@wildshard/format/encounterBrain';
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
test('HA18 pouncer: a deliberate break in his leap turns the compare red', async () => {
  // his leap a nanometre high
  const high = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random), values = { ...out.values };
    for (let i = 0; values[`verb.${String(i)}`] !== undefined; i++) {
      if (values[`verb.${String(i)}`] === BRAIN_VERBS.offset && values[`verb.${String(i)}.2`] === -1) values[`verb.${String(i)}.1`] = (values[`verb.${String(i)}.1`] ?? 0) + 1e-9;
    }
    return { ...out, values };
  } });
  await expect(pouncerWorld(reference(high), 'pounce')).rejects.toThrow(/tick \d+/u);
  // a swipe decided a beat late: the decision that starts it is dropped once
}, 120_000);
