import * as THREE from 'three';
import { app } from '../app/runtime';
import { FOLD_EXEMPT } from './programFold';

/** ONE-FORMAT CC55: a creature's views for its far cards (entities/herdSprites.ts), shot once into one atlas row. */
export interface SpriteViews {
  readonly texture: THREE.Texture;
  readonly views: number;
  /** the card's size in metres at scale 1 (the views' shared frame), its foot at y = 0 */
  readonly width: number;
  readonly height: number;
  /** the frame's centre's x offset from the creature's root, in metres (a body off its root) */
  readonly offsetY: number;
}

export interface SpriteShot {
  readonly views: number;
  readonly size: number;
  /** A hidden shader-warm shot only. Its atlas is never used by a visible card. */
  readonly warmFrame?: { readonly y: number; readonly half: number };
}

const scratch = new THREE.Box3();
/**
 * PLAY-IN-30S TP14: `Box3.setFromObject(object, true)`, the same smallest box, without three's per-vertex skinning. Three
 * skins each vertex through `getVertexPosition`: four 4×4 matrix products a vertex (the bone's world times its inverse),
 * 0.34 s of one zone's home step on a phone CPU for the herds' card shots. Here each bone's product is made once and a
 * vertex takes a weighted sum of affine transforms. A skinned mesh with morph targets, any other mesh and an instanced
 * mesh go through three's own path, node by node.
 */
export function preciseBox(object: THREE.Object3D, box: THREE.Box3 = new THREE.Box3()): THREE.Box3 {
  box.makeEmpty();
  const walk = (node: THREE.Object3D): void => {
    const skinned = node as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh && skinned.morphTargetInfluences === undefined && skinnedBox(skinned, scratch)) box.union(scratch);
    else if ((node as THREE.Mesh).geometry !== undefined) {
      // three's own path for this node only: its children are walked here
      const children = node.children; node.children = [];
      try { box.expandByObject(node, true); } finally { node.children = children; }
    }
    for (const child of node.children) walk(child);
  };
  walk(object);
  return box;
}

/** one skinned mesh's world box, as three's `getVertexPosition` and `matrixWorld` place each vertex; false when it has no
 *  skin channels (three's path then reads it) */
function skinnedBox(mesh: THREE.SkinnedMesh, out: THREE.Box3): boolean {
  mesh.updateWorldMatrix(false, false);
  const geometry = mesh.geometry, position = geometry.getAttribute('position'), skinIndex = geometry.getAttribute('skinIndex'), skinWeight = geometry.getAttribute('skinWeight');
  if (position === undefined || skinIndex === undefined || skinWeight === undefined || geometry.morphAttributes.position !== undefined) return false;
  const { bones, boneInverses } = mesh.skeleton;
  // each bone's (world × inverse × bind) once, row-major 3×4; then (world × bind⁻¹) on the summed point
  const per: number[] = Array.from({ length: bones.length * 12 }, () => 0), m = new THREE.Matrix4();
  for (let b = 0; b < bones.length; b++) {
    const bone = bones[b], inverse = boneInverses[b];
    if (bone === undefined || inverse === undefined) continue;
    const e = m.multiplyMatrices(bone.matrixWorld, inverse).multiply(mesh.bindMatrix).elements, o = b * 12;
    per[o] = e[0]; per[o + 1] = e[4]; per[o + 2] = e[8]; per[o + 3] = e[12];
    per[o + 4] = e[1]; per[o + 5] = e[5]; per[o + 6] = e[9]; per[o + 7] = e[13];
    per[o + 8] = e[2]; per[o + 9] = e[6]; per[o + 10] = e[10]; per[o + 11] = e[14];
  }
  const f = m.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse).elements;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0, n = position.count; i < n; i++) {
    const px = position.getX(i), py = position.getY(i), pz = position.getZ(i);
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k);
      if (w === 0) continue;
      const o = skinIndex.getComponent(i, k) * 12, r = (at: number): number => per[o + at] ?? 0;
      x += w * (r(0) * px + r(1) * py + r(2) * pz + r(3));
      y += w * (r(4) * px + r(5) * py + r(6) * pz + r(7));
      z += w * (r(8) * px + r(9) * py + r(10) * pz + r(11));
    }
    const wx = f[0] * x + f[4] * y + f[8] * z + f[12], wy = f[1] * x + f[5] * y + f[9] * z + f[13], wz = f[2] * x + f[6] * y + f[10] * z + f[14];
    if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
    if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
  }
  out.min.set(minX, minY, minZ); out.max.set(maxX, maxY, maxZ);
  return true;
}

/** Shoot `object`'s views (as it stands, root at the origin) into one atlas row of `size`² cells. Restores the renderer. */
export function bakeSpriteViews(renderer: THREE.WebGLRenderer, object: THREE.Object3D, opts: SpriteShot): SpriteViews {
  const { views, size, warmFrame } = opts;
  const holder = object.parent, at = object.position.clone(), turn = object.quaternion.clone();
  const scene = new THREE.Scene();
  scene.userData[FOLD_EXEMPT] = true; // one program for the shot at boot and in play (`debug.programFold`, programFold.ts)
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x4a3b2a, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(30, 60, 20); scene.add(sun);
  const before = { target: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), colour: renderer.getClearColor(new THREE.Color()), autoClear: renderer.autoClear, scissor: renderer.getScissorTest() };
  scene.add(object); object.position.set(0, 0, 0); object.quaternion.identity(); object.updateMatrixWorld(true);
  const centre = new THREE.Vector3(0, warmFrame?.y ?? 0, 0);
  let half = warmFrame?.half ?? 1;
  if (warmFrame === undefined) {
    const box = preciseBox(object);
    box.getCenter(centre);
    half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z, box.max.y - box.min.y) / 2 * 1.05;
  }
  const camera = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, half * 8), restored: THREE.Object3D[] = [];
  const target = new THREE.WebGLRenderTarget(size * views, size, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  // The warm pass still submits the rig and its materials. Its own frustum
  // test would otherwise compute a fresh skinned sphere vertex by vertex.
  if (warmFrame !== undefined) object.traverse(node => {
    if (node.frustumCulled) { restored.push(node); node.frustumCulled = false; }
  });
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    for (let v = 0; v < views; v++) {
      const a = (v / views) * Math.PI * 2;
      camera.position.set(centre.x + Math.sin(a) * half * 4, centre.y, centre.z + Math.cos(a) * half * 4);
      camera.lookAt(centre);
      target.viewport.set(v * size, 0, size, size); target.scissor.set(v * size, 0, size, size);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    }
  } catch (error) {
    target.dispose();
    throw error;
  } finally {
    renderer.setScissorTest(before.scissor); renderer.autoClear = before.autoClear;
    renderer.setClearColor(before.colour, before.alpha); renderer.setRenderTarget(before.target);
    for (const node of restored) node.frustumCulled = true;
    scene.remove(object); holder?.add(object); object.position.copy(at); object.quaternion.copy(turn); object.updateMatrixWorld(true);
  }
  return { texture: target.texture, views, width: half * 2, height: half * 2, offsetY: centre.y - half };
}

/** `object`'s views shot with the page's renderer; null before it has one (a headless sim, a test). */
export function shootViews(object: THREE.Object3D, opts: SpriteShot): SpriteViews | null {
  const renderer = app.render?.renderer;
  return renderer === undefined ? null : bakeSpriteViews(renderer, object, opts);
}
