import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { howlerWorld } from './helpers/howlerWorld';

// HOST-AUDIT HA18 (lane elites-3): Nalati built with `elites` on (WS_HA_PORTS=elites, format plan/elites-3) against
// Nalati built with it off. The on build's Kokbori runs by her encounter row's brain, her law folded into the mounts
// module beside the wind's and Aqbars' (`nalati.mounts.projection`, behaviour/mountsElites.as); the off build's by her
// old kernel. Each play runs both tick for tick, the on build saved mid-fight and stood again (test/helpers/howlerWorld.ts).
// It runs where the builds are named (WS_NALATI_ELITES_ON, WS_NALATI_ELITES_OFF): until Nalati uploads with `elites` on,
// CI has no such build.
const ON = process.env['WS_NALATI_ELITES_ON'], OFF = process.env['WS_NALATI_ELITES_OFF'];
const named = ON === undefined || OFF === undefined, folders = { old: OFF ?? '', brain: ON ?? '' };

test.skipIf(named)('HA18 howler: the elites-on build plays the elites-off build tick for tick, her howls saved mid-howl', async () => {
  const on = await loadHeadlessFolder(ON ?? ''), off = await loadHeadlessFolder(OFF ?? '');
  const howler = (rows: typeof on.shardfile.encounters) => rows.find(row => row.brain?.howler === true);
  expect(howler(on.shardfile.encounters)).toMatchObject({ entity: 'kokbori', brain: { program: 'nalati.mounts.projection', verbs: 10, shares: { outputCapacity: 96 } } });
  expect(howler(off.shardfile.encounters)).toBeUndefined();
  const story = await howlerWorld(undefined, 'howl', folders);
  expect(story.closed).toBeGreaterThan(0);
  expect(story.broken).toBeGreaterThan(0);
}, 300_000);

test.skipIf(named)('HA18 howler: on against off, her phase two, hunt, leash and fall', async () => {
  expect((await howlerWorld(undefined, 'hunt', folders)).bites).toBeGreaterThan(0);
  expect((await howlerWorld(undefined, 'leash', folders)).fell).toBe(true);
}, 300_000);

test.skipIf(named)('HA18 howler: a room the elites-off build saved mid-howl stands in the elites-on build', async () => {
  expect((await howlerWorld(undefined, 'howl', folders, true)).savedAt).toBeGreaterThan(0);
}, 300_000);
