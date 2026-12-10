import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { CompendiumRules } from '../../../shared/game/compendium/rules';
import { lendCompendiumToViews, pageViewArray } from './viewPageValues';

// HOST-AUDIT HA16: the page lends its compendium's places to view programs (`compendium.places`), read when sampled
test('compendium places read x, z, radius and seen per placed entry, zeros before the compendium and past it', () => {
  const scope = new Scope('view-page-values');
  const read = pageViewArray(scope, 'compendium.places', 12);
  expect(read).not.toBeNull();
  expect(Array.from(read?.() ?? [])).toEqual(Array.from({ length: 12 }, () => 0));
  const def = { chunkId: 'chunk://local/test', tabs: [{ id: 'places', name: 'Places' }], entries: [
    { id: 'pond', tab: 'places', kind: 'place', name: 'Pond', place: { x: 10, z: -4, r: 6 } },
    { id: 'owl', tab: 'places', kind: 'creature', name: 'Owl' },
    { id: 'ridge', tab: 'places', kind: 'place', name: 'Ridge', place: { x: -30, z: 50, r: 12 } },
  ] };
  const state = new CompendiumRules(def as never, null);
  lendCompendiumToViews(scope, state);
  expect(Array.from(read?.() ?? [])).toEqual([10, -4, 6, 0, -30, 50, 12, 0, 0, 0, 0, 0]);
  expect(pageViewArray(scope, 'other', 4)).toBeNull();
  scope.dispose();
  expect(Array.from(read?.() ?? [])).toEqual(Array.from({ length: 12 }, () => 0));
});
