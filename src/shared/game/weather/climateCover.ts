/**
 * HOST-AUDIT HA9 (G3): what a climate's cover reads (`cover`, format weather-climate.ts), on both sides:
 *
 * - **volumes**: the `world/tags` volumes carrying one of `cover.volumes`' tags. A volume that rides an anchor (`on`: a
 *   mover, a placed piece) is read where the anchor stands now; while any such anchor moves, the cover map starts over
 *   (`moved`). A volume whose anchor is not there covers nothing, as the tag index reads it (`shardfile/placeTags.ts`).
 * - **models**: with `cover.models`, the placed `models/library` rows with a `shelter` (a roof, a tree's crown): each
 *   placement of the row (a `world/scenes` placement naming it) is a disc at its x, z of the row's footprint, its scale.
 *
 * Both read with no allocation per ask (the anchors' poses are written into held numbers); the cover map keeps the rest.
 */
import { parsePlaceTags, type PlaceAnchor, type PlaceTags } from '@wildshard/format/placeTags';
import type { ModelLibrary } from '@wildshard/format/modelLibrary';
import type { WeatherClimate } from '@wildshard/format/weatherClimate';
import type { ClimateCoverPorts, ClimateShelter } from './climate';

/** Where an anchor stands: its position and the yaw it turns what rides it by. */
export interface ClimateAnchorPose { x: number; y: number; z: number; yaw: number }
/** Writes where `on` stands now into `out`; false when it is not there (not built yet, retired, or no reader for it). */
export type ClimateAnchorRead = (on: PlaceAnchor, out: ClimateAnchorPose) => boolean;
/** A mover's pose as a mover owner gives it (`MoverPose`): position and Euler angles. */
interface MoverPoseLike { readonly position: { readonly x: number; readonly y: number; readonly z: number }; readonly euler: { readonly y: number } }

/** An anchor read over a mover owner's poses (null for a mover it does not hold); a piece anchor is not there. */
export function moverAnchors(pose: (mover: string) => MoverPoseLike | null): ClimateAnchorRead {
  return (on, out) => {
    if (!('mover' in on)) return false;
    const at = pose(on.mover);
    if (at === null) return false;
    out.x = at.position.x; out.y = at.position.y; out.z = at.position.z; out.yaw = at.euler.y;
    return true;
  };
}

/** One cover volume, resolved once: its shape's numbers, the tags it carries, what it rides and where it was last read. */
interface CoverVolume {
  readonly kind: 'box' | 'sphere' | 'cylinder';
  readonly at: readonly [number, number, number];
  readonly yaw: number;
  /** box half extents; sphere and cylinder radius in [0]; a cylinder's height in [1] (Infinity for an endless column) */
  readonly size: readonly [number, number, number];
  readonly tags: readonly string[];
  readonly on: PlaceAnchor | undefined;
  /** the anchor's last pose: NaN while it was not there */
  readonly last: ClimateAnchorPose;
}

/** Whether (x, y, z) stands in `volume`, carried by its anchor's pose when it rides one (the tag index's own carry and test). */
function holds(volume: CoverVolume, anchored: ClimateAnchorPose | null, x: number, y: number, z: number): boolean {
  const [lx0, ly0, lz0] = volume.at;
  let cx = lx0, cy = ly0, cz = lz0, yaw = volume.yaw;
  if (anchored !== null) {
    const c = Math.cos(anchored.yaw), s = Math.sin(anchored.yaw);
    cx = anchored.x + lx0 * c + lz0 * s; cy = anchored.y + ly0; cz = anchored.z - lx0 * s + lz0 * c; yaw += anchored.yaw;
  }
  const dx = x - cx, dy = y - cy, dz = z - cz, [a, b, d] = volume.size;
  if (volume.kind === 'sphere') return dx * dx + dy * dy + dz * dz <= a * a;
  if (volume.kind === 'cylinder') return dx * dx + dz * dz <= a * a && (b === Infinity || (dy >= 0 && dy <= b));
  const c = Math.cos(yaw), s = Math.sin(yaw), lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) <= a && Math.abs(dy) <= b && Math.abs(lz) <= d;
}

/** The cover ports of `world/tags` volumes carrying one of `covering`'s tags, anchored ones read through `anchor`. */
export function climateVolumeCover(section: unknown, covering: readonly string[], anchor?: ClimateAnchorRead): Pick<ClimateCoverPorts, 'inVolume' | 'moved'> {
  const tags: PlaceTags = section === undefined ? { tags: [] } : parsePlaceTags(section);
  const volumes: CoverVolume[] = (tags.volumes ?? []).filter(row => row.tags.some(tag => covering.includes(tag))).map(row => {
    const shape = row.shape;
    const size: [number, number, number] = shape.kind === 'box' ? shape.half : shape.kind === 'sphere' ? [shape.radius, 0, 0] : [shape.radius, shape.height ?? Infinity, 0];
    return { kind: shape.kind, at: shape.at, yaw: shape.kind === 'box' ? shape.yaw ?? 0 : 0, size, tags: row.tags, on: row.on,
      last: { x: Number.NaN, y: Number.NaN, z: Number.NaN, yaw: Number.NaN } };
  });
  const anchored = volumes.filter(volume => volume.on !== undefined), pose: ClimateAnchorPose = { x: 0, y: 0, z: 0, yaw: 0 };
  const inVolume = (tag: string, x: number, y: number, z: number): boolean => {
    for (const volume of volumes) {
      if (!volume.tags.includes(tag)) continue;
      if (volume.on === undefined) { if (holds(volume, null, x, y, z)) return true; continue; }
      if (anchor?.(volume.on, pose) === true && holds(volume, pose, x, y, z)) return true;
    }
    return false;
  };
  if (anchored.length === 0) return { inVolume };
  // an anchored volume's cover moves with it: any anchor off its last pose (or come or gone) starts the map over
  const moved = (): boolean => {
    let any = false;
    for (const volume of anchored) {
      const { last } = volume, here = volume.on !== undefined && anchor?.(volume.on, pose) === true;
      const x = here ? pose.x : Number.NaN, y = here ? pose.y : Number.NaN, z = here ? pose.z : Number.NaN, yaw = here ? pose.yaw : Number.NaN;
      if (Object.is(x, last.x) && Object.is(y, last.y) && Object.is(z, last.z) && Object.is(yaw, last.yaw)) continue;
      last.x = x; last.y = y; last.z = z; last.yaw = yaw; any = true;
    }
    return any;
  };
  return { inVolume, moved };
}

/** How far a library row reaches from its origin on the ground (m): a crown by its contact shadow first, a roof by its
 *  colliders first; then the other, then a card's half width. 0 when nothing says. */
function footprint(row: ModelLibrary['models'][number]): number {
  let colliders = 0;
  for (const collider of row.colliders ?? []) {
    if (collider.kind === 'box') colliders = Math.max(colliders, Math.hypot(collider.centre[0], collider.centre[2]) + Math.hypot(collider.half[0], collider.half[2]));
    else if (collider.kind === 'sphere') colliders = Math.max(colliders, Math.hypot(collider.centre[0], collider.centre[2]) + collider.radius);
    else if (collider.kind === 'capsule') colliders = Math.max(colliders, Math.max(Math.hypot(collider.from[0], collider.from[2]), Math.hypot(collider.to[0], collider.to[2])) + collider.radius);
  }
  const contact = row.contact?.radius ?? 0, card = (row.card?.size[0] ?? 0) / 2;
  const [first, second] = row.shelter?.kind === 'crown' ? [contact, colliders] : [colliders, contact];
  return first > 0 ? first : second > 0 ? second : card;
}

/** A placement as `world/scenes` gives it: the model it places and its poses (a matrix, or yaw and scale). */
interface PlacedModel { readonly model: string; readonly poses: readonly { readonly x: number; readonly z: number; readonly matrix?: readonly number[]; readonly yxz?: { readonly scale: number } }[] }

/** The shelter discs of every placed `models/library` row with a `shelter`: one per pose, at its x, z, the row's
 *  footprint times the pose's scale. */
export function climateShelters(library: Pick<ModelLibrary, 'models'> | undefined, placements: readonly unknown[]): ClimateShelter[] {
  const rows = new Map((library?.models ?? []).flatMap(row => {
    const reach = row.shelter === undefined ? 0 : footprint(row);
    return row.shelter === undefined || reach <= 0 ? [] : [[row.id, { reach, share: row.shelter.share, kind: row.shelter.kind }] as const];
  }));
  const out: ClimateShelter[] = [];
  if (rows.size === 0) return out;
  for (const raw of placements) {
    if (typeof raw !== 'object' || raw === null || !('model' in raw) || !('poses' in raw)) continue;
    const placed = raw as PlacedModel, row = rows.get(placed.model);
    if (row === undefined) continue;
    for (const pose of placed.poses) {
      const m = pose.matrix, scale = m === undefined ? pose.yxz?.scale ?? 1 : Math.hypot(m[0] ?? 0, m[1] ?? 0, m[2] ?? 0);
      out.push({ x: pose.x, z: pose.z, radius: row.reach * Math.abs(scale), share: row.share, kind: row.kind });
    }
  }
  return out;
}

/** A climate's cover ports from a shard's sections (`read` gives a section by name, or undefined): its volumes' tags in
 *  `world/tags`, and with `cover.models` the shelter of placed library rows. Empty for a climate with no `cover`. */
export function climateCoverPorts(climate: WeatherClimate, read: (section: string) => unknown, anchor?: ClimateAnchorRead): ClimateCoverPorts {
  const cover = climate.cover;
  if (cover === undefined) return {};
  const covering = cover.volumes ?? [], tags = covering.length === 0 ? undefined : read('world/tags');
  const volumes = tags === undefined ? {} : climateVolumeCover(tags, covering, anchor);
  if (!cover.models) return volumes;
  const scenes = read('world/scenes') as { readonly placements?: readonly unknown[] } | undefined;
  return { ...volumes, shelters: climateShelters(read('models/library') as ModelLibrary | undefined, scenes?.placements ?? []) };
}
