import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { CompendiumRules } from '../../../shared/game/compendium/rules';
import type { ShardContext } from '../shard/context';
import { lendCompendiumToViews } from '../shardfile/viewPageValues';
import { compendiumAchievementRows, installCompendiumAchievements } from './compendiumAchievements';

// HOST-AUDIT HA19 (Wave 2): an achievement row's `compendium` counts its event once, as the page's compendium fills
const DEF = { chunkId: 'chunk://local/test', tabs: [{ id: 'wild', name: 'Wild' }], entries: [
  { id: 'owl', tab: 'wild', kind: 'creature', name: 'Owl' }, { id: 'elk', tab: 'wild', kind: 'creature', name: 'Elk' },
] };
const ROWS = { achievements: [
  { id: 'journal', name: 'J', goal: 'g', count: 1, event: 'journal', title: 't', icon: 'i', compendium: { id: 'book', reached: 'seen' } },
  { id: 'hunter', name: 'H', goal: 'g', count: 1, event: 'hunter', title: 't', icon: 'i', compendium: { id: 'book', reached: 'taken' } },
  { id: 'other', name: 'O', goal: 'g', count: 3, event: 'other', title: 't', icon: 'i' },
] };

test('each compendium achievement counts once as every entry reaches its state; a taken entry has been seen', () => {
  const scope = new Scope('compendium-achievements'), systems: (() => void)[] = [], counted: string[] = [];
  const ctx = { scope, product: { shardfile: { quests: ROWS } }, system: (spec: { run: () => void }) => { systems.push(spec.run); } } as unknown as ShardContext;
  installCompendiumAchievements(ctx, (name, total) => { counted.push(`${name}:${String(total)}`); });
  const frame = (): void => { for (const run of systems) run(); };
  frame(); expect(counted).toEqual([]);
  const state = new CompendiumRules(DEF as never, null);
  lendCompendiumToViews(scope, state);
  frame(); expect(counted).toEqual([]);
  state.see('owl'); frame(); expect(counted).toEqual([]);
  // the elk taken, the owl only seen: every entry has been seen, not every one taken
  state.take('elk'); frame(); frame(); expect(counted).toEqual(['journal:1']);
  state.take('owl'); frame(); frame();
  expect(counted).toEqual(['journal:1', 'hunter:1']);
  scope.dispose();
});

test('compendium achievement rows: none on a section without them, and the event a row counts', () => {
  expect(compendiumAchievementRows({})).toEqual([]);
  expect(compendiumAchievementRows(ROWS)).toEqual([{ id: 'journal', event: 'journal', reached: 'seen' }, { id: 'hunter', event: 'hunter', reached: 'taken' }]);
});
