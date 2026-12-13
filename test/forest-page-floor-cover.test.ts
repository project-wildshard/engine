import { beforeAll, expect, test } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import { installAssetTables } from '@wildshard/engine/boot/tables';
import { legacyDouble } from '../src/test/engine/FakeGame';
import type { ShardContext } from '../src/client/game/shard/context';
import type { WorldScenePlacementRow } from '@wildshard/format/worldScenePlacement';
import type { ForestPageRows } from '@wildshard/format/forestPage';
import { SceneHandles } from '../src/client/game/shardfile/sceneHandles';
import { WorldScenePlacement } from '../src/client/game/shardfile/worldScenePlacement';
import { tileForestPageWorld } from '../src/client/game/shardfile/forestPage';

beforeAll(() => { installAssetTables({ bytes: {}, versions: {}, music: {}, sfx: {}, packs: {} }); });

// HOST-AUDIT HA12 (lane floor-play): one zone's floor switch drops its forest page's `ground` and writes the floor's six
// kinds as celled `world/scenes` placements. A play page entered the page, tiled its landmarks and props, and nothing
// ever named the floor placements, so none of their copies drew (dev, and staging r29). The rows here are that zone's
// shape: a desktop floor kind culled by 32 m cells over copies on two tiles, a prop, and a placement another host owns.
const pose = (x: number, z: number) => ({ x, y: 0, z, yxz: { yaw: 0, scale: 1, pitch: 0, roll: 0 } });
function row(id: string, cull: WorldScenePlacementRow['cull']): WorldScenePlacementRow {
  return { id, model: id, draw: 'instanced', poses: [pose(-200, -80), pose(-190, -80), pose(150, 120)], ...(cull === undefined ? {} : { cull }) } as WorldScenePlacementRow;
}
const FLOOR = { far: 114, view: 'forest', cells: { size: 32, pad: 2.5 } } as const;
const PROP = { far: 700, view: 'forest' } as const;

function handles(scope: Scope): SceneHandles {
  const out = new SceneHandles(), ctx = legacyDouble<ShardContext>({ scope });
  const catalogue = { model: (key: string) => ({ id: key }) as unknown as ReturnType<ConstructorParameters<typeof WorldScenePlacement>[2]['model']>, reach: () => 0 };
  for (const placement of [row('props.rocks', PROP), row('undergrowth.desktop.ferns', FLOOR), row('undergrowth.desktop.moss', FLOOR), row('cabins.desktop.0', undefined)])
    out.publish(placement.id, new WorldScenePlacement(ctx, placement, catalogue, scope, new Map(), []));
  return out;
}
const page = (ground: boolean): Pick<ForestPageRows, 'landmarks' | 'props' | 'ground'> => ({ landmarks: [], props: ['props.rocks'],
  ...(ground ? { ground: {} as NonNullable<ForestPageRows['ground']> } : {}) });

test('a forest page with no ground of its own tiles the celled floor placements after its props', async () => {
  const scope = new Scope('floor-cover'), resources = handles(scope);
  try {
    await tileForestPageWorld(resources, page(false), 'desktop', () => Promise.resolve());
    expect(resources.tiled().map(content => content.id)).toEqual(['props.rocks', 'undergrowth.desktop.ferns', 'undergrowth.desktop.moss']);
    // the tile driver attaches each floor kind's copies on the tiles they stand on (both ends of the page)
    const ferns = resources.tiled().find(content => content.id === 'undergrowth.desktop.ferns');
    expect([...ferns?.tiles() ?? []].length).toBe(2);
    // a placement another host owns (no cells) is left to it
    expect(resources.has('cabins.desktop.0.root')).toBe(false);
  } finally { scope.dispose(); }
});

test('a forest page that draws its own ground leaves celled placements alone', async () => {
  const scope = new Scope('floor-ground'), resources = handles(scope);
  try {
    await tileForestPageWorld(resources, page(true), 'desktop', () => Promise.resolve());
    expect(resources.tiled().map(content => content.id)).toEqual(['props.rocks']);
  } finally { scope.dispose(); }
});
