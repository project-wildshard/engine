import { expect, test } from 'vitest';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { howlerReference, type HowlerRows } from './helpers/howlerLawReference';
import { howlerWorld } from './helpers/howlerWorld';

// HOST-AUDIT HA18 (lane elites-3): Nalati's Kokbori in a room, run by her old kernel and by her law as a lent brain
// (test/helpers/howlerLawReference.ts), tick for tick (test/helpers/howlerWorld.ts).
const reference = (wrap: (program: BrainProgram) => BrainProgram = program => program) => (rows: HowlerRows) => () => wrap(howlerReference(rows));

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 howler: a room the old kernel saved mid-howl stands under the brain', async () => {
  expect((await howlerWorld(reference(), 'howl', {}, true, { stop: 430 })).savedAt).toBeGreaterThan(0);
}, 120_000);
