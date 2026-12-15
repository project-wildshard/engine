import { expect, test } from 'vitest';
import { BRAIN_VERBS } from '@wildshard/format/encounterBrain';
import type { SimHost } from '@wildshard/engine/sim';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { windLawModule } from './helpers/windLawModule';
import { windBrain } from './helpers/windLawReference';
import { windRows, windWorld } from './helpers/windWorld';

// HOST-AUDIT HA18 (lane elites): Nalati's wind elite in a room, from its product, flown by its old law and by the law as
// Nalati writes it (behaviour/windBrain.as, test/helpers/windLawModule.ts), compiled over the product's own rows and
// lent beside the product's modules: tick for tick through a storm's fight, saved mid-tell and stood again
// (test/helpers/windWorld.ts).
const rows = await windRows(), AS = await windLawModule(rows, windBrain(rows, 'qyran.wind'));

const asLaw = (wrap: (program: BrainProgram) => BrainProgram = program => program) => () => (host: SimHost): BrainProgram => {
  // the law's module is lent to a scope of its own under the host's (the host's scope holds the product's loan)
  const scope = host.scope.child('wind-law');
  AS.lend(scope);
  return wrap(ReturnProgram.native({ scope, groundHeightAt: (x: number, z: number) => host.groundHeightAt(x, z) } as unknown as SimHost, AS.row));
};

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 wind: a deliberate break in the AS law turns the compare red', async () => {
  // its yaw a hair off as it turns to stoop
  const turned = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random), values = { ...out.values };
    for (let i = 0; values[`verb.${String(i)}`] !== undefined; i++) if (values[`verb.${String(i)}`] === BRAIN_VERBS.yaw) values[`verb.${String(i)}.1`] = (values[`verb.${String(i)}.1`] ?? 0) + 1e-9;
    return { ...out, values };
  } });
  await expect(windWorld(asLaw(turned))).rejects.toThrow(/tick \d+/u);
}, 300_000);
