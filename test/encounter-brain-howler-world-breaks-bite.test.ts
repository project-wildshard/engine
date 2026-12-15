import { expect, test } from 'vitest';
import { BRAIN_VERBS } from '@wildshard/format/encounterBrain';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { howlerReference, type HowlerRows } from './helpers/howlerLawReference';
import { howlerWorld } from './helpers/howlerWorld';

// HOST-AUDIT HA18 (lane elites-3): Nalati's Kokbori in a room, run by her old kernel and by her law as a lent brain
// (test/helpers/howlerLawReference.ts), tick for tick (test/helpers/howlerWorld.ts).
const reference = (wrap: (program: BrainProgram) => BrainProgram = program => program) => (rows: HowlerRows) => () => wrap(howlerReference(rows));
/** One verb's argument nudged, where `pick` says. */
const nudge = (pick: (values: Readonly<Record<string, number>>, i: number) => number | undefined, by: number) => (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
  const out = program.prepare(signal, observations, random), values = { ...out.values };
  for (let i = 0; values[`verb.${String(i)}`] !== undefined; i++) { const arg = pick(values, i); if (arg !== undefined) values[`verb.${String(i)}.${String(arg)}`] = (values[`verb.${String(i)}.${String(arg)}`] ?? 0) + by; }
  return { ...out, values };
} });

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 howler: a deliberate break in her bite turns the compare red', async () => {
  // her bite a millimetre longer: the bite's touch carries the damage, so nudge it
  const bite = nudge((values, i) => values[`verb.${String(i)}`] === BRAIN_VERBS.touch ? 4 : undefined, .5);
  await expect(howlerWorld(reference(bite), 'hunt')).rejects.toThrow(/tick \d+/u);
}, 120_000);
