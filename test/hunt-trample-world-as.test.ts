import { expect, test } from 'vitest';
import { huntTrampleReference } from './helpers/huntTrampleReference';
import { huntWorld } from './helpers/huntWorld';

// HOST-AUDIT HA17 (lane ha17-8): Nalati built with `mounts` off (the `riding.hunt` row, its frame's own trample loop) and
// on (no row; server/world's `hunt` names the config and the pasture module, whose AS twin answers `huntTrample`), tick
// for tick with saves both ways (test/helpers/huntWorld.ts); and the on build's AS twin against the TS reference lent to
// the same build. The builds are local: WS_HUNT_OFF and WS_HUNT_ON name their folders, so CI, which has neither, skips
// this file.
const off = process.env['WS_HUNT_OFF'] ?? '', on = process.env['WS_HUNT_ON'] ?? '';
const ready = off !== '' && on !== '';

test.skipIf(!ready)('HA17 hunt: the on build\'s AS trample plays the off build\'s host, saved and stood again', async () => {
  expect((await huntWorld(undefined, {}, { old: off, law: on })).ticks).toBe(160);
}, 60_000);

test.skipIf(!ready)('HA17 hunt: the off build\'s save stands in the on build', async () => {
  expect((await huntWorld(undefined, { across: true }, { old: off, law: on })).ticks).toBe(160);
}, 60_000);

test.skipIf(!ready)('HA17 hunt: the AS trample plays the TS reference lent to the same build', async () => {
  const seen = { calls: 0, bodies: 0, pushes: 0 };
  expect((await huntWorld(undefined, {}, { old: on, law: on, oldLent: () => huntTrampleReference(seen) })).ticks).toBe(160);
  expect(seen.pushes).toBeGreaterThan(0);
}, 60_000);
