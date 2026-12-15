import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { pouncerWorld } from './helpers/pouncerWorld';

// HOST-AUDIT HA18 (lane elites-2): Nalati built with `elites` on (WS_HA_PORTS=elites, format plan/elites-2) against
// Nalati built with it off. The on build's Aqbars runs by his encounter row's brain, his law folded into the mounts
// module beside the wind elite's (`nalati.mounts.projection`, behaviour/mountsElites.as); the off build's by his old
// kernel. Each play runs both tick for tick, the on build saved mid-fight and stood again (test/helpers/pouncerWorld.ts).
// It runs where the builds are named (WS_NALATI_ELITES_ON, WS_NALATI_ELITES_OFF): until Nalati uploads with `elites` on,
// CI has no such build.
const ON = process.env['WS_NALATI_ELITES_ON'], OFF = process.env['WS_NALATI_ELITES_OFF'];
const named = ON === undefined || OFF === undefined, folders = { old: OFF ?? '', brain: ON ?? '' };

test.skipIf(named)('HA18 pouncer: the elites-on build plays the elites-off build tick for tick, his pounces saved mid-tell', async () => {
  const on = await loadHeadlessFolder(ON ?? ''), off = await loadHeadlessFolder(OFF ?? '');
  const elite = (rows: typeof on.shardfile.encounters) => rows.find(row => row.brain?.elite === true);
  expect(elite(on.shardfile.encounters)).toMatchObject({ entity: 'aqbars', brain: { program: 'nalati.mounts.projection', verbs: 10, shares: { outputCapacity: 96 } } });
  expect(elite(off.shardfile.encounters)).toBeUndefined();
  const story = await pouncerWorld(undefined, 'pounce', folders);
  expect(story.tells).toBeGreaterThan(1);
  expect(story.opened).toBeGreaterThan(0);
}, 300_000);

test.skipIf(named)('HA18 pouncer: on against off, his swipes, phase two, leash and fall', async () => {
  expect((await pouncerWorld(undefined, 'swipe', folders)).phase2).toBe(true);
  expect((await pouncerWorld(undefined, 'leash', folders)).fell).toBe(true);
}, 300_000);

test.skipIf(named)('HA18 pouncer: a room the elites-off build saved mid-tell stands in the elites-on build', async () => {
  expect((await pouncerWorld(undefined, 'pounce', folders, true)).savedAt).toBeGreaterThan(0);
}, 300_000);
