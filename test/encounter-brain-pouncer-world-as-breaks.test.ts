import { expect, test } from 'vitest';
import { BRAIN_VERBS } from '@wildshard/format/encounterBrain';
import type { SimHost } from '@wildshard/engine/sim';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { pouncerLawModule } from './helpers/pouncerLawModule';
import { pouncerBrain } from './helpers/pouncerLawReference';
import { pouncerRows, pouncerWorld } from './helpers/pouncerWorld';

// HOST-AUDIT HA18 (lane elites-2): Nalati's Aqbars in a room, from its product, run by his old kernel and by the law as
// Nalati writes it (behaviour/aqbarsBrain.as, test/helpers/pouncerLawModule.ts), compiled over the product's own rows
// and lent beside the product's modules: tick for tick through his pounces, swipes, phase two, leash and fall, saved
// mid-fight and stood again (test/helpers/pouncerWorld.ts).
const rows = await pouncerRows(), AS = await pouncerLawModule(rows, pouncerBrain(rows, 'aqbars.law'));

const asLaw = (wrap: (program: BrainProgram) => BrainProgram = program => program) => () => (host: SimHost): BrainProgram => {
  // the law's module is lent to a scope of its own under the host's (the host's scope holds the product's loan)
  const scope = host.scope.child('aqbars-law');
  AS.lend(scope);
  return wrap(ReturnProgram.native({ scope, groundHeightAt: (x: number, z: number) => host.groundHeightAt(x, z) } as unknown as SimHost, AS.row));
};

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 pouncer: a deliberate break in the AS law turns the compare red', async () => {
  // his leap a nanometre high
  const high = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random), values = { ...out.values };
    for (let i = 0; values[`verb.${String(i)}`] !== undefined; i++) {
      if (values[`verb.${String(i)}`] === BRAIN_VERBS.offset && values[`verb.${String(i)}.2`] === -1) values[`verb.${String(i)}.1`] = (values[`verb.${String(i)}.1`] ?? 0) + 1e-9;
    }
    return { ...out, values };
  } });
  await expect(pouncerWorld(asLaw(high), 'pounce')).rejects.toThrow(/tick \d+/u);
}, 120_000);
