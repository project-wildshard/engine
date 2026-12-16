import { expect, test } from 'vitest';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import { MEADOW_FILE, populationFieldFile } from '../../../shared/game/shardfile/populationFieldFile';
import type { ShardContext } from '../shard/context';
import { CLIENT_FEATURES } from './clientPlan';
import { installMeadowRow, type PageMeadow } from './clientMeadow';

// HOST-AUDIT HA13 (ha13): the generic `world.grass-field` row draws what `world.meadow` drew. Pixel diffs are noisy (the
// dev camera drifts, ha7), so this compares what the drawing step receives from either row, call by call.
const file = 'world/population-fields/one.json';
const meadow = { kind: 'world.meadow', file } as const satisfies ClientFeatureRow;
const grass = { kind: 'world.grass-field', file } as const satisfies Extract<ClientFeatureRow, { kind: 'world.grass-field' }>;

async function drawn(row: typeof meadow | typeof grass): Promise<unknown[]> {
  const log: unknown[] = [], objects: Record<string, unknown> = {};
  const ctx = {} as ShardContext;
  Object.assign(ctx, { product: { json: (name: string) => { log.push(['read', name]); return Promise.resolve({ world: { grass: name } }); } },
    game: { runtime: { objects } } });
  await installMeadowRow(ctx, row, (_ctx, input) => {
    log.push(['draw', input]);
    return Promise.resolve({ grass: 'grass', particles: 'particles' } as unknown as PageMeadow);
  });
  log.push(['objects', objects]);
  return log;
}

test('the grass-field row draws the same inputs as the meadow row', async () => {
  const before = await drawn(meadow), after = await drawn(grass);
  expect(before).toEqual([['read', file], ['draw', { world: { grass: file } }], ['objects', { grass: 'grass', particles: 'particles' }]]);
  expect(after).toEqual(before);
});

test('the grass-field row installs where the meadow row did', () => {
  const { install: _a, ...meadowStep } = CLIENT_FEATURES['world.meadow'];
  const { install: _b, ...grassStep } = CLIENT_FEATURES['world.grass-field'];
  expect(grassStep).toEqual(meadowStep);
});

test('the server reads the population field the plan row names', () => {
  const product = (features: readonly unknown[] | null) => ({ has: (name: string) => name === 'client/plan' && features !== null, section: () => ({ version: 1, features }) });
  expect(populationFieldFile(product([{ kind: 'world.grass-field', file }]))).toBe(file);
  expect(populationFieldFile(product([{ kind: 'world.meadow', file: MEADOW_FILE }]))).toBe(MEADOW_FILE);
  expect(populationFieldFile(product([{ kind: 'world.scenes' }]))).toBe(MEADOW_FILE);
  expect(populationFieldFile(product(null))).toBe(MEADOW_FILE);
});
