/**
 * The game's physics queries (PHYSICS.md §Architecture): every collision question the game asks goes through here —
 * floors under a point, what a ray / bolt / blade meets, whether one point sees another. Each answer carries what
 * was hit: the point, the surface normal, the distance, its material (bolts stick in wood, glance off stone; impact
 * sounds and dust by material) and its owner (the piece, door or animal behind the collider).
 */
import { RawVector } from '@dimforge/rapier3d-simd/raw.js';
import type { Ball, Collider, Ray, Shape } from '@dimforge/rapier3d-simd';
import type { Physics } from './Physics';
import { GROUP, queryGroups, type GroupName } from './groups';
import { tagOf, type Material } from './surface';
import { PLATFORM_COLLIDER_OWNER } from './stripColliders';
import { CHUNK_HALF } from '../core/config';

interface Vec3 { x: number; y: number; z: number }

/** First world contact through at most four invisible edge strips. Radius zero casts a segment; positive radius sweeps a ball.
 * Distance stays relative to the original start. The caller supplies the actual physics owner. */
export function worldHit(physics: Physics, a: Vec3, b: Vec3, radius: number): Hit | null {
  let from = a, skip: Hit['collider'] | undefined, travelled = 0;
  for (let pass = 0; pass < 4; pass++) {
    const hit = radius > 0 ? sweepBall(physics, from, b, radius, undefined, skip) : castSegment(physics, from, b, undefined, skip);
    if (hit?.material !== 'edge') { if (hit) hit.distance += travelled; return hit; }
    travelled += hit.distance; from = hit.point; skip = hit.collider;
  }
  return null;
}

export interface Hit {
  point: Vec3;
  normal: Vec3;
  distance: number;
  material: Material;
  owner: unknown;
  collider: Collider;
}

const WORLD: readonly GroupName[] = ['WORLD'];
const rays = new WeakMap<Physics, Ray>();
const rayOf = (physics: Physics): Ray => {
  let ray = rays.get(physics);
  if (!ray) { ray = new physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }); rays.set(physics, ray); }
  return ray;
};

/**
 * The top of the first world surface (terrain, deck, floor, rock) straight below (x, fromY, z), within `maxDrop`;
 * undefined when there is none. `exclude`: a collider the ray passes through (the caller's own body).
 */
export function floorBelow(physics: Physics, x: number, z: number, fromY: number, maxDrop: number, exclude?: Collider, only?: (collider: Collider) => boolean, minNormalY?: number): number | undefined {
  const ray = rayOf(physics);
  ray.origin.x = x; ray.origin.y = fromY; ray.origin.z = z;
  ray.dir.x = 0; ray.dir.y = -1; ray.dir.z = 0;
  if (minNormalY !== undefined) {
    const slope = physics.castRayAndGetNormal(ray, maxDrop, true, physics.R.QueryFilterFlags.EXCLUDE_SENSORS, queryGroups(WORLD), exclude, undefined, only);
    // A solid ray starting inside a wall hits at zero. Its origin is not a floor.
    return slope !== null && slope.timeOfImpact > 0 && slope.normal.y >= minNormalY ? fromY - slope.timeOfImpact : undefined;
  }
  const hit = physics.castRay(ray, maxDrop, true, physics.R.QueryFilterFlags.EXCLUDE_SENSORS, queryGroups(WORLD), exclude, undefined, only);
  return hit ? fromY - hit.timeOfImpact : undefined;
}

/**
 * The first thing along the ray from `origin` in direction `dir` (unit length) within `maxDist`, among the kinds in
 * `sees` (default: the world — terrain, structures, props, trunks). Null when nothing is hit. `solid: false` casts hollow:
 * from inside a shape the hit is where the ray leaves it, not its start.
 */
export function castRay(physics: Physics, origin: Vec3, dir: Vec3, maxDist: number, sees: readonly GroupName[] = WORLD, exclude?: Collider, solid = true): Hit | null {
  const ray = rayOf(physics);
  ray.origin.x = origin.x; ray.origin.y = origin.y; ray.origin.z = origin.z;
  ray.dir.x = dir.x; ray.dir.y = dir.y; ray.dir.z = dir.z;
  const hit = physics.castRayAndGetNormal(ray, maxDist, solid, physics.R.QueryFilterFlags.EXCLUDE_SENSORS, queryGroups(sees), exclude);
  if (!hit) return null;
  const t = hit.timeOfImpact, tag = tagOf(hit.collider);
  return {
    point: { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t },
    normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
    distance: t, material: tag?.material ?? 'wood', owner: tag?.owner ?? null, collider: hit.collider,
  };
}

/** The first world hit on the segment a → b (null: the segment is clear). */
export function castSegment(physics: Physics, a: Vec3, b: Vec3, sees: readonly GroupName[] = WORLD, exclude?: Collider): Hit | null {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return null;
  return castRay(physics, a, { x: dx / len, y: dy / len, z: dz / len }, len, sees, exclude);
}

/** Does `from` see `to`? — no world surface on the segment between them, short of `slack` metres before `to` (the target's own body). */
export function lineOfSight(physics: Physics, from: Vec3, to: Vec3, slack = 0.3, exclude?: Collider): boolean {
  const hit = castSegment(physics, from, to, WORLD, exclude);
  if (!hit) return true;
  return hit.distance >= Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) - slack;
}

const balls = new WeakMap<Physics, Map<number, Ball>>();

/**
 * Sweep a ball of `radius` from `a` to `b` (a bolt's flight over one step, a thrown thing): the first world surface it
 * touches, with the ball's centre at `point` when it does. Null when the sweep is clear.
 */
export function sweepBall(physics: Physics, a: Vec3, b: Vec3, radius: number, sees: readonly GroupName[] = WORLD, exclude?: Collider, as: GroupName = 'PLAYER'): Hit | null {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return null;
  let byR = balls.get(physics);
  if (!byR) { byR = new Map(); balls.set(physics, byR); }
  let ball = byR.get(radius);
  if (!ball) { ball = new physics.R.Ball(radius); byR.set(radius, ball); }
  const dir = { x: dx / len, y: dy / len, z: dz / len };
  const hit = physics.world.castShape(a, { x: 0, y: 0, z: 0, w: 1 }, dir, ball, 0, len, true, physics.R.QueryFilterFlags.EXCLUDE_SENSORS, queryGroups(sees, as), exclude);
  if (!hit) return null;
  const t = hit.time_of_impact, tag = tagOf(hit.collider);
  return {
    point: { x: a.x + dir.x * t, y: a.y + dir.y * t, z: a.z + dir.z * t },
    normal: { x: hit.normal2.x, y: hit.normal2.y, z: hit.normal2.z },
    distance: t, material: tag?.material ?? 'wood', owner: tag?.owner ?? null, collider: hit.collider,
  };
}

/** Materials a bolt / arrow sticks in; anything else it glances off (stone, rock, metal, shell). */
export function sticksIn(m: Material): boolean {
  return m === 'wood' || m === 'planks' || m === 'flesh' || m === 'grass' || m === 'sand' || m === 'wetSand' || m === 'ground' || m === 'felt' || m === 'earth';
}

/** Load-time upright capsule admission against current collider poses, including a just-restored deck, without stepping the world. */
export function canStandAt(physics: Physics, feet: Vec3, dimensions: { radius: number; height: number; blockedBy?: readonly GroupName[] }, floorOwner: unknown, exclude?: Collider): boolean {
  if (![feet.x, feet.y, feet.z, dimensions.radius, dimensions.height].every(Number.isFinite)
    || dimensions.radius <= 0 || dimensions.height < dimensions.radius * 2) return false;
  const mask = [...new Set(dimensions.blockedBy ?? WORLD)].reduce((bits, group) => bits + GROUP[group], 0) << 16;
  const { R } = physics, shape = new R.Capsule(Math.max(0.01, dimensions.height / 2 - dimensions.radius), dimensions.radius);
  const centre = { x: feet.x, y: feet.y + dimensions.height / 2 + 0.03, z: feet.z }, rotation = { x: 0, y: 0, z: 0, w: 1 };
  const ray = new R.Ray({ x: feet.x, y: feet.y + 0.1, z: feet.z }, { x: 0, y: -1, z: 0 });
  const admitted = { clear: true, floor: false };
  // Direct collider queries use the restored transforms even before Rapier updates its next-step broad phase.
  physics.world.forEachCollider(collider => {
    if (!collider.isEnabled() || collider.isSensor() || collider.handle === exclude?.handle || (collider.collisionGroups() & mask) === 0) return;
    if (collider.intersectsShape(shape, centre, rotation)) admitted.clear = false;
    if (tagOf(collider)?.owner === floorOwner) {
      const hit = collider.castRayAndGetNormal(ray, 0.15, true);
      if (hit !== null && hit.normal.y >= 0.99 && Math.abs(hit.timeOfImpact - 0.1) < 0.01) admitted.floor = true;
    }
  });
  return admitted.clear && admitted.floor;
}

/** A collider's reach from its own position: a sphere about it its shape never leaves, or Infinity for a shape with no cheap bound
 *  (a mesh, a heightfield, a compound), which every query then tests. Kept per shape object: Rapier's `setShape` and its shape
 *  edits replace or drop the collider's cached shape, so a changed collider is measured afresh. */
const REACH = new WeakMap<Shape, number>();
function reachOf(R: Physics['R'], collider: Collider): number {
  const shape = collider.shape, known = REACH.get(shape);
  if (known !== undefined) return known;
  let reach = Infinity;
  if (shape instanceof R.Ball) reach = shape.radius;
  else if (shape instanceof R.Cuboid) reach = Math.hypot(shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z);
  else if (shape instanceof R.RoundCuboid) reach = Math.hypot(shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z) + shape.borderRadius;
  else if (shape instanceof R.Capsule) reach = shape.halfHeight + shape.radius;
  else if (shape instanceof R.Cylinder || shape instanceof R.Cone) reach = Math.hypot(shape.halfHeight, shape.radius);
  else if (shape instanceof R.ConvexPolyhedron || shape instanceof R.RoundConvexPolyhedron) {
    const v = shape.vertices;
    let far = 0;
    for (let i = 0; i + 2 < v.length; i += 3) far = Math.max(far, Math.hypot(v[i] ?? 0, v[i + 1] ?? 0, v[i + 2] ?? 0));
    reach = shape instanceof R.RoundConvexPolyhedron ? far + shape.borderRadius : far;
  }
  if (!Number.isFinite(reach)) reach = Infinity;
  REACH.set(shape, reach);
  return reach;
}

/** NL13b5: how far above a stand's height a floor may rise, how far below it may fall, and the skin feet keep above the highest. */
export const CLEAR_STAND = { lift: 0.5, drop: 1.5, skin: 0.05 } as const;
/**
 * NET-LAG NL13b5: the feet height an upright capsule takes standing at `x`, `z` near `fromY`, or undefined when it can't stand
 * there clear. Its footprint is its centre and eight points round its rim; each needs a world floor between `CLEAR_STAND.lift`
 * above `fromY` and `CLEAR_STAND.drop` below, the floors may differ by at most `lift` (more is an edge), and nothing solid may be
 * inside the capsule standing there. It stands at `fromY`, or `skin` above the highest floor when that rises over it. Collider
 * poses are read directly, as `canStandAt` does: a room seats before its first step.
 */
export function clearStand(physics: Physics, x: number, z: number, fromY: number, dimensions: { readonly radius: number; readonly height: number }, exclude?: Collider): number | undefined {
  const { radius, height } = dimensions, { lift, drop, skin } = CLEAR_STAND;
  if (![x, z, fromY, radius, height].every(Number.isFinite) || radius <= 0 || height < radius * 2) return undefined;
  const { R } = physics, { raw } = physics.world.colliders;
  // Only a collider that can reach the column the footprint rays and the standing capsule fill can answer either; a room's world
  // has thousands (one zone: 2,687), so the rest are passed over by their bounding sphere, not cast at one by one. The column runs
  // from the rays' lowest reach to the top of a capsule standing on the highest floor they may find.
  const low = fromY - drop, top = fromY + lift + skin + height + 0.03;
  const world: Collider[] = [];
  physics.world.forEachCollider(collider => {
    if (!collider.isEnabled() || collider.isSensor() || collider.handle === exclude?.handle || ((collider.collisionGroups() >>> 16) & GROUP.WORLD) === 0) return;
    const reach = reachOf(R, collider);
    if (reach !== Infinity) {
      const at = collider.translation();
      const dx = Math.max(0, Math.abs(at.x - x) - radius), dz = Math.max(0, Math.abs(at.z - z) - radius), dy = at.y < low ? low - at.y : at.y > top ? at.y - top : 0;
      if (dx * dx + dy * dy + dz * dz > (reach + 0.01) ** 2) return;
    }
    world.push(collider);
  });
  // Each footprint ray goes through the same set of colliders. Reuse the
  // native inputs that Collider.castRay would allocate for every collider.
  const down = new RawVector(0, -1, 0);
  let lowest = Infinity, high = -Infinity;
  try {
    const origin = new RawVector(x, fromY + lift, z);
    try {
      for (let point = -1; point < 8; point++) {
        const angle = point * Math.PI / 4;
        origin.x = point < 0 ? x : x + Math.cos(angle) * radius;
        origin.z = point < 0 ? z : z + Math.sin(angle) * radius;
        let near = Infinity;
        for (const collider of world) {
          const t = raw.coCastRay(collider.handle, origin, down, lift + drop, true);
          if (t >= 0 && t < near) near = t;
        }
        if (near === Infinity) return undefined;
        const floor = fromY + lift - near;
        lowest = Math.min(lowest, floor); high = Math.max(high, floor);
      }
    } finally { origin.free(); }
  } finally { down.free(); }
  if (high - lowest > lift) return undefined;
  const feet = high > fromY ? high + skin : fromY, shape = new R.Capsule(Math.max(0.01, height / 2 - radius), radius);
  const centre = { x, y: feet + height / 2 + 0.03, z }, rotation = { x: 0, y: 0, z: 0, w: 1 };
  return world.some(collider => collider.intersectsShape(shape, centre, rotation)) ? undefined : feet;
}

/** Rebind the original parentless baked box without allocating or changing its state.
 * The tolerance and first-match order retain the native continuation's lookup. */
export function staticBoxCollider(physics: Physics, box: { readonly x: number; readonly z: number; readonly hw: number; readonly hd: number; readonly yTop: number; readonly yBottom: number }): Collider | null {
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-3;
  const found: Collider[] = [], cy = (box.yTop + box.yBottom) / 2, hy = (box.yTop - box.yBottom) / 2;
  physics.world.forEachCollider(collider => {
    const at = collider.translation(), half = collider.halfExtents();
    if (half !== null && collider.parent() === null && near(at.x, box.x) && near(at.y, cy) && near(at.z, box.z)
      && near(half.x, box.hw) && near(half.y, hy) && near(half.z, box.hd)) found.push(collider);
  });
  return found[0] ?? null;
}

/** Admission-only check for an enabled static ground collider. No simulation
 * tick or query-pipeline update is needed for newly admitted native terrain. */
export function hasStaticGround(physics: Physics): boolean {
  let found = false;
  physics.world.forEachCollider(collider => {
    const parent = collider.parent();
    if (collider.isEnabled() && !collider.isSensor() && (parent === null || parent.isFixed())
      && tagOf(collider)?.material === 'ground') found = true;
  });
  return found;
}

/** GC30: the middle of each cell edge, 1 m in (a cell's own frame), where every platform edge has its 8 m entryway. */
export const CELL_ENTRYWAYS: readonly (readonly [number, number])[] = [[0, CHUNK_HALF - 1], [0, 1 - CHUNK_HALF], [CHUNK_HALF - 1, 0], [1 - CHUNK_HALF, 0]];
/**
 * GC30: whether a cell's world has its own ground within `reach` of road height (y 0) at all four entryways, so a walker coming off the
 * road stands. Asked of each collider, not the broad phase: a world that has never stepped has an empty one. The road's strips copied
 * into the cell (its seams) don't count. One zone's sky islands have none, and a walker set down there fell out of the world.
 */
export function entrywaysStand(physics: Physics, reach = 8): boolean {
  const stands = entrywayProbe(physics, reach);
  return CELL_ENTRYWAYS.every(([x, z]) => stands(x, z));
}
/**
 * GC30b: the same probe at the one entryway on the side nearest `x`, `z` (a cell's own frame): whether a walker crossing in there
 * from the road stands. Held solids (`NearColliders`) must be up around that entryway first.
 */
export function entrywayStands(physics: Physics, x: number, z: number, reach = 8): boolean {
  const side = Math.abs(x) > Math.abs(z) ? (x > 0 ? 2 : 3) : (z > 0 ? 0 : 1), [ex, ez] = CELL_ENTRYWAYS[side] ?? [0, 0];
  return entrywayProbe(physics, reach)(ex, ez);
}
function entrywayProbe(physics: Physics, reach: number): (x: number, z: number) => boolean {
  const ray = new physics.R.Ray({ x: 0, y: reach, z: 0 }, { x: 0, y: -1, z: 0 }), world: Collider[] = [];
  physics.world.forEachCollider(collider => { if (!collider.isSensor() && ((collider.collisionGroups() >>> 16) & GROUP.WORLD) !== 0 && tagOf(collider)?.owner !== PLATFORM_COLLIDER_OWNER) world.push(collider); });
  return (x, z) => { ray.origin = { x, y: reach, z }; return world.some(collider => collider.castRay(ray, reach * 2, true) >= 0); };
}

/** HOST-AUDIT HA29 (G26): how far from a point the open-ground search looks, ring by ring, and how many bearings each ring tries. */
export const OPEN_GROUND = { rings: [0.75, 1.5, 2.5, 4, 6, 9], bearings: 12, rise: [0, 1.5, 3] } as const;
/**
 * HA29 (G26): the nearest open ground to (x, y, z): where an upright capsule stands clear (`clearStand`), at the point
 * itself, else on rings round it, nearest first, each tried from the point's height and then from above (a buried
 * player climbs out). `skip` refuses a place (a volume the shard marks that no player is put in). Undefined when nothing
 * in reach is open: the caller falls back to its post.
 */
export function openGroundNear(physics: Physics, at: Vec3, dimensions: { readonly radius: number; readonly height: number }, skip?: (x: number, y: number, z: number) => boolean, exclude?: Collider): Vec3 | undefined {
  if (![at.x, at.y, at.z].every(Number.isFinite)) return undefined;
  const tryAt = (x: number, z: number): Vec3 | undefined => {
    for (const rise of OPEN_GROUND.rise) {
      const y = clearStand(physics, x, z, at.y + rise, dimensions, exclude);
      if (y !== undefined && skip?.(x, y, z) !== true) return { x, y, z };
    }
    return undefined;
  };
  const here = tryAt(at.x, at.z);
  if (here !== undefined) return here;
  for (const ring of OPEN_GROUND.rings) for (let turn = 0; turn < OPEN_GROUND.bearings; turn++) {
    const angle = turn / OPEN_GROUND.bearings * Math.PI * 2, found = tryAt(at.x + Math.sin(angle) * ring, at.z + Math.cos(angle) * ring);
    if (found !== undefined) return found;
  }
  return undefined;
}
