import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { herdWorld } from './helpers/herdWorld';

// HOST-AUDIT HA18 (lane elites-4): Nalati built with `elites` on (WS_HA_PORTS=elites) against Nalati built with it off.
// The on build's argymaq runs by his encounter row's brain, his law folded into the mounts module beside the other three
// elites' (`nalati.mounts.projection`, behaviour/mountsElites.as); the off build's by the old projection. Each play runs
// both tick for tick, the on build saved mid-fight and stood again (test/helpers/herdWorld.ts). It runs where the builds
// are named (WS_NALATI_ELITES_ON, WS_NALATI_ELITES_OFF): until Nalati uploads with `elites` on, CI has no such build.
const ON = process.env['WS_NALATI_ELITES_ON'], OFF = process.env['WS_NALATI_ELITES_OFF'];
const named = ON === undefined || OFF === undefined, folders = { old: OFF ?? '', brain: ON ?? '' };

test.skipIf(named)('HA18 herd: the elites-on build plays the elites-off build tick for tick, his display saved mid-lane', async () => {
  const on = await loadHeadlessFolder(ON ?? ''), off = await loadHeadlessFolder(OFF ?? '');
  const herd = (rows: typeof on.shardfile.encounters) => rows.find(row => row.brain?.elite === true && row.entity === 'argymaq');
  expect(herd(on.shardfile.encounters)).toMatchObject({ brain: { program: 'nalati.mounts.projection', verbs: 10, shares: { outputCapacity: 96 } } });
  expect(herd(off.shardfile.encounters)).toBeUndefined();
  expect((await herdWorld(undefined, 'display', folders)).lanes).toBeGreaterThan(0);
}, 300_000);

test.skipIf(named)('HA18 herd: on against off, his phase two and beating; the off build\'s save stands in the on build', async () => {
  expect((await herdWorld(undefined, 'beaten', folders)).beaten).toBe(true);
  expect((await herdWorld(undefined, 'display', folders, true)).savedAt).toBeGreaterThan(0);
}, 300_000);
