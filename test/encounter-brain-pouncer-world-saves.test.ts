import { expect, test } from 'vitest';
import { BRAIN_VERBS } from '@wildshard/format/encounterBrain';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import type { SimHost } from '@wildshard/engine/sim';
import { pouncerReference, type PouncerRows } from './helpers/pouncerLawReference';
import { pouncerWorld } from './helpers/pouncerWorld';

// HOST-AUDIT HA18 (lane elites-2): Nalati's Aqbars in a room, from its product, run by his old kernel (StalkerBrain's
// pouncer) and by the same law as a lent brain (test/helpers/pouncerLawReference.ts), tick for tick: every body, his
// row, the streams, the player and every word said; the brain's world saved mid-fight and stood again plays on alike
// (test/helpers/pouncerWorld.ts). This file: the leash, a room the old kernel saved, and the breaks (the pounce and swipe plays are -world).
const reference = (wrap: (program: BrainProgram) => BrainProgram = program => program) => (rows: PouncerRows) => (host: SimHost) =>
  wrap(pouncerReference(rows, (x, z) => host.groundHeightAt(x, z)));

test('HA18 pouncer: a room the old kernel saved mid-tell stands under the brain and plays on alike', async () => {
  // a live room across the switch: its member's keeper is the old kernel's columns, the brain's memory takes them
  const story = await pouncerWorld(reference(), 'pounce', {}, true);
  expect(story.savedAt).toBeGreaterThan(0);
}, 120_000);

test('HA18 pouncer: a deliberate break in the brain turns the compare red', async () => {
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
  let dropped = false;
  const late = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    if (dropped || signal !== 'think' || out.values['p.st'] !== 5 || observations['p.st'] === 5) return out;
    dropped = true;
    return { values: Object.fromEntries(Object.entries(observations).filter(([name]) => name.startsWith('p.'))), accept: out.accept };
  } });
  await expect(pouncerWorld(reference(late), 'swipe')).rejects.toThrow(/tick \d+/u);
}, 120_000);

test('HA18 pouncer: he leashes home and falls, saved on the way home', async () => {
  const story = await pouncerWorld(reference(), 'leash');
  expect(story.leashed).toBe(true);
  expect(story.fell).toBe(true);
}, 120_000);
