import { expect, test, vi } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import type { ShardContext } from '../src/client/game/shard/context';
import { createShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { CLIENT_FEATURES, admitClientPlan, installClientPhase } from '../src/client/game/shardfile/clientPlan';
import * as continuation from '../src/client/game/quest/continuation';
import { emptyShardfile } from '../src/shared/host/author';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';

// HOST-AUDIT HA19 (lane dw-quest-rows, D30): no plan row names a continuation; the quest table's page row entry stands it
const SECTION = { quests: { pages: [{ id: 'page', rows: { id: 'page' }, entry: { continuation: true } }] } };
function fixture(tabled = true) {
  const shardfile = emptyShardfile({ slug: 'continuation-fixture', name: 'Continuation', author: 'Fixture', revision: 1, seed: 1 });
  const sections = new Map<string, unknown>(tabled ? [['quests/quests', SECTION]] : []);
  const product = createShardFolder({ slug: shardfile.identity.slug, revision: 1, shardfile, files: new Map([['course.json', { hash: 'course', url: '/course.json' }]]), sections, read: () => Promise.reject(new Error('No direct fixture read')) } as Parameters<typeof createShardFolder>[0]);
  const scope = new Scope('continuation-entry');
  return { scope, product, ctx: legacyDouble<ShardContext>({ scope, product }) };
}

test('a continuation plan row is refused before its compiled host can run', () => {
  const f = fixture(false), install = vi.spyOn(continuation, 'installQuestContinuationFile');
  try {
    expect(() => admitClientPlan({ version: 1, features: [{ kind: 'quest.continuation', table: 'page' }] }, f.product)).toThrow();
    expect(() => admitClientPlan({ version: 1, features: [{ kind: 'quest.continuation', file: 'continuation.json' }] }, f.product)).toThrow();
    expect(install).not.toHaveBeenCalled();
  } finally { f.scope.dispose(); install.mockRestore(); }
});

test('the page entry\'s continuation delegates its table row before ordinary declared play rows', async () => {
  const f = fixture(), order: string[] = [];
  const install = vi.spyOn(continuation, 'installQuestContinuationFile').mockImplementation((ctx, entry) => {
    expect(ctx).toBe(f.ctx); expect(entry).toEqual({ kind: 'quest.continuation', table: 'page' }); order.push('continuation'); return Promise.resolve();
  });
  const tail = vi.spyOn(CLIENT_FEATURES['practice.course'], 'install').mockImplementation(() => { order.push('tail'); });
  try {
    const plan = admitClientPlan({ version: 1, features: [{ kind: 'practice.course', course: 'horse', title: 'T', blurb: 'B', icon: '<svg/>', art: 'practice/card.webp', file: 'course.json' }] }, f.product);
    await installClientPhase(f.ctx, plan, 'play', f.scope);
    expect(order).toEqual(['continuation', 'tail']);
  } finally { f.scope.dispose(); install.mockRestore(); tail.mockRestore(); }
});
