import { expect, test } from 'vitest';
import { elitesWorld } from './helpers/elitesWorld';

// HOST-AUDIT HA17 (lane ha17-9): Nalati built with `mounts` off (the `riding.elites` and `riding.elites-ready` rows) and on
// (no rows; server/world's `elites` names the same four fields), tick for tick with saves (test/helpers/elitesWorld.ts).
// The builds are local: WS_ELITES_OFF and WS_ELITES_ON name their folders, so CI, which has neither, skips this file.
const off = process.env['WS_ELITES_OFF'], on = process.env['WS_ELITES_ON'];
const folders = off === undefined || on === undefined ? undefined : { old: off, plan: on };

test.skipIf(folders === undefined)('HA17 elites: the on build\'s plan plays the off build\'s rows, saved and stood again', async () => {
  const story = await elitesWorld(false, folders);
  expect(story.ticks).toBe(180);
  expect(story.lanes).toBeGreaterThan(0);
}, 60_000);

test.skipIf(folders === undefined)('HA17 elites: the off build\'s save stands in the on build', async () => {
  expect((await elitesWorld(false, folders, { across: true })).ticks).toBe(180);
}, 60_000);
