import { expect, test } from 'vitest';
import { prepareForestPage } from './forestPage';
import type { ShardContext } from '../shard/context';

// HOST-AUDIT HA12 (D): the forest page's own floor cover (`ground` and its `world/floor.json` layout) is deleted; a shard
// places its floor as `world/scenes` placements. A page that still names one is refused by name, before anything loads.
test('a forest page naming a ground is refused by name', async () => {
  const ctx = {} as ShardContext;
  await expect(prepareForestPage(ctx, { id: 'page', ground: { appearance: 'look/cover.json', layout: 'world/floor.json' } }))
    .rejects.toThrow('Forest page names a ground, deleted (HOST-AUDIT HA12)');
});
