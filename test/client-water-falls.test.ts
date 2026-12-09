import { expect, test } from 'vitest';
import * as v from 'valibot';
import { Group } from 'three';
import { WaterSchema } from '@wildshard/format/water';
import { Scope } from '../src/shared/engine/app/scope';
import { fallSheet, installClientFalls } from '../src/client/game/shardfile/clientWater';

// HOST-AUDIT HA10 (G5): a declared fall is drawn, a sheet from its lip to its foot, as wide as the row says, across the
// way it pours; one that drops straight down faces the pool it feeds.
const water = v.parse(WaterSchema, [{ id: 'pond', kind: 'pool', level: 1, shape: { kind: 'circle', x: 10, z: 0, radius: 5 } }]);
const corners = (row: Parameters<typeof fallSheet>[0]): number[][] => {
  const position = fallSheet(row, water).getAttribute('position');
  return Array.from({ length: position.count }, (_, i) => [position.getX(i), position.getY(i), position.getZ(i)].map(n => Math.round(n * 1000) / 1000));
};

test('a sheet spans its lip to its foot, its width across the pour', () => {
  expect(corners({ from: [0, 10, 0], to: [0, 2, 4], width: 2 })).toEqual([[-1, 10, 0], [1, 10, 0], [-1, 2, 4], [1, 2, 4]]);
});

test('a straight drop faces the body it feeds, else spans x', () => {
  // the pond is +x of the lip, so the sheet's width runs along z
  expect(corners({ from: [0, 10, 0], to: [0, 1, 0], width: 2, feeds: 'pond' })).toEqual([[0, 10, 1], [0, 10, -1], [0, 1, 1], [0, 1, -1]]);
  expect(corners({ from: [0, 10, 0], to: [0, 1, 0], width: 2 })).toEqual([[-1, 10, 0], [1, 10, 0], [-1, 1, 0], [1, 1, 0]]);
});

test('every fall is a mesh under the root, gone with its scope', () => {
  const scope = new Scope('falls'), root = new Group();
  const meshes = installClientFalls([{ id: 'veil', kind: 'fall', from: [0, 10, 0], to: [0, 2, 1], width: 3, speed: 2, feeds: 'pond' }], water, { root, scope });
  expect(meshes.map(mesh => mesh.name)).toEqual(['fall:veil']);
  expect(root.children).toHaveLength(1);
  scope.dispose();
  expect(root.children).toHaveLength(0);
  expect(installClientFalls([], water, { root, scope: new Scope('none') })).toEqual([]);
});
