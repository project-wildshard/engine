import { expect, test } from 'vitest';
import type { SimHost } from '@wildshard/engine/sim';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { howlerLawModule } from './helpers/howlerLawModule';
import { howlerBrain } from './helpers/howlerLawReference';
import { howlerRows, howlerWorld } from './helpers/howlerWorld';

// HOST-AUDIT HA18 (lane elites-3): Nalati's Kokbori in a room, from its product, run by her old kernel and by the law as
// Nalati writes it (behaviour/kokboriBrain.as, test/helpers/howlerLawModule.ts), compiled over the product's own rows
// and lent beside the product's modules: tick for tick through her howls, phase two, leash and fall, saved mid-fight and
// stood again (test/helpers/howlerWorld.ts).
const rows = await howlerRows(), AS = await howlerLawModule(rows, howlerBrain(rows, 'kokbori.law'));

const asLaw = () => () => (host: SimHost): BrainProgram => {
  // the law's module is lent to a scope of its own under the host's (the host's scope holds the product's loan)
  const scope = host.scope.child('kokbori-law');
  AS.lend(scope);
  return ReturnProgram.native({ scope, groundHeightAt: (x: number, z: number) => host.groundHeightAt(x, z) } as unknown as SimHost, AS.row);
};

// J295 (lane f114): one play a file, cut to the checkpoint it proves (PlayCut, test/helpers/sameWorld.ts); its ticks
// are the pinned product's.
test('HA18 howler: Kokbori run by her AS law howls as the old law does, saved mid-howl and stood again', async () => {
  const story = await howlerWorld(asLaw(), 'howl', {}, false, { stop: 430 });
  expect(story.closed).toBeGreaterThan(0);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);
