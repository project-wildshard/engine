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

test('HA18 pouncer: Aqbars run by his AS law tells and pounces as the old law does, saved mid-tell and stood again', async () => {
  const story = await pouncerWorld(asLaw(), 'pounce');
  expect(story.tells).toBeGreaterThan(1);
  expect(story.opened).toBeGreaterThan(0);
}, 120_000);

test('HA18 pouncer: his AS law swipes, goes to phase two and retreats as the old law does', async () => {
  const story = await pouncerWorld(asLaw(), 'swipe');
  expect(story.phase2).toBe(true);
}, 120_000);

test('HA18 pouncer: his AS law leashes home and falls; the old kernel\'s save stands under it', async () => {
  expect((await pouncerWorld(asLaw(), 'leash')).fell).toBe(true);
  expect((await pouncerWorld(asLaw(), 'pounce', {}, true)).savedAt).toBeGreaterThan(0);
}, 120_000);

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
