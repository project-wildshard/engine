import { expect, test } from 'vitest';
import { environmentReference, NALATI_ENVIRONMENT } from './helpers/environmentLawReference';
import { environmentWorld } from './helpers/environmentWorld';

// HOST-AUDIT HA17 (lane ha17-5): Nalati's environment run by the `riding.environment` host's row and by its brain's TS
// reference law (lent to the pinned product), tick for tick: every body, the streams, the player, every word said and
// what the stallion senses through the environment; the brain's world saved mid-sneak and stood again
// (test/helpers/environmentWorld.ts). J295: one play a file.
test('HA17 environment: the brain plays the host row tick for tick, saved and stood again', async () => {
  const seen = { winds: 0, heights: 0, trampled: 0 };
  const story = await environmentWorld(() => environmentReference(NALATI_ENVIRONMENT, seen));
  expect(story.ticks).toBe(180);
  // the brain's world and its stood world each asked the wind once; the grass on every read
  expect(seen.winds).toBe(2);
  expect(seen.heights).toBeGreaterThan(0);
  expect(seen.trampled).toBeGreaterThan(0);
}, 60_000);
