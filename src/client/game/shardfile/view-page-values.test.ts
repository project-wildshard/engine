import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { CompendiumRules } from '../../../shared/game/compendium/rules';
import { PerspectiveCamera } from 'three';
import { lendCompendiumToViews, pageViewArray, pageViewValues } from './viewPageValues';
import { holdReading } from '../population/timedHarvestBook';
import type { ShardContext } from '../shard/context';
import { worldTime } from '@wildshard/engine/core/time';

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
