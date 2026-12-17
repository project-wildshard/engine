import { expect, test } from 'vitest';
import type { EngineFeatureRow } from '../../../shared/game/shardfile/engineFeatureRow';
import type { ShardContext } from '../shard/context';
import { dressingInstaller } from './clientPlan';
import { withSceneDressing } from './sceneDressingRow';

// HOST-AUDIT HA13 (ha13): `world/scenes`' declared dressing tiers install the dressing with no `world.dressing` plan
// row, as mover views install the movers. A plan that names the row keeps it. Pixel diffs are noisy (ha7), so this
// compares the installed rows and what the dressing step reads and draws from either plan, call by call.
const tiers = { phone: 'world/dressings/one-phone.json', desktop: 'world/dressings/one-desktop.json' };
const product = (dressing: typeof tiers | undefined) => ({ has: (name: string) => name === 'world/scenes', section: () => ({ version: 1, steps: [], dressing }) });
const scenes = { kind: 'world.scenes' } as const satisfies EngineFeatureRow;
const named = { kind: 'world.dressing' } as const satisfies EngineFeatureRow;

test('declared dressing tiers stand the dressing row; a named row stays the only one', () => {
  expect(withSceneDressing([scenes], product(tiers))).toEqual([scenes, named]);
  expect(withSceneDressing([scenes, named], product(tiers))).toEqual([scenes, named]);
  expect(withSceneDressing([scenes], product(undefined))).toEqual([scenes]);
  expect(withSceneDressing([scenes], { has: () => false, section: () => { throw new Error('no section'); } })).toEqual([scenes]);
});

async function drawn(rows: readonly EngineFeatureRow[]): Promise<unknown[]> {
  const log: unknown[] = [], ctx = {} as ShardContext;
  Object.assign(ctx, { product: { section: () => ({ dressing: tiers }), json: (file: string) => { log.push(['read', file]); return Promise.resolve({ file }); } },
    debug: { expose: (name: string, value: unknown) => { log.push(['expose', name, value]); } } });
  for (const row of withSceneDressing(rows, product(tiers))) if (row.kind === 'world.dressing') {
    await dressingInstaller((_ctx, input) => { log.push(['draw', input]); return Promise.resolve({ sites: input }); })(ctx);
  }
  return log;
}

test('the dressing draws the same inputs with or without its plan row', async () => {
  const before = await drawn([scenes, named]), after = await drawn([scenes]);
  expect(before).toHaveLength(3);
  expect(after).toEqual(before);
});
