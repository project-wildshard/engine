import { expect, test, vi } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import { parseClientPlan } from '@wildshard/format/clientPlan';
import type { ShardContext } from '../src/client/game/shard/context';
import { createShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { installClientPhase, admitClientPlan, pageHomes } from '../src/client/game/shardfile/clientPlan';
import * as places from '../src/client/game/shardfile/clientPlaceSets';
import * as continuation from '../src/client/game/quest/continuation';
import { emptyShardfile } from '../src/shared/host/author';
import type { BindSetsRow } from '../src/shared/game/shardfile/engineFeatureRow';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';

// HOST-AUDIT HA13 (ha13-3's delete, lane f114): the format has no `world.bind-sets` kind; a plan's `world.sets` row
// carries the binding as `bind`, and the engine stands its own binding row from it (setBindRow.ts)
const bind = { placed: ['orchard.pier'], groups: [{ id: 'shore', placed: ['orchard.pier'] }] };
const binding = { kind: 'world.bind-sets', ...bind } as const satisfies BindSetsRow;
const sets = (row: object) => ({ kind: 'world.sets', rows: [], bind: { ...bind, ...row } });
function fixture(tier?: 'small' | 'large') {
  const scope = new Scope('place-capability');
  const source = emptyShardfile({ slug: 'orchard', name: 'Orchard', author: 'Fixture', revision: 1, seed: 7 });
  if (tier !== undefined) source.budgets = { ...source.budgets, tier };
  const product = createShardFolder({ slug: source.identity.slug, revision: 1, shardfile: source,
    sections: new Map(), files: new Map(), read: () => Promise.reject(new Error('No fixture reads')) });
  return { scope, product, ctx: legacyDouble<ShardContext>({ scope, product }) };
}

test('finite binding rows refuse paths, callbacks and duplicate group identities', () => {
  for (const row of [sets({ placed: [{ owner: 'world', path: ['pier'] }] }),
    sets({ groups: [{ id: 'shore', placed: [] }, { id: 'shore', placed: [] }] }),
    sets({ run: () => undefined })]) expect(() => parseClientPlan({ version: 1, features: [row] })).toThrow();
  // format 0.121 refuses the binding kind itself (0.120 still names it; the engine stands its own row either way)
  expect(binding.kind).toBe('world.bind-sets');
  const f = fixture();
  try {
    expect(() => admitClientPlan({ version: 1, features: [sets({ quest: 'missing' })] }, f.product)).toThrow('declared quest');
  } finally { f.scope.dispose(); }
});

test('owned stages refuse oversized rows at the product tier before installing world state', () => {
  const small = fixture('small'), large = fixture('large');
  const rows = Array.from({ length: 128 }, (_, i) => ({
    place: 'orchard', id: 'spot-' + i, name: 'Spot', file: 'spots.json',
    pois: ['one', 'two', 'three'], x: 0, z: 0, r: 1,
  }));
  const input = { version: 1, features: [{ kind: 'world.sets', rows }] };
  try {
    expect(() => admitClientPlan(input, small.product)).toThrow(/world.sets.*tier limit of 1000/u);
    expect(admitClientPlan(input, large.product).features).toHaveLength(1);
  } finally { small.scope.dispose(); large.scope.dispose(); }
});

test('unordered declared play waits for the actual binding before continuation', async () => {
  const f = fixture(), order: string[] = [];
  let finish: (() => void) | undefined, signal: (() => void) | undefined;
  const reached = new Promise<void>(resolve => { signal = resolve; });
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const bind = vi.spyOn(places, 'bindEnteredClientPlaceSets').mockImplementation(async () => {
    order.push('bind:start'); if (signal === undefined) throw new Error('Missing bind signal'); signal();
    await pending; order.push('bind:complete');
  });
  const effects = vi.spyOn(continuation, 'installQuestContinuationFile').mockImplementation(() => { order.push('continue'); return Promise.resolve(); });
  try {
    // HOST-AUDIT HA19 (lane dw-quest-rows, D30): the continuation is the row a page entry stands, not a plan row
    const plan = pageHomes([{ kind: 'quest.continuation', table: 'page' }, binding]);
    const running = installClientPhase(f.ctx, plan, 'play', f.scope, 'entered');
    await reached; expect(order).toEqual(['bind:start']);
    if (finish === undefined) throw new Error('Missing binding completion'); finish();
    await running; expect(order).toEqual(['bind:start', 'bind:complete', 'continue']);
  } finally { bind.mockRestore(); effects.mockRestore(); f.scope.dispose(); }
});
