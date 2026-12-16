import { expect, test } from 'vitest';
import { groupsWorld, sameRows } from './helpers/groupsWorld';

// HOST-AUDIT HA17 (lane ha17-6): a room the `riding.groups` host saved stands under the plan's group runner and plays on as
// the host's own world does (test/helpers/groupsWorld.ts). J295: one play a file.
test('HA17 groups: the host row\'s own save stands under the runner', async () => {
  const story = await groupsWorld(sameRows, {}, { across: true });
  expect(story.ticks).toBe(140);
}, 60_000);
