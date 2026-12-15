import { expect, test } from 'vitest';
import { BRAIN_VERBS } from '@wildshard/format/encounterBrain';
import type { BrainProgram } from '../src/server/engine/ai/encounterBrain';
import { windReference } from './helpers/windLawReference';
import { windWorld } from './helpers/windWorld';

// HOST-AUDIT HA18 (lane elites): Nalati's wind elite in a room, from its product, flown by its old law (DiverBrain's
// wind pattern) and by the same law as a lent brain (test/helpers/windLawReference.ts), tick for tick through a storm's
// fight: every body, Qyran's row, the streams, the player and every word said; the brain's world saved mid-fight and
// stood again plays on alike (test/helpers/windWorld.ts).
test('HA18 wind: the room\'s wind elite flown by its brain plays the old law tick for tick, saved and stood again mid-fight', async () => {
  const story = await windWorld(rows => () => windReference(rows));
  expect(story.tells).toBeGreaterThan(0);
  expect(story.grounded).toBeGreaterThan(0);
  expect(story.fell).toBe(true);
  console.info(JSON.stringify({ story: 'elites wind world', ...story }));
}, 300_000);

test('HA18 wind: a room the old law saved mid-tell stands under the brain and plays on alike', async () => {
  // a live room across the switch: its save is version 1 (DiverBrain's wind columns), the brain's memory takes them
  const story = await windWorld(rows => () => windReference(rows), {}, true);
  expect(story.savedAt).toBeGreaterThan(0);
  expect(story.fell).toBe(true);
}, 300_000);

test('HA18 wind: a deliberate break in the brain turns the compare red', async () => {
  // his height marked a nanometre high as he soars
  const high = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random), values = { ...out.values };
    for (let i = 0; values[`verb.${String(i)}`] !== undefined; i++) {
      if (signal === 'update' && values[`verb.${String(i)}`] === BRAIN_VERBS.mark && values[`verb.${String(i)}.1`] === 0) values[`verb.${String(i)}.2`] = (values[`verb.${String(i)}.2`] ?? 0) + 1e-9;
    }
    return { ...out, values };
  } });
  await expect(windWorld(rows => () => high(windReference(rows)))).rejects.toThrow(/tick \d+/u);
  // the stoop's cooldown drawn half a second long: the next tell comes late
  const late = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    return signal === 'update' && (observations['stage'] ?? 0) >= 2 ? { ...out, values: { ...out.values, 'w.stoopT': (out.values['w.stoopT'] ?? 0) + .5 } } : out;
  } });
  await expect(windWorld(rows => () => late(windReference(rows)))).rejects.toThrow(/tick \d+/u);
}, 300_000);
