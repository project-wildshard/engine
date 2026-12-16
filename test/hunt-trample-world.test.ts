import { expect, test } from 'vitest';
import { huntTrampleReference } from './helpers/huntTrampleReference';
import { huntWorld } from './helpers/huntWorld';

// HOST-AUDIT HA17 (lane ha17-7): Nalati's hunt bodies press the grass through the `riding.hunt` host's own loop and
// through the trample law's TS reference (lent to the pinned product), tick for tick: every body, the streams, the
// player, every word said and every hunt body's memory; the law's world saved mid-walk and stood again
// (test/helpers/huntWorld.ts). J295: one play a file.
test('HA17 hunt: the trample law plays the host tick for tick, saved and stood again', async () => {
  const seen = { calls: 0, bodies: 0, pushes: 0 };
  const story = await huntWorld(() => huntTrampleReference(seen));
  expect(story.ticks).toBe(160);
  // one call a frame carried every body, and the herd pressed the grass
  expect(seen.calls).toBeGreaterThan(0);
  expect(seen.bodies / seen.calls).toBeGreaterThan(8);
  expect(seen.pushes).toBeGreaterThan(0);
}, 60_000);
