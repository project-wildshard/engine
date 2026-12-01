// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { Box3, BoxGeometry, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, Scene } from 'three';
import { Scope } from '../src/shared/engine/app/scope';
import { staticGlb } from './fixtures/sdk-built/glb';
import { emptyShardfile } from '../src/shared/host/author';
import { clientTileViews } from '../src/client/game/shardfile/clientViews';
import { foldTileShadows, shadowFoldable, TILE_SHADOW } from '../src/client/game/shardfile/tileShadowFold';
import { SHADOW_LAYER } from '../src/client/engine/core/shadowLayer';
import { isGpuOnlyAttribute } from '../src/client/engine/core/gpuOnly';
import { chunkShadowCastersSliced } from '../src/client/engine/world/shadowChunks';

// Meta ZONE-SIZE-LIMITS ZL28 (D3): a fine tile's merged props cast one folded shadow mesh a cast side, not one each;
// the tile's shadow disc toggles it, and it covers the space the members did
const isMesh = (value: unknown): value is Mesh => value instanceof Mesh;
const shadowSideOf = (mesh: Mesh): number | null => (mesh.material as MeshStandardMaterial).shadowSide;

test('a fine tile\'s merged caster casts through the folded shadow mesh, which the disc toggles', async () => {
  const scope = new Scope('tile-shadow-fold'), root = new Group(), family = new MeshStandardMaterial();
  // tile-caster-bounds' pinned input: a flat floor (never a caster) and the same sheet raised 10 m (a caster)
  const words = new Float32Array(65538 * 3);
  for (let i = 0; i < words.length; i += 3) { words[i] = (i / 3) % 3; words[i + 2] = (i / 3) % 7; }
  const floor = new BufferGeometry().setAttribute('position', new BufferAttribute(words, 3)), raised = floor.clone().translate(0, 10, 0);
  const bytes = staticGlb([{ geometry: floor, material: family, castShadow: true }, { geometry: raised, material: family, castShadow: true }], 'casters');
  const source = emptyShardfile({ slug: 'tile-shadow-fold', name: 'Fold', author: 'Fixture', seed: 1, revision: 1 });
  source.props = { version: 1, family: 'pbr', tiles: [{ lod: 0, x: 0, z: 0, file: '1'.repeat(64) }], wholeLibrary: [], models: [], panels: [], far: null, colliders: [], textures: [] };
  try {
    const views = clientTileViews({ terrain: null, mergeProps: true, materials: new Map([['pbr', family]]), textures: new Map() });
    const resident = await views.props(source.props, '0/0/0', bytes, root, scope);
    if (resident === null) throw new Error('Missing fold tile');
    const meshesOf = (): Mesh[] => { const found: Mesh[] = []; root.traverse((object) => { if (isMesh(object)) found.push(object); }); return found; };
    const members = meshesOf().filter((mesh) => mesh.userData['mergedView'] === true);
    expect(members).toHaveLength(2);
    // ZL34: no fold (and none of its memory) until the disc first lets the tile cast; the members never cast
    expect(meshesOf().some((mesh) => mesh.name === TILE_SHADOW)).toBe(false);
    expect(members.every((mesh) => !mesh.castShadow)).toBe(true);
    resident.shadow(true);
    const folded = meshesOf().filter((mesh) => mesh.name === TILE_SHADOW);
    expect(folded).toHaveLength(1);
    const shadow = folded[0];
    if (shadow === undefined) throw new Error('Missing folded shadow');
    // the members cast nothing; the fold casts, on the shadow layer only, over the raised sheet's space
    expect(members.every((mesh) => !mesh.castShadow)).toBe(true);
    expect(shadow.castShadow).toBe(true);
    expect(shadow.layers.mask).toBe(1 << SHADOW_LAYER);
    root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(shadow);
    expect([box.min.y, box.max.y]).toEqual([10, 10]);
    resident.shadow(false); expect(shadow.castShadow).toBe(false);
    resident.shadow(true); expect(shadow.castShadow).toBe(true); expect(members.every((mesh) => !mesh.castShadow)).toBe(true);
    scope.dispose();
    expect(shadow.parent).toBeNull();
  } finally { floor.dispose(); raised.dispose(); family.dispose(); }
});

test('casters fold by cast side into one mesh each over their union; an alpha-cut caster casts itself', () => {
  const scope = new Scope('tile-shadow-sides'), root = new Group();
  root.position.set(100, 0, -40);
  const front = new Mesh(new BoxGeometry(2, 4, 2), new MeshStandardMaterial()), front2 = new Mesh(new BoxGeometry(1, 6, 1), new MeshStandardMaterial());
  const both = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ side: DoubleSide })), cut = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ alphaTest: 0.5 }));
  front.position.set(3, 2, 3); front2.position.set(20, 3, 9); front2.rotation.y = 0.7; both.position.set(9, 1, 30);
  for (const mesh of [front, front2, both, cut]) { mesh.castShadow = true; root.add(mesh); }
  root.updateMatrixWorld(true);
  const union = new Box3().expandByObject(front).expandByObject(front2);
  expect(shadowFoldable(cut)).toBe(false);
  const folded = foldTileShadows(root, [front, front2, both, cut].filter(shadowFoldable), scope);
  // three casts a front-sided material from its back (1) and a double-sided one from both (2)
  expect(folded.map(shadowSideOf).sort()).toEqual([1, 2]);
  const fronts = folded.find((mesh) => shadowSideOf(mesh) === 1);
  if (fronts === undefined) throw new Error('Missing front fold');
  expect(fronts.geometry.getIndex()?.count).toBe(2 * 36);
  const box = new Box3().setFromObject(fronts);
  for (const [got, want] of [[box.min, union.min], [box.max, union.max]] as const) {
    expect(got.x).toBeCloseTo(want.x, 4); expect(got.y).toBeCloseTo(want.y, 4); expect(got.z).toBeCloseTo(want.z, 4);
  }
  expect([front, front2, both].every((mesh) => !mesh.castShadow)).toBe(true);
  expect(cut.castShadow).toBe(true);
  scope.dispose();
  expect(root.children.some((child) => child.name === TILE_SHADOW)).toBe(false);
});

// ZL34: Brasscap's control grew 20 MB with the fold. A folded mesh casts whole, so the disc's switch stays its switch
// and no pieces copy its index, and its positions are GPU-only: nothing reads them after its bounds
test('a folded shadow casts whole and gives its positions up at upload (ZL34)', async () => {
  const scope = new Scope('tile-shadow-whole'), scene = new Scene(), root = new Group();
  // a wide caster: 100 boxes along 300 m, past the chunker's radius and triangle floor
  const members: Mesh[] = [];
  for (let i = 0; i < 100; i++) {
    const mesh = new Mesh(new BoxGeometry(2, 4, 2, 2, 2, 2), new MeshStandardMaterial());
    mesh.position.set(i * 3, 2, (i % 7) * 4); mesh.castShadow = true; root.add(mesh); members.push(mesh);
  }
  scene.add(root); root.updateMatrixWorld(true);
  const [shadow] = foldTileShadows(root, members, scope);
  if (shadow === undefined) throw new Error('Missing folded shadow');
  const position = shadow.geometry.getAttribute('position');
  expect(isGpuOnlyAttribute(position)).toBe(true);
  expect(shadow.geometry.boundingSphere?.radius).toBeGreaterThan(100);
  const report = await chunkShadowCastersSliced(scene, () => null);
  expect(report.meshes).toBe(0);
  expect(shadow.castShadow).toBe(true);
  expect(shadow.children).toHaveLength(0);
  scope.dispose();
});
