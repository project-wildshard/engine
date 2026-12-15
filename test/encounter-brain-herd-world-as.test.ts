import { expect, test } from 'vitest';
import type { SimHost } from '@wildshard/engine/sim';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { herdLawModule } from './helpers/herdLawModule';
import { herdBrain } from './helpers/herdLawReference';
import { counted, herdWorld } from './helpers/herdWorld';

// HOST-AUDIT HA18 (lane elites-4): Nalati's argymaq in a room, from its product, run by his old projection and by the
// law as Nalati writes it (behaviour/argymaqBrain.as, test/helpers/herdLawModule.ts), compiled over the brain row and
// lent beside the product's modules: tick for tick through his display, charge, phase two and beating, saved mid-fight
// and stood again, and the old projection's save stood under it (test/helpers/herdWorld.ts).
const AS = await herdLawModule(herdBrain('argymaq.law'));
const asLaw = (seen = { leads: 0 }) => (host: SimHost): BrainProgram => {
  // the law's module is lent to a scope of its own under the host's (the host's scope holds the product's loan)
  const scope = host.scope.child('argymaq-law');
  AS.lend(scope);
  return counted(ReturnProgram.native({ scope } as unknown as SimHost, AS.row), seen);
};

test('HA18 herd: argymaq run by his AS law displays and charges as the old projection does; its save stands', async () => {
  expect((await herdWorld(asLaw(), 'display')).lanes).toBeGreaterThan(0);
  expect((await herdWorld(asLaw(), 'display', {}, true)).savedAt).toBeGreaterThan(0);
}, 120_000);

test('HA18 herd: his AS law leads the herd off in phase two and is beaten as the old projection is', async () => {
  const seen = { leads: 0 };
  expect((await herdWorld(asLaw(seen), 'beaten')).beaten).toBe(true);
  expect(seen.leads).toBeGreaterThan(0);
}, 120_000);
