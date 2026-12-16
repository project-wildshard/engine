import { expect, test } from 'vitest';
import { groupsWorld } from './helpers/groupsWorld';

// HOST-AUDIT HA17 (lane ha17-6): Nalati built with `mounts` off (the `riding.groups` row) and on (no row; server/world's
// `groups` names the same rows, run by their guests in the pasture module), tick for tick with saves
// (test/helpers/groupsWorld.ts). The builds are local: WS_GROUPS_OFF and WS_GROUPS_ON name their folders, so CI, which
// has neither, skips this file.
const off = process.env['WS_GROUPS_OFF'], on = process.env['WS_GROUPS_ON'];
const folders = off === undefined || on === undefined ? undefined : { old: off, runner: on };

test.skipIf(folders === undefined)('HA17 groups: the on build\'s runner plays the off build\'s row, saved and stood again', async () => {
  expect((await groupsWorld(undefined, folders)).ticks).toBe(140);
}, 60_000);

test.skipIf(folders === undefined)('HA17 groups: the off build\'s save stands in the on build', async () => {
  expect((await groupsWorld(undefined, folders, { across: true })).ticks).toBe(140);
}, 60_000);
