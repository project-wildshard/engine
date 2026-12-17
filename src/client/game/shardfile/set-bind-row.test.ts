import { expect, test, vi } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import type { EngineFeatureRow } from '../../../shared/game/shardfile/engineFeatureRow';
import type { ShardContext } from '../shard/context';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';
import { installClientPhase, pageHomes } from './clientPlan';
import * as places from './clientPlaceSets';
import { withSetBindings } from './setBindRow';

// HOST-AUDIT HA13 (ha13-3): a `world.sets` row's `bind` (format 0.118) stands the named-place binding with no
// `world.bind-sets` plan row, as mover views stand the movers. This compares the installed rows and what the binding
// step is handed from either plan, call by call.
const bind = { placed: ['hut', 'wreck'], groups: [{ id: 'wreck', placed: ['wreck'] }], quest: 'one.quest' };
const rows = [{ place: 'hut', id: 'hut', name: 'Hut', file: 'world/sets/hut.json', pois: [], x: 0, z: 0, r: 4 }];
const sets = { kind: 'world.sets', rows } as const satisfies EngineFeatureRow;
const named = { kind: 'world.bind-sets', ...bind } as const satisfies EngineFeatureRow;
const bound = { ...sets, bind } as unknown as EngineFeatureRow;

test('a sets bind stands the binding row; none stands nothing; both refuse', () => {
  expect(withSetBindings([bound])).toEqual([bound, named]);
  expect(withSetBindings([sets])).toEqual([sets]);
  expect(withSetBindings([sets, named])).toEqual([sets, named]);
  expect(() => withSetBindings([bound, named])).toThrow('Named-place binding is declared twice');
  expect(() => withSetBindings([bound, bound])).toThrow('Named-place binding is declared twice');
});

async function handed(features: readonly EngineFeatureRow[]): Promise<unknown[]> {
  const scope = new Scope('set-bind-row'), log: unknown[] = [];
  const product = { slug: 'one', shardfile: { runtime: null, budgets: { tier: 'small' } } } as unknown as ShardContext['product'];
  const spy = vi.spyOn(places, 'bindEnteredClientPlaceSets').mockImplementation((_ctx, row) => { log.push(row); return Promise.resolve(); });
  try {
    await installClientPhase(legacyDouble<ShardContext>({ scope, product }), pageHomes(withSetBindings(features)), 'play', scope, 'entered');
  } finally { spy.mockRestore(); scope.dispose(); }
  return log;
}

test('the binding step is handed the same rows with or without its plan row', async () => {
  const before = await handed([sets, named]), after = await handed([bound]);
  expect(before).toEqual([named]);
  expect(after).toEqual(before);
});
