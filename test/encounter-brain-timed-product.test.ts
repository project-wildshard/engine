import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { timedWorld } from './helpers/timedWorld';

// HOST-AUDIT HA18 (lane nal-fights-2): Nalati built with `timed` on (WS_HA_PORTS=timed, format 0.115) against Nalati
// built with it off. The on build's night patrol runs its encounter row's brain, its law folded into the weather module
// (`nalati.weather.projection`, behaviour/weatherTimed.as); the off build's the old law. The room's night plays both tick
// for tick (4,200 ticks: two kills, the dawn's dissolve), the on build saved mid-line and stood again. It runs where the
// builds are named (WS_NALATI_TIMED_ON, WS_NALATI_TIMED_OFF): until Nalati uploads with `timed` on, CI has no such build.
const ON = process.env['WS_NALATI_TIMED_ON'], OFF = process.env['WS_NALATI_TIMED_OFF'];

test.skipIf(ON === undefined || OFF === undefined)('HA18 timed: the timed-on build plays the timed-off build tick for tick, saved mid-line', async () => {
  const on = await loadHeadlessFolder(ON ?? ''), off = await loadHeadlessFolder(OFF ?? ''), folders = { old: OFF ?? '', brain: ON ?? '' };
  const patrol = (rows: typeof on.shardfile.encounters) => rows.find(row => row.brain?.body?.kind === 'none')?.brain;
  expect(patrol(on.shardfile.encounters)).toMatchObject({ program: 'nalati.weather.projection', verbs: 10, shares: { outputCapacity: 102 } });
  expect(patrol(off.shardfile.encounters)).toBeUndefined();
  const story = await timedWorld(undefined, folders);
  expect(story.kills).toBe(2);
  console.info(JSON.stringify({ story: 'nal-fights-2 timed product', ...story }));
}, 900_000);
