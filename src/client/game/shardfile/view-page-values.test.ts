import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { CompendiumRules } from '../../../shared/game/compendium/rules';
import { PerspectiveCamera } from 'three';
import { lendCompendiumToViews, pageViewArray, pageViewValues } from './viewPageValues';
import { holdReading } from '../population/timedHarvestBook';
import type { ShardContext } from '../shard/context';
import { worldTime } from '@wildshard/engine/core/time';
import { lendPageMoments, PageMoments } from './pageMoments';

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

// HOST-AUDIT HA16: the camera's place and pitch, and the page's timed harvest, as `viewer` and `harvest` values
test('viewer reads the camera\'s x, y, z and pitch; harvest reads the page\'s hold, or zeros without one', () => {
  const camera = new PerspectiveCamera(); camera.position.set(1, 2, 3); camera.rotation.x = -0.25;
  const hooks = {}, scope = new Scope('view-page-values-harvest');
  const ctx = { game: { runtime: { hooks, world: { game: { camera }, player: { sprinting: false } } } } } as unknown as ShardContext;
  const viewer = pageViewValues(ctx, 'viewer'), harvest = pageViewValues(ctx, 'harvest');
  expect(['x', 'y', 'z', 'pitch'].map(field => viewer?.(field))).toEqual([1, 2, 3, -0.25]);
  expect(['active', 'elapsed', 'count'].map(field => harvest?.(field))).toEqual([0, 0, 0]);
  expect(harvest?.('other')).toBeNaN();
  const reading = holdReading(hooks, scope); reading.active = true; reading.elapsed = 0.5; reading.count = 2;
  expect(['active', 'elapsed', 'count'].map(field => harvest?.(field))).toEqual([1, 0.5, 2]);
});

// HOST-AUDIT HA16: a frame's real delta and its hit-stop, so a module springs a kick on real time as CameraFX does
test('time reads the frame\'s real delta and the hit-stop scale', () => {
  const time = pageViewValues({ game: { runtime: undefined } } as unknown as ShardContext, 'time');
  const was = { scale: worldTime.scale, realDt: worldTime.realDt };
  try {
    worldTime.scale = 0.05; worldTime.realDt = 1 / 60;
    expect([time?.('realDt'), time?.('scale')]).toEqual([1 / 60, 0.05]);
    expect(time?.('other')).toBeNaN();
  } finally { worldTime.scale = was.scale; worldTime.realDt = was.realDt; }
});

// HOST-AUDIT HA19 (Wave 2): a page owner's moments (a guide's, a quest spawn owner's) as page arrays, zeros until it installs
test('moments read the owner\'s head, the count and the last entries the length holds, moment n in entry n % entries', () => {
  const scope = new Scope('view-page-moments');
  const guide = pageViewArray(scope, 'quest.guides.pale', 5 + 4 * 2), spawns = pageViewArray(scope, 'quest.spawns.night', 1 + 4 * 3);
  expect(Array.from(guide?.() ?? [])).toEqual(Array.from({ length: 13 }, () => 0));
  const head = { shown: 1, x: 2, y: 3, z: 4 };
  const lent = new PageMoments((out: Float64Array) => { out[0] = head.shown; out[1] = head.x; out[2] = head.y; out[3] = head.z; }, 4);
  lendPageMoments(scope, 'quest.guides.pale', lent);
  expect(Array.from(guide?.() ?? [])).toEqual([1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  lent.push(1, 10, 11, 12); lent.push(2, 20, 21, 22); lent.push(2, 30, 31, 32);
  // three moments in two entries: moment 2 overwrote moment 0's entry
  expect(Array.from(guide?.() ?? [])).toEqual([1, 2, 3, 4, 3, 2, 30, 31, 32, 2, 20, 21, 22]);
  const cues = new PageMoments(); lendPageMoments(scope, 'quest.spawns.night', cues);
  cues.push(1, -5, 0.5, 7);
  expect(Array.from(spawns?.() ?? [])).toEqual([1, 1, -5, 0.5, 7, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(() => { lendPageMoments(scope, 'quest.spawns.night', cues); }).toThrow(/cannot be lent/u);
  scope.dispose();
  expect(Array.from(spawns?.() ?? [])).toEqual(Array.from({ length: 13 }, () => 0));
});
