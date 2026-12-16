import { expect, test } from 'vitest';
import { environmentWorld } from './helpers/environmentWorld';

// HOST-AUDIT HA17 (lane ha17-5): Nalati built with `mounts` off (the `riding.environment` row) and on (no row; the plan's
// `environment` names the admission module, whose AS law, behaviour/grassEnvironment.as, answers), tick for tick with
// saves (test/helpers/environmentWorld.ts). The builds are local: WS_ENVIRONMENT_OFF and WS_ENVIRONMENT_ON name their
// folders, so CI, which has neither, skips this file.
const off = process.env['WS_ENVIRONMENT_OFF'], on = process.env['WS_ENVIRONMENT_ON'];
const folders = off === undefined || on === undefined ? undefined : { old: off, brain: on };

test.skipIf(folders === undefined)('HA17 environment: the on build\'s AS law plays the off build\'s row, saved and stood again', async () => {
  expect((await environmentWorld(undefined, folders)).ticks).toBe(180);
}, 60_000);

test.skipIf(folders === undefined)('HA17 environment: the off build\'s save stands in the on build', async () => {
  expect((await environmentWorld(undefined, folders, { across: true })).ticks).toBe(180);
}, 60_000);
