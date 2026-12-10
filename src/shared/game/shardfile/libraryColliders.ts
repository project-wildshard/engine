/**
 * HOST-AUDIT HA11 (G6): a `models/library` row's colliders where `world/scenes` places it, one declared collider per copy
 * (`library.<placement>.<copy>`), each box in the world: the row's box (`centre`, `half`, `yaw`) under the copy's pose (a
 * matrix, or yaw, pitch, roll and scale composed YXZ as the page places it). Both sides install them with the shard's own
 * prop solids (`installShardfileColliders`), so the page and the server stand one set (HD39) and no cook writes them.
 *
 * Box only, the registry's shape a row can give (coordinator, 2026-12-10, HD2): a placed row's sphere, capsule or mesh
 * collider is refused by name until a zone needs one. A shard with no library, or whose placements name no row with
 * colliders, gets none. Plain rows in, plain descriptors out; three only for the matrix maths.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { ColliderDesc } from '@wildshard/engine/world/registry';

/** One copy's solids, as `installDeclaredPropColliders` takes them. */
export interface LibraryColliderRow { readonly id: string; readonly initialActive: boolean; readonly shapes: ColliderDesc[] }
type Point = readonly [number, number, number];
interface RowCollider { readonly kind: string; readonly centre?: Point; readonly half?: Point; readonly yaw?: number }
interface Row { readonly id: string; readonly colliders?: readonly RowCollider[] }
type Pose = { readonly x: number; readonly y: number; readonly z: number } & ({ readonly matrix: readonly number[] }
  | { readonly yxz: { readonly yaw: number; readonly yawAtan2?: readonly [number, number]; readonly scale: number; readonly pitch?: number; readonly roll?: number } });
interface Placement { readonly id: string; readonly model: string; readonly poses: readonly Pose[] }

const record = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A copy's pose as the page composes it (`worldScenePlacement.ts` `posed`, `modelPoseMatrix`). */
function poseMatrix(pose: Pose): Matrix4 {
  if ('matrix' in pose) return new Matrix4().fromArray([...pose.matrix]);
  const { yxz } = pose, yaw = yxz.yawAtan2 === undefined ? yxz.yaw : Math.atan2(yxz.yawAtan2[0], yxz.yawAtan2[1]);
  return new Matrix4().compose(new Vector3(pose.x, pose.y, pose.z), new Quaternion().setFromEuler(new Euler(yxz.pitch ?? 0, yaw, yxz.roll ?? 0, 'YXZ')),
    new Vector3(yxz.scale, yxz.scale, yxz.scale));
}

/** The world box of a row's box under `pose`. */
function placedBox(box: RowCollider & { readonly centre: Point; readonly half: Point }, pose: Matrix4): ColliderDesc {
  const local = new Matrix4().compose(new Vector3(...box.centre), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), box.yaw ?? 0), new Vector3(1, 1, 1));
  const at = new Vector3(), rot = new Quaternion(), size = new Vector3();
  new Matrix4().multiplyMatrices(pose, local).decompose(at, rot, size);
  return { kind: 'box', x: at.x, y: at.y, z: at.z, hx: box.half[0] * Math.abs(size.x), hy: box.half[1] * Math.abs(size.y), hz: box.half[2] * Math.abs(size.z),
    rot: { x: rot.x, y: rot.y, z: rot.z, w: rot.w } };
}

/** Every placed library row's colliders, one row per copy, in placement and pose order. */
export function libraryPlacementColliders(library: unknown, scenes: unknown): LibraryColliderRow[] {
  const models = record(library) && Array.isArray(library['models']) ? library['models'] as readonly Row[] : [];
  const rows = new Map(models.filter(row => (row.colliders?.length ?? 0) > 0).map(row => [row.id, row]));
  const placements = record(scenes) && Array.isArray(scenes['placements']) ? scenes['placements'] as readonly unknown[] : [];
  const out: LibraryColliderRow[] = [];
  if (rows.size === 0) return out;
  for (const raw of placements) {
    if (!record(raw) || typeof raw['model'] !== 'string' || !Array.isArray(raw['poses'])) continue;
    const placement = raw as unknown as Placement, row = rows.get(placement.model);
    if (row === undefined) continue;
    const boxes = (row.colliders ?? []).map(collider => {
      if (collider.kind !== 'box' || collider.centre === undefined || collider.half === undefined) {
        throw new Error(`models/library ${row.id} collider ${collider.kind}: a placed row stands box colliders only (HOST-AUDIT HA11)`);
      }
      return collider as RowCollider & { readonly centre: Point; readonly half: Point };
    });
    placement.poses.forEach((pose, copy) => {
      const matrix = poseMatrix(pose);
      out.push({ id: `library.${placement.id}.${copy}`, initialActive: true, shapes: boxes.map(box => placedBox(box, matrix)) });
    });
  }
  return out;
}
