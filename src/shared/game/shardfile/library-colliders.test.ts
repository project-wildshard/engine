// HOST-AUDIT HA11 (G6): a placed library row's box colliders stand per copy, in the world, on both sides alike; a placed
// row's other shapes are refused by name, and a library with no placed colliders adds nothing.
import { expect, test } from 'vitest';
import { libraryPlacementColliders } from './libraryColliders';

const library = { models: [
  { id: 'hut', colliders: [{ kind: 'box', centre: [0, 1, 2], half: [1, 1, 0.5], yaw: Math.PI / 2 }] },
  { id: 'rock', colliders: [{ kind: 'sphere', centre: [0, 0, 0], radius: 1 }] },
  { id: 'fern' },
] };
const close = (value: number): number => Math.round(value * 1e6) / 1e6;

test('each copy of a placed row stands its boxes, posed by yaw and scale or by a matrix', () => {
  const rows = libraryPlacementColliders(library, { placements: [
    { id: 'huts', model: 'hut', draw: 'instanced', poses: [
      { x: 10, y: 0, z: 0, yxz: { yaw: Math.PI / 2, scale: 2 } },
      { x: 0, y: 5, z: 0, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 5, 0, 1] },
    ] },
    { id: 'ferns', model: 'fern', draw: 'instanced', poses: [{ x: 0, y: 0, z: 0, yxz: { yaw: 0, scale: 1 } }] },
  ] });
  expect(rows.map(row => row.id)).toEqual(['library.huts.0', 'library.huts.1']);
  const [first, second] = rows.map(row => row.shapes[0]);
  if (first?.kind !== 'box' || second?.kind !== 'box') throw new Error('Missing boxes');
  // the centre (0, 1, 2) turned a quarter about +Y and doubled: (4, 2, 0) from (10, 0, 0)
  expect([close(first.x), close(first.y), close(first.z), close(first.hx), close(first.hy), close(first.hz)]).toEqual([14, 2, 0, 2, 2, 1]);
  // the box's own quarter turn and the copy's: a half turn about +Y
  expect(first.rot === undefined ? undefined : [close(Math.abs(first.rot.y)), close(first.rot.w)]).toEqual([1, 0]);
  expect([close(second.x), close(second.y), close(second.z), close(second.hx)]).toEqual([3, 6, 2, 1]);
  expect(rows.every(row => row.initialActive)).toBe(true);
});

test('a placed row with a sphere is refused by name; an unplaced one, or no library, adds nothing', () => {
  expect(() => libraryPlacementColliders(library, { placements: [{ id: 'rocks', model: 'rock', draw: 'single', poses: [{ x: 0, y: 0, z: 0, yxz: { yaw: 0, scale: 1 } }] }] }))
    .toThrow('models/library rock collider sphere: a placed row stands box colliders only');
  expect(libraryPlacementColliders(library, { placements: [] })).toEqual([]);
  expect(libraryPlacementColliders(undefined, { placements: [{ id: 'huts', model: 'hut', poses: [] }] })).toEqual([]);
});
