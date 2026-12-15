import { expect, test } from 'vitest';
import { BRAIN_VERBS } from '@wildshard/format/encounterBrain';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { windReference } from './helpers/windLawReference';
import { windWorld } from './helpers/windWorld';

// HOST-AUDIT HA18 (lane elites): Nalati's wind elite in a room, from its product, flown by its old law (DiverBrain's
// wind pattern) and by the same law as a lent brain (test/helpers/windLawReference.ts), tick for tick through a storm's
// fight: every body, Qyran's row, the streams, the player and every word said; the brain's world saved mid-fight and
// stood again plays on alike (test/helpers/windWorld.ts).
// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 wind: a deliberate break in his height turns the compare red', async () => {
  // his height marked a nanometre high as he soars
  const high = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random), values = { ...out.values };
    for (let i = 0; values[`verb.${String(i)}`] !== undefined; i++) {
      if (signal === 'update' && values[`verb.${String(i)}`] === BRAIN_VERBS.mark && values[`verb.${String(i)}.1`] === 0) values[`verb.${String(i)}.2`] = (values[`verb.${String(i)}.2`] ?? 0) + 1e-9;
    }
    return { ...out, values };
  } });
  await expect(windWorld(rows => () => high(windReference(rows)))).rejects.toThrow(/tick \d+/u);
}, 300_000);
