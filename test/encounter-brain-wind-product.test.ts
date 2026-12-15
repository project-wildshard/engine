import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { windWorld } from './helpers/windWorld';

// HOST-AUDIT HA18 (lane elites): Nalati built with `elites` on (WS_HA_PORTS=elites, format plan/elites) against Nalati
// built with it off. The on build's wind elite, Qyran, flies by his encounter row's brain, his law folded into the mounts
// module (`nalati.mounts.projection`, behaviour/mountsWind.as); the off build's by the old law. The room's storm fight
// plays both tick for tick, the on build saved mid-tell and stood again (test/helpers/windWorld.ts). It runs where the
// builds are named (WS_NALATI_ELITES_ON, WS_NALATI_ELITES_OFF): until Nalati uploads with `elites` on, CI has no such build.
const ON = process.env['WS_NALATI_ELITES_ON'], OFF = process.env['WS_NALATI_ELITES_OFF'];

test.skipIf(ON === undefined || OFF === undefined)('HA18 wind: the elites-on build plays the elites-off build tick for tick, saved mid-tell', async () => {
  const on = await loadHeadlessFolder(ON ?? ''), off = await loadHeadlessFolder(OFF ?? '');
  const wind = (rows: typeof on.shardfile.encounters) => rows.find(row => row.brain?.wind === true);
  expect(wind(on.shardfile.encounters)).toMatchObject({ entity: 'qyran', brain: { program: 'nalati.mounts.projection', verbs: 10, shares: { outputCapacity: 96 } } });
  expect(wind(off.shardfile.encounters)).toBeUndefined();
  const story = await windWorld(undefined, { old: OFF ?? '', brain: ON ?? '' });
  expect(story.tells).toBeGreaterThan(0);
  expect(story.fell).toBe(true);
  console.info(JSON.stringify({ story: 'elites wind product', ...story }));
}, 900_000);

test.skipIf(ON === undefined || OFF === undefined)('HA18 wind: a room the elites-off build saved mid-tell stands in the elites-on build', async () => {
  const story = await windWorld(undefined, { old: OFF ?? '', brain: ON ?? '' }, true);
  expect(story.savedAt).toBeGreaterThan(0);
  expect(story.fell).toBe(true);
}, 900_000);
