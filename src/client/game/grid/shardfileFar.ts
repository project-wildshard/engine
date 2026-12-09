import { Box3, Matrix3, Matrix4, Mesh, BufferAttribute, BufferGeometry, Float32BufferAttribute, type Object3D } from 'three';
import { prepareRigLoader } from '@wildshard/engine/anim/rig';
import { workSlice } from '@wildshard/engine/core/workSlice';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NEAR_COLOUR, NEAR_LIGHT, nearPlaceholderCost, type NearPlaceholder } from '@wildshard/format/nearPlaceholder';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { FarPrepared } from './farView';
import { decodeFarImpostor } from './farImpostorView';

function isMesh(node: Object3D): node is Mesh { return node instanceof Mesh; }
/** three's merge returns null for parts whose attributes differ (its typing omits it). */
const merge: (parts: BufferGeometry[]) => BufferGeometry | null = mergeGeometries;

/** What a shardfile's far proxy reads (O26: read from its sections, not a whole admitted product): its far row, its props'
 * far GLB and its first fog key's colour (the haze). */
export interface ShardfileFarRows {
  readonly far: Shardfile['far']; readonly farRef: string | null;
  readonly fog: Shardfile['look']['keys'][number]['fog']['colour'] | null;
}
/** What a shardfile's near view reads (G608: from its sections, not a whole admitted product): its near row, its first fog
 * key's colour (the haze) and the file inventory its near cost is checked against. */
export interface ShardfileNearRows {
  readonly near: NearPlaceholder; readonly fog: ShardfileFarRows['fog'];
  readonly inventory: Parameters<typeof nearPlaceholderCost>[1];
}
/** Authored mesh worlds ship their one-draw proxy inside their product, without a second baked-folder copy. */
export async function loadShardfileFar(rows: ShardfileFarRows, read: (ref: string) => Promise<Uint8Array>): Promise<{ prepared: FarPrepared; bytes: number }> {
  const { far, farRef: ref } = rows;
  // A scene upload can declare no distant geometry. It owns no baked far.json;
  // represent its actual empty view instead of requesting an invented fallback.
  if (far === null && ref === null) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([], 3));
    return { prepared: { geometry, positionalMask: true, look: shardfileHaze(rows.fog), impostor: null }, bytes: 0 };
  }
  if (far === null || ref === null || !far.files.includes(ref)) throw new Error('Authored world has no declared far GLB');
  const gltf = await (await prepareRigLoader()).createRigLoader().parseAsync((await read(ref)).slice().buffer, '');
  gltf.scene.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  gltf.scene.traverse(node => {
    if (!isMesh(node)) return;
    meshes.push(node);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose();
  });
  const mesh = meshes[0];
  if (meshes.length !== 1 || mesh === undefined) {
    for (const node of meshes) node.geometry.dispose();
    throw new Error('Authored far GLB must contain one mesh');
  }
  const geometry = mesh.geometry;
  poseInPlace(geometry, mesh.matrixWorld);
  // G539: its baked impostor, when the build gave it one
  const impostor = far.impostor === undefined ? null : await decodeFarImpostor(far.impostor, await read(far.impostor.file));
  return { prepared: { geometry, positionalMask: true, look: shardfileHaze(rows.fog), impostor }, bytes: far.decoded + far.gpu };
}

const SPHERE_BOX = new Box3();
/** A plain float attribute three's per-vertex accessors would read: its own Float32Array, not normalized, three wide. */
function plainFloat3(attribute: unknown): attribute is BufferAttribute & { array: Float32Array } {
  return attribute instanceof BufferAttribute && attribute.array instanceof Float32Array && !attribute.normalized && attribute.itemSize === 3;
}
/** DF11: `geometry.applyMatrix4(matrix)` with the position and normal passes read straight from their arrays. three's passes
 *  box every component through `getX`/`fromBufferAttribute` (~15 KB a dock frame while a neighbour's far proxy loads). The
 *  arithmetic is three's (`Vector3.applyMatrix4`, `applyNormalMatrix` = `applyMatrix3` then `normalize`), in its order, so the
 *  float32 results are the same bits; tangents, other attribute kinds and the bounds stay three's own. */
export function poseInPlace(geometry: BufferGeometry, matrix: Matrix4): void {
  const position = geometry.attributes['position'], normal = geometry.attributes['normal'];
  if (geometry.attributes['tangent'] !== undefined || (position !== undefined && !plainFloat3(position)) || (normal !== undefined && !plainFloat3(normal))) {
    geometry.applyMatrix4(matrix); return;
  }
  if (position !== undefined) {
    const a = position.array, e = matrix.elements;
    for (let i = 0, l = position.count; i < l; i++) {
      const o = i * 3, x = a[o] ?? 0, y = a[o + 1] ?? 0, z = a[o + 2] ?? 0;
      const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      a[o] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
      a[o + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
      a[o + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
    }
    position.needsUpdate = true;
  }
  if (normal !== undefined) {
    const a = normal.array, e = new Matrix3().getNormalMatrix(matrix).elements;
    for (let i = 0, l = normal.count; i < l; i++) {
      const o = i * 3, x = a[o] ?? 0, y = a[o + 1] ?? 0, z = a[o + 2] ?? 0;
      const nx = e[0] * x + e[3] * y + e[6] * z, ny = e[1] * x + e[4] * y + e[7] * z, nz = e[2] * x + e[5] * y + e[8] * z;
      const s = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      a[o] = nx * s; a[o + 1] = ny * s; a[o + 2] = nz * s;
    }
    normal.needsUpdate = true;
  }
  if (position === undefined || geometry.morphAttributes.position !== undefined) {
    if (geometry.boundingBox !== null) geometry.computeBoundingBox();
    if (geometry.boundingSphere !== null) geometry.computeBoundingSphere();
    return;
  }
  // three's computeBoundingBox / computeBoundingSphere for a plain position with no morph targets, by the array: the
  // same Math.min / Math.max box, (min + max) * 0.5 centre and largest squared distance. A NaN result goes back to three's
  // own pass, which also says so.
  const box = geometry.boundingBox;
  if (box !== null) {
    float3Box(position.array, position.count, box);
    if (Number.isNaN(box.min.x) || Number.isNaN(box.min.y) || Number.isNaN(box.min.z)) geometry.computeBoundingBox();
  }
  const sphere = geometry.boundingSphere;
  if (sphere !== null) {
    const center = float3Box(position.array, position.count, SPHERE_BOX).getCenter(sphere.center), a = position.array;
    const cx = center.x, cy = center.y, cz = center.z;
    let maxRadiusSq = 0;
    for (let i = 0, l = position.count; i < l; i++) {
      const o = i * 3, dx = cx - (a[o] ?? 0), dy = cy - (a[o + 1] ?? 0), dz = cz - (a[o + 2] ?? 0);
      maxRadiusSq = Math.max(maxRadiusSq, dx * dx + dy * dy + dz * dz);
    }
    sphere.radius = Math.sqrt(maxRadiusSq);
    if (Number.isNaN(sphere.radius)) geometry.computeBoundingSphere();
  }
}
/** three's `Box3.setFromBufferAttribute` over a plain float3 array: empty, then each point's Math.min / Math.max */
function float3Box(a: Float32Array, count: number, box: Box3): Box3 {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const o = i * 3, x = a[o] ?? 0, y = a[o + 1] ?? 0, z = a[o + 2] ?? 0;
    minX = Math.min(minX, x); minY = Math.min(minY, y); minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); maxZ = Math.max(maxZ, z);
  }
  box.min.set(minX, minY, minZ); box.max.set(maxX, maxY, maxZ);
  return box;
}

/** A shardfile's own placeholder look: pbr, its air its first fog key's colour. */
function shardfileHaze(fog: ShardfileFarRows['fog']): FarPrepared['look'] {
  return { family: 'pbr', haze: { colour: fog ?? [1, 1, 1] } };
}

const IDENTITY = new Matrix4();
/** GC6: a mesh's geometry in its scene pose. The loader's accessor bounds would be recomputed from every vertex by
 *  `applyMatrix4` (two passes; ~45 % of the near bake's main-thread time on one zone to a second zone, where the neighbours' near
 *  views load on the road beside the entry's preparation), and nothing reads a part's bounds: the merged draw computes its
 *  own once. An identity pose is no transform at all. */
export function bakePose(node: Mesh): BufferGeometry {
  const geometry = node.geometry;
  geometry.boundingBox = null; geometry.boundingSphere = null;
  return node.matrixWorld.equals(IDENTITY) ? geometry : geometry.applyMatrix4(node.matrixWorld);
}

/**
 * G348: any shardfile's own near placeholder (its admitted `near` row, which `wildshard build` bakes for every terrain
 * shardfile, an unknown uploaded one included): its content GLBs' meshes merged into the near view's one draw, masked by
 * position (an authored GLB's UVs carry no region contract), charged its admitted content residency. It never owns its
 * cell: a shardfile's own L1 / L0 tiles are its real world (the template's buildings live in its props, which the bake
 * cannot see), so they keep refining over it. A terrain-only row (L1 height tiles) is not drawn yet and rejects, so the
 * far proxy stays. Rejects when the shardfile declares no near content.
 */
export async function loadShardfileNear(rows: ShardfileNearRows, read: (ref: string) => Promise<Uint8Array>): Promise<{ prepared: FarPrepared; bytes: number; owns: boolean }> {
  const near = rows.near;
  if (near.content.length === 0) throw new Error('Shardfile declares no near content');
  const cost = nearPlaceholderCost(near, rows.inventory), loader = (await prepareRigLoader()).createRigLoader(), parts: BufferGeometry[] = [], lights: BufferGeometry[] = [], colours: BufferGeometry[] = [];
  // GC36 / RP4: a neighbour's near placeholder loads while the traveller walks to its edge. Baking every mesh's pose in one
  // go held the frame 60 to 170 ms per content file (Chromium, one zone to a second zone); it now lets a frame through between meshes.
  const slice = workSlice();
  try {
    for (const ref of near.content) {
      const gltf = await loader.parseAsync((await read(ref)).slice().buffer, '');
      gltf.scene.updateMatrixWorld(true);
      const meshes: Mesh[] = [];
      gltf.scene.traverse(node => { if (isMesh(node)) meshes.push(node); });
      for (const node of meshes) {
        await slice.check();
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose();
        // NM13: the light layer stays apart from the lit draw (drawn additively, unlit)
        (node.name === NEAR_LIGHT ? lights : node.name === NEAR_COLOUR ? colours : parts).push(bakePose(node));
      }
    }
  } catch (error) { for (const part of [...parts, ...lights, ...colours]) part.dispose(); throw error; }
  const [first] = parts;
  if (first === undefined) throw new Error('Near content has no mesh');
  const geometry = parts.length === 1 ? first : merge(parts);
  if (parts.length > 1) for (const part of parts) part.dispose();
  if (geometry === null) throw new Error('Near content has no mergeable mesh');
  const light = lights.length === 0 ? null : lights.length === 1 ? lights[0] ?? null : merge(lights);
  if (lights.length > 1) for (const part of lights) part.dispose();
  const colour = colours.length === 0 ? null : colours.length === 1 ? colours[0] ?? null : merge(colours);
  if (colours.length > 1) for (const part of colours) part.dispose();
  return { prepared: { geometry, positionalMask: true, look: shardfileHaze(rows.fog), ...(light === null ? {} : { light }), ...(colour === null ? {} : { colour }) }, bytes: cost.content.resident, owns: false };
}
