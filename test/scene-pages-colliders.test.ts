// oxlint-disable-next-line import/no-nodejs-modules -- Install real colliders with the shipped Rapier bytes.
import { readFileSync } from 'node:fs';
import { Mesh, Group, BoxGeometry, MeshBasicMaterial } from 'three';
import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { Physics } from '@wildshard/engine/physics/Physics';
import { loadRapier } from '@wildshard/engine/physics/rapier';
import { installNativeCollision, type NativeCollisionSolid } from '@wildshard/engine/game/population/nativeBake';
import { ScenePageIndex } from '../src/shared/game/shardfile/scenePages';
import { applyShadowRule, pageRoofsRain } from '../src/client/game/shardfile/scenePagesView';

// HOST-AUDIT HA12/HA13 (HD39): one collider set. A backdrop page and a `collide: false` page name scene steps that are
// drawn and add no collider; both sides read the same ids from the same index.
const box = (min: [number, number, number], max: [number, number, number]) => ({ min, max });
const pages = new ScenePageIndex({
  layers: [{ id: 'street', floor: { min: -5, max: 20 }, hides: ['under'] }, { id: 'under', floor: { min: -60, max: -5.01 }, hides: ['street'], sky: 'hidden' }],
  pages: [
    { id: 'town', kind: 'ground', layer: 'street', box: box([-200, -5, -200], [200, 60, 200]), scenes: ['town.blocks'], collide: true,
      shadows: [{ tags: ['tree'], cast: false, receive: true }] },
    { id: 'skyline', kind: 'backdrop', distance: { min: 400, max: 4000 }, model: 'far.hills', scenes: ['far.hills'], collide: false },
    { id: 'ghost', kind: 'ground', layer: 'street', box: box([0, -5, 0], [10, 10, 10]), scenes: ['ghost.set'], collide: false },
    { id: 'hall', kind: 'interior', layer: 'street', box: box([20, 0, 20], [30, 8, 30]), collide: true,
      interior: { light: { colour: 0xffcc88, intensity: 0.6, sun: false }, look: 'hall', weather: { mute: ['rain'] }, exits: [{ id: 'door', at: [25, 0, 20], to: 'town', arrive: [25, 0, 18], by: 'fade' }] } },
    { id: 'porch', kind: 'ground', layer: 'street', box: box([40, 0, 40], [44, 4, 44]), indoor: true, collide: true },
  ],
});

test('the pages name the pieces of their uncollided steps, under every repeat', () => {
  const steps = [
    { id: 'town.blocks', registry: [{ id: 'block' }] },
    { id: 'far.hills', registry: [{ id: 'hill' }], repeat: [{ id: 'a' }, { id: 'b' }] },
    { id: 'ghost.set', registry: [{ id: 'wall' }, { id: 'arch' }] },
  ];
  expect([...pages.uncollidedPieces(steps)].sort()).toEqual(['arch', 'hill.a', 'hill.b', 'wall']);
  expect(pages.pageOfScene('far.hills')?.id).toBe('skyline');
  expect(pages.pageOfScene('loose.step')).toBeUndefined();
});

test('the server\'s bake install leaves out the uncollided pieces and keeps the rest', async () => {
  const R = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
  const solid = (x: number, ownerId: string): NativeCollisionSolid => ({ shape: 1, groups: 0xffff, friction: 0.5, at: [x, 1, 0], rot: [0, 0, 0, 1], half: [1, 1, 1], ownerId });
  const bake = { ground: { heights: new Float32Array(4), friction: 0.5, groups: 0xffff, scale: { x: 10, y: 1, z: 10 }, at: { x: 0, y: 0, z: 0 } },
    solids: [solid(3, 'piece:block'), solid(6, 'piece:hill.a'), solid(9, 'piece:wall'), solid(12, 'declared:wall')] };
  const scope = new Scope('scene-pages'), physics = new Physics(R);
  try {
    installNativeCollision({ physics, scope, onStep: () => () => undefined }, bake, { resolution: 2, uncollided: new Set(['hill.a', 'wall']) });
    const xs: number[] = [];
    physics.world.forEachCollider(collider => { const x = Math.round(collider.translation().x); if (x !== 0) xs.push(x); });
    expect(xs.sort((a, b) => a - b)).toEqual([3, 12]);
  } finally { scope.dispose(); }
});

test('cover roofs the rain on an indoor page, a cave or an interior muting it', () => {
  expect(pageRoofsRain(pages.pageAt(42, 1, 42))).toBe(true);
  expect(pageRoofsRain(pages.pageAt(25, 1, 25))).toBe(true);
  expect(pageRoofsRain(pages.pageAt(100, 1, 100))).toBe(false);
  expect(pageRoofsRain(undefined)).toBe(false);
  expect(pages.hiddenBy(pages.layerAt(-20)?.id ?? '')).toEqual({ layers: ['street'], sky: true });
});

test('a page\'s shadow rule sets its tagged pieces\' flags; no rule leaves them', () => {
  const root = new Group(), mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  mesh.castShadow = true; mesh.receiveShadow = false; root.add(mesh);
  applyShadowRule(root, pages.shadowFor('town', ['rock']));
  expect([mesh.castShadow, mesh.receiveShadow]).toEqual([true, false]);
  applyShadowRule(root, pages.shadowFor('town', ['tree']));
  expect([mesh.castShadow, mesh.receiveShadow]).toEqual([false, true]);
});
