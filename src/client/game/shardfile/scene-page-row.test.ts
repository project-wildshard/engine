import { beforeAll, expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { installAssetTables } from '@wildshard/engine/boot/tables';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { ShardContext } from '../shard/context';
import type { ForestPage } from './forestPage';
import type { CaveInterior } from './caveInterior';
import { CLIENT_FEATURES } from './clientPlan';
import { FOREST_PAGE_PORTS, enterClientForestPage, installClientForestPage, type ForestPagePorts, type ScenePageRow } from './clientForestPage';

// HOST-AUDIT HA12 (ha12-3): the generic `world.scene-page` row draws what `world.forest-page` drew. Pixel diffs are noisy
// (the dev camera drifts, ha7), so this compares the inputs every drawing port receives, from either row, call by call.
beforeAll(() => { installAssetTables({ bytes: {}, versions: {}, music: {}, sfx: {}, packs: {} }); });

const interior = { file: 'world/interiors/one.json', cap: { shard: null, grid: { through: 4096, max: 1024 } }, spots: { ranged: 'one.ranged', zone: 'inside', fade: 3, max: 2 } };
const forest = { kind: 'world.forest-page', file: 'world/biome-pages/one.json', cave: interior } as const satisfies ClientFeatureRow;
const scene = { kind: 'world.scene-page', file: 'world/biome-pages/one.json', interior } as const satisfies ScenePageRow;

async function drawn(row: typeof forest | typeof scene): Promise<unknown[]> {
  const scope = new Scope('page.entered'), log: unknown[] = [];
  const page = {} as ForestPage, cave = {} as CaveInterior, rows = {} as ForestPage['rows'];
  Object.assign(rows, { id: 'one.page' });
  Object.assign(page, { rows, finish: () => { log.push(['finish']); return Promise.resolve(); }, update: (dt: number) => { log.push(['update', dt]); } });
  Object.assign(cave, { fx: [], shell: ['shell'], buildFx: () => { log.push(['fx']); }, roofPatch: () => ['roof'], cutRows: () => ['cut'],
    spots: () => [{ x: 1, z: 2, r: 3 }, { x: 4, z: 5, r: 6 }, { x: 7, z: 8, r: 9 }], presentFrame: (time: number) => { log.push(['cave-frame', time]); } });
  const ambience = { addSpot: (spot: unknown) => { log.push(['spot', spot]); } };
  const ports: ForestPagePorts = { ...FOREST_PAGE_PORTS, preloadWaterRipples: () => Promise.resolve(),
    prepareForestPageLooks: (_ctx, input) => { log.push(['looks', input]); return Promise.resolve(); },
    preparePageWater: input => { log.push(['water', input]); return Promise.resolve(); }, bindPageWater: (_ctx, input) => { log.push(['bind', input]); },
    library: (_product, name) => { log.push(['library', name]); return Promise.resolve({ name } as Awaited<ReturnType<ForestPagePorts['library']>>); },
    runtimeLookMaterials: (_ctx, _shardfile, _late, names) => { log.push(['materials', names]); return Promise.resolve({} as Awaited<ReturnType<ForestPagePorts['runtimeLookMaterials']>>); },
    lendLooks: () => { log.push(['lend']); },
    prepareForestPage: (_ctx, input) => { log.push(['page', input]); return Promise.resolve(page); },
    placeForestPageModels: (_ctx, id) => { log.push(['models', id]); return Promise.resolve(); },
    loadCave: (input, cap) => { log.push(['cave', input, cap]); return Promise.resolve(cave); },
    punchPageTerrain: (_ctx, cuts) => { log.push(['cuts', cuts]); return Promise.resolve(); },
    publishEntryOwner: (_scope, kind, id) => { log.push(['publish', kind, id]); },
    entryOwner: ((_scope: Scope, kind: string, id: string) => { log.push(['owner', kind, id]); return cave; }) as ForestPagePorts['entryOwner'],
    rangedPage: ((_scope: Scope, id: string) => { log.push(['ranged', id]); return { ambience }; }) as unknown as ForestPagePorts['rangedPage'],
  };
  const runtime = { world: { registry: { add: (entry: { id: string; colliders?: unknown }) => { log.push(['register', entry.id, entry.colliders]); } }, sky: {} }, hooks: {} as { worldUpdate?: (dt: number, time: number) => void } };
  const ctx = {} as ShardContext;
  Object.assign(ctx, { scope, product: { slug: 'one', shardfile: {}, json: (file: string) => { log.push(['read', file]); return Promise.resolve({ id: 'one.page', file, water: { file }, wildlife: 'wild' }); } }, game: { runtime } });
  await installClientForestPage(ctx, row, ports);
  runtime.hooks.worldUpdate?.(0.5, 7);
  await enterClientForestPage(ctx, row, ports);
  scope.dispose();
  return log;
}

test('the scene-page row draws the same inputs as the forest-page row', async () => {
  const before = await drawn(forest), after = await drawn(scene);
  expect(before.length).toBeGreaterThan(20);
  expect(before.filter(entry => (entry as unknown[])[0] === 'cave').map(entry => ((entry as unknown[])[1] as { file: string }).file)).toEqual([interior.file]);
  expect(before.filter(entry => (entry as unknown[])[0] === 'spot')).toHaveLength(2);
  expect(after).toEqual(before);
});

test('the scene-page row installs where the forest-page row did', () => {
  const { install: _a, play: forestPlay, ...forestStep } = CLIENT_FEATURES['world.forest-page'];
  const { install: _b, play: scenePlay, ...sceneStep } = CLIENT_FEATURES['world.scene-page'];
  expect(sceneStep).toEqual(forestStep);
  expect(scenePlay?.rank).toBe(forestPlay?.rank);
});
