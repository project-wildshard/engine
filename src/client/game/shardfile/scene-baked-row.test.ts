import { expect, test, vi } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { ShardContext } from '../shard/context';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';
import { installClientPhase, pageHomes } from './clientPlan';
import * as baked from './bakedTiles';
import { declaredBakedRows, withSceneBaked } from './sceneBakedRow';

// HOST-AUDIT HA13 (ha13-3): `world/scenes`' declared `bakedTiles` (format 0.118) stand the baked feature with no
// `world.baked` plan row, as the scene's dressing tiers stand the dressing. This compares the installed rows, what the
// baked step is handed and what a native world build reads, from either source, call by call.
type BakedRow = Extract<ClientFeatureRow, { kind: 'world.baked' }>;
const row = { id: 'isle', glb: { file: 'world/isle.glb' }, tiles: { phone: 'p_', desktop: 'd_' }, look: 'isle.ground', drop: 0, meshPrefix: '',
  sky: true, toonDay: false, lightmaps: [], sun: null, instances: null } as unknown as BakedRow['rows'][number];
const named = { kind: 'world.baked', rows: [row] } as const satisfies ClientFeatureRow;
const updates = { kind: 'world.updates', rows: [] } as unknown as ClientFeatureRow;
const product = (bakedTiles: unknown) => ({ has: (name: string) => name === 'world/scenes', section: () => ({ version: 1, steps: [], bakedTiles }) });

test('scene baked rows stand the baked row; none stands nothing; both refuse', () => {
  expect(withSceneBaked([updates], product([row]))).toEqual([updates, named]);
  expect(withSceneBaked([updates, named], product(undefined))).toEqual([updates, named]);
  expect(withSceneBaked([updates], { has: () => false, section: () => { throw new Error('no section'); } })).toEqual([updates]);
  expect(() => withSceneBaked([named], product([row]))).toThrow('Scene baked tiles and a baked plan row both draw the tiles');
});

test('a native world build reads the same rows from either source', () => {
  expect(declaredBakedRows({ features: [named] }, product(undefined))).toEqual([row]);
  expect(declaredBakedRows({ features: [] }, product([row]))).toEqual([row]);
});

async function handed(features: readonly ClientFeatureRow[], bakedTiles: unknown): Promise<unknown[]> {
  const scope = new Scope('scene-baked-row'), log: unknown[] = [];
  const folder = { slug: 'one', shardfile: { runtime: null, budgets: { tier: 'small' } } } as unknown as ShardContext['product'];
  const spy = vi.spyOn(baked, 'installClientBakedTiles').mockImplementation((_ctx, feature) => { log.push(feature); return Promise.resolve(); });
  try {
    await installClientPhase(legacyDouble<ShardContext>({ scope, product: folder }), pageHomes(withSceneBaked(features, product(bakedTiles))), 'world', scope, 'resident');
  } finally { spy.mockRestore(); scope.dispose(); }
  return log;
}

test('the baked step is handed the same rows with or without its plan row', async () => {
  const before = await handed([named], undefined), after = await handed([], [row]);
  expect(before).toEqual([named]);
  expect(after).toEqual(before);
});
