import { expect, test } from 'vitest';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import { populationFieldFile } from '../../../shared/game/shardfile/populationFieldFile';
import type { ShardContext } from '../shard/context';
import { CLIENT_FEATURES } from './clientPlan';
import { installMeadowRow, type PageMeadow } from './clientMeadow';

// HOST-AUDIT HA13 (ha13): the generic `world.grass-field` row draws the population field it names; the `world.meadow` row
// it replaced is deleted. Pixel diffs are noisy (ha7), so this checks what the drawing step receives, call by call.
const file = 'world/population-fields/one.json';
const grass = { kind: 'world.grass-field', file } as const satisfies Extract<ClientFeatureRow, { kind: 'world.grass-field' }>;

test('the grass-field row draws the field it names', async () => {
  const log: unknown[] = [], objects: Record<string, unknown> = {}, ctx = {} as ShardContext;
  Object.assign(ctx, { product: { json: (name: string) => { log.push(['read', name]); return Promise.resolve({ world: { grass: name } }); } },
    game: { runtime: { objects } } });
  await installMeadowRow(ctx, grass, (_ctx, input) => { log.push(['draw', input]); return Promise.resolve({ grass: 'grass', particles: 'particles' } as unknown as PageMeadow); });
  expect(log).toEqual([['read', file], ['draw', { world: { grass: file } }]]);
  expect(objects).toEqual({ grass: 'grass', particles: 'particles' });
  await expect(installMeadowRow(ctx, { kind: 'world.meadow', file } as unknown as typeof grass, () => Promise.reject(new Error('drawn')))).rejects.toThrow('Invalid meadow feature');
});

test('the grass-field row installs in the world phase; the meadow kind is gone', () => {
  const { install: _a, ...step } = CLIENT_FEATURES['world.grass-field'];
  expect(step).toEqual({ phase: 'world', rank: 46, lifetime: 'entered', sections: [] });
  expect(Object.hasOwn(CLIENT_FEATURES, 'world.meadow')).toBe(false);
});

test('the server reads only the population field the grass row names', () => {
  const product = (features: readonly unknown[] | null) => ({ has: (name: string) => name === 'client/plan' && features !== null, section: () => ({ version: 1, features }) });
  expect(populationFieldFile(product([{ kind: 'world.grass-field', file }]))).toBe(file);
  expect(populationFieldFile(product([{ kind: 'world.meadow', file: 'world/meadow.json' }]))).toBeUndefined();
  expect(populationFieldFile(product(null))).toBeUndefined();
});
