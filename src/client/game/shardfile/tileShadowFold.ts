/**
 * Meta ZONE-SIZE-LIMITS ZL28 (D3, Jake 2026-11-30: the engine draws a material once). AP8 merges a fine tile's plain
 * meshes per material for the view, but each member kept casting itself: one shadow draw a mesh, so one zone's hollow
 * centre drew about 170 shadow calls on a phone. Here a tile's merged casters fold into one position-only shadow mesh
 * per shadow side, under the tile's root and on SHADOW_LAYER only (a true shadow-only caster, as Cabin's depth proxies:
 * never picked), and the tile's shadow disc toggles it in their place. A caster whose depth reads its material (an alpha
 * test, an alpha or displacement map, a custom depth material) keeps casting itself.
 *
 * ZL34 (a second zone's control grew 20 MB with the fold): a folded mesh casts whole (`keepShadowWhole`: split into pieces, the
 * disc's switch reached only the silent parent and the pieces kept their own index), and its positions leave the CPU at
 * their upload (`gpuOnlyAttributes`: nothing reads them after the bounds; it is never picked, merged or given far copies).
 *
 *   const folded = foldTileShadows(root, casters.filter(shadowFoldable), scope); // the members cast nothing now
 */
import { BackSide, BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Matrix4, Mesh, MeshBasicMaterial, Vector3, type Material, type Object3D, type Side } from 'three';
import type { Scope } from '@wildshard/engine/app/scope';
import { SHADOW_LAYER } from '@wildshard/engine/core/shadowLayer';
import { ownedArray, type OwnedLabel } from '@wildshard/engine/core/ownedBuffer';
import { gpuOnlyAttributes } from '@wildshard/engine/core/gpuOnly';
import { keepShadowWhole } from '@wildshard/engine/world/shadowChunks';

const FOLD_ARRAYS: OwnedLabel = { owner: 'engine/tile-shadow-fold', asset: 'shadow-arrays', kind: 'geometry-cpu' };
/** The name of a tile's folded shadow mesh. */
export const TILE_SHADOW = 'props.tileShadow';
/** three's WebGLShadowMap: a material with no `shadowSide` casts from the opposite of its `side`. */
const CAST_SIDE: Readonly<Record<Side, Side>> = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide };

const hasMap = (material: Material, name: 'alphaMap' | 'displacementMap'): boolean => {
  const value: unknown = Reflect.get(material, name);
  return value !== null && value !== undefined;
};

/** Whether `mesh` casts the same shadow from positions alone (one material, no alpha cut, no displacement, no custom depth). */
export function shadowFoldable(mesh: Mesh): boolean {
  const material: unknown = mesh.material;
  if (Array.isArray(material) || !(material instanceof Object) || !('alphaTest' in material)) return false;
  const surface = material as Material;
  if (surface.alphaTest > 0 || hasMap(surface, 'alphaMap') || hasMap(surface, 'displacementMap')) return false;
  if (mesh.customDepthMaterial !== undefined || mesh.customDistanceMaterial !== undefined) return false;
  return mesh.geometry.getAttribute('position') !== undefined && Object.keys(mesh.geometry.morphAttributes).length === 0;
}

/**
 * Fold `members` (a fine tile's shadow-foldable casters, under `root`) into one shadow mesh per cast side, added under
 * `root`; each member stops casting. Returns the folded meshes (none for no members); `scope` disposes them.
 */
export function foldTileShadows(root: Object3D, members: readonly Mesh[], scope: Scope): Mesh[] {
  if (members.length === 0) return [];
  root.updateWorldMatrix(true, true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert(), local = new Matrix4(), at = new Vector3();
  const bySide = new Map<Side, Mesh[]>();
  for (const mesh of members) {
    const material = mesh.material as Material, side = material.shadowSide ?? CAST_SIDE[material.side];
    const list = bySide.get(side); if (list === undefined) bySide.set(side, [mesh]); else list.push(mesh);
  }
  const folded: Mesh[] = [];
  for (const [side, meshes] of bySide) {
    let vertices = 0, indices = 0;
    for (const mesh of meshes) {
      const count = mesh.geometry.getAttribute('position').count, index = mesh.geometry.getIndex();
      vertices += count; indices += index === null ? count : index.count;
    }
    const positions = ownedArray(Float32Array, vertices * 3, FOLD_ARRAYS), index = vertices > 65_535 ? ownedArray(Uint32Array, indices, FOLD_ARRAYS) : ownedArray(Uint16Array, indices, FOLD_ARRAYS);
    let vertex = 0, write = 0, casting = false;
    for (const mesh of meshes) {
      const geometry = mesh.geometry, position = geometry.getAttribute('position'), source = geometry.getIndex();
      local.multiplyMatrices(toRoot, mesh.matrixWorld);
      for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position, i).applyMatrix4(local);
        positions.set([at.x, at.y, at.z], (vertex + i) * 3);
      }
      // the member's draw range, in its index (or its vertices with none)
      const total = source === null ? position.count : source.count, start = geometry.drawRange.start, end = Math.min(total, start + geometry.drawRange.count);
      for (let i = start; i < end; i++) index[write++] = vertex + (source === null ? i : source.getX(i));
      vertex += position.count;
      casting ||= mesh.castShadow; mesh.castShadow = false;
    }
    const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3)).setIndex(new BufferAttribute(index.subarray(0, write), 1));
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    gpuOnlyAttributes(geometry, FOLD_ARRAYS.owner, []);
    // the members' cast side, pinned: a material with no shadowSide would flip its side again
    const material = new MeshBasicMaterial({ side: DoubleSide }); material.shadowSide = side;
    const mesh = new Mesh(geometry, material);
    mesh.name = TILE_SHADOW; mesh.layers.set(SHADOW_LAYER); mesh.castShadow = casting; mesh.receiveShadow = false; mesh.matrixAutoUpdate = false;
    keepShadowWhole(mesh); root.add(mesh); mesh.updateMatrixWorld(true);
    scope.onDispose(() => { mesh.removeFromParent(); geometry.dispose(); material.dispose(); });
    folded.push(mesh);
  }
  return folded;
}
