import { expect, test } from 'vitest';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { windReference } from './helpers/windLawReference';
import { windWorld } from './helpers/windWorld';

// HOST-AUDIT HA18 (lane elites): Nalati's wind elite in a room, from its product, flown by its old law (DiverBrain's
// wind pattern) and by the same law as a lent brain (test/helpers/windLawReference.ts), tick for tick through a storm's
// fight: every body, Qyran's row, the streams, the player and every word said; the brain's world saved mid-fight and
// stood again plays on alike (test/helpers/windWorld.ts).
// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 wind: a deliberate break in his phase-two stoop turns the compare red', async () => {
  // the stoop's cooldown drawn half a second long: the next tell comes late
  const late = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    return signal === 'update' && (observations['stage'] ?? 0) >= 2 ? { ...out, values: { ...out.values, 'w.stoopT': (out.values['w.stoopT'] ?? 0) + .5 } } : out;
  } });
  await expect(windWorld(rows => () => late(windReference(rows)), {}, false, { start: 1700 })).rejects.toThrow(/tick \d+/u);
}, 300_000);
