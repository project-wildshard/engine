import { expect, test } from 'vitest';
import { huntTrampleReference } from './helpers/huntTrampleReference';
import { huntWorld } from './helpers/huntWorld';

// HOST-AUDIT HA17 (lane ha17-7): a room the `riding.hunt` host saved (its own trample loop) stands under the trample
// law and plays on as the host's own world does (test/helpers/huntWorld.ts). J295: one play a file.
test('HA17 hunt: the host\'s own save stands under the trample law', async () => {
  const story = await huntWorld(() => huntTrampleReference(), { across: true });
  expect(story.ticks).toBe(160);
}, 60_000);
