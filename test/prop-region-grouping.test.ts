// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { Scope } from '../src/shared/engine/app/scope';
import { mergeView, propGrouping, REGION_VERTICES } from '../src/client/game/shardfile/groundMerge';
import { MERGED_COPY } from '../src/client/engine/core/shadowLayer';

// meta ZONE-SIZE-LIMITS ZL31 (J551): a prop material merges over the whole 500 m cell while that merge stays under
// REGION_VERTICES, then by 250 m block; a member that leaves gives its vertices back
const sheet = (vertices: number, x: number): Mesh => {
  const words = new Float32Array(vertices * 3);
  for (let i = 0; i < words.length; i += 3) { words[i] = x + (i / 3) % 5; words[i + 2] = (i / 3) % 7 - 200; }
  return new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(words, 3)));
};

test('props in four 250 m blocks draw as one cell merge while it is small, then fall back to blocks', async () => {
  const parent = new Group(), material = new MeshStandardMaterial(), other = new MeshStandardMaterial();
  const quarter = Math.floor(REGION_VERTICES / 4);
  const scopes = [-200, -50, 50, 200].map((x, i) => {
    const scope = new Scope(`member-${String(i)}`), mesh = sheet(quarter, x);
    mesh.material = material; parent.add(mesh);
    expect(propGrouping(parent, mesh, material, scope)).toBe('region');
    mergeView(parent, mesh, material, scope, undefined, { grouping: 'region' });
    return scope;
  });
  await Promise.resolve();
  const merges = (): Mesh[] => parent.children.filter((child): child is Mesh => child instanceof Mesh && child.name === MERGED_COPY);
  // four blocks' members, one draw
  expect(merges()).toHaveLength(1);
  // the cell merge is full: the next member of the material goes by block, another material still by cell
  const over = sheet(quarter, 0), fresh = sheet(10, 0), late = new Scope('late');
  expect(propGrouping(parent, over, material, late)).toBe('block');
  expect(propGrouping(parent, fresh, other, late)).toBe('region');
  // a member that leaves gives its vertices back
  scopes[0]?.dispose();
  expect(propGrouping(parent, sheet(quarter, 0), material, late)).toBe('region');
  late.dispose(); for (const scope of scopes) scope.dispose();
  material.dispose(); other.dispose();
});
