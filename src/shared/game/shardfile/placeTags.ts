import { linksTagged, parsePlaceTags, placesTagged, type PlaceAnchor, type PlaceLink, type PlacePoint, type PlaceTags, type PlaceVolume } from '@wildshard/format/placeTags';
import type { PlatformSectionName } from '@wildshard/format/sections';
import type { Shardfile } from '@wildshard/format/shardSchema';

/**
 * HOST-AUDIT HA8 (G12): the one reader of `world/tags`. A shard names its places once, in data (a point to stand on, a
 * volume to skip, a way between two points), and tags its placed rows; every system asks this index by tag or id.
 *
 * What a tag means is the shard's: this reader never compares a tag word of its own (`test/place-tags-lint.test.ts`
 * holds engine code to that). A point or volume that rides a mover or a placed piece (`on`) is read through the pose
 * port at the moment it is asked, so it moves with what it rides.
 */

/** A pose in the cell's frame: where something stands and which way it faces (radians about up). */
export interface PlacePose { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }
/** Where a mover or a placed piece stands now, or null when it is not there (not built yet, or retired). */
export interface PlaceAnchorPoses { readonly anchor: (on: PlaceAnchor) => PlacePose | null }
/** A placed row that carries tags: which family it is in (`mover`, `prop collider`, ...) and its id. */
export interface TaggedPlaceRow { readonly family: string; readonly id: string; readonly tags: readonly string[] }
/** One resolved point: its row, and its pose in the cell's frame. */
export interface ResolvedPlacePoint { readonly id: string; readonly pose: PlacePose; readonly radius: number | undefined; readonly tags: readonly string[] }

const STILL: PlaceAnchorPoses = { anchor: () => null };

/** A pose in what it rides, carried into the cell's frame (the anchor's yaw turns it about up). */
function carried(local: PlacePose, anchor: PlacePose): PlacePose {
  const cos = Math.cos(anchor.yaw), sin = Math.sin(anchor.yaw);
  return { x: anchor.x + local.x * cos + local.z * sin, y: anchor.y + local.y, z: anchor.z - local.x * sin + local.z * cos, yaw: anchor.yaw + local.yaw };
}

/** The cell-frame position of `at` read in the frame of what it rides; null when the anchor is not there. */
function anchored(at: readonly [number, number, number], yaw: number, on: PlaceAnchor | undefined, poses: PlaceAnchorPoses): PlacePose | null {
  const local: PlacePose = { x: at[0], y: at[1], z: at[2], yaw };
  if (on === undefined) return local;
  const anchor = poses.anchor(on);
  return anchor === null ? null : carried(local, anchor);
}

/** Whether a cell-frame position stands inside one volume, whose shape is already carried into the cell's frame. */
function within(volume: PlaceVolume['shape'], at: PlacePose, x: number, y: number, z: number): boolean {
  const dx = x - at.x, dy = y - at.y, dz = z - at.z;
  if (volume.kind === 'sphere') return dx * dx + dy * dy + dz * dz <= volume.radius * volume.radius;
  if (volume.kind === 'cylinder') {
    if (dx * dx + dz * dz > volume.radius * volume.radius) return false;
    return volume.height === undefined || dy >= 0 && dy <= volume.height;
  }
  const cos = Math.cos(at.yaw), sin = Math.sin(at.yaw);
  const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
  return Math.abs(lx) <= volume.half[0] && Math.abs(dy) <= volume.half[1] && Math.abs(lz) <= volume.half[2];
}

/** The `world/tags` index of one cell: points, links and volumes by tag and id, and the placed rows by tag. */
export class PlaceTagIndex {
  readonly section: PlaceTags;
  private readonly points = new Map<string, PlacePoint>();
  private readonly volumes = new Map<string, PlaceVolume>();
  private readonly rows: readonly TaggedPlaceRow[];
  private readonly poses: PlaceAnchorPoses;

  /** `input` is the admitted `world/tags` section, or undefined when the shard declares none (an empty index). */
  constructor(input: unknown, rows: readonly TaggedPlaceRow[] = [], poses: PlaceAnchorPoses = STILL) {
    this.section = input === undefined ? { tags: [] } : parsePlaceTags(input);
    for (const row of this.section.points ?? []) this.points.set(row.id, row);
    for (const row of this.section.volumes ?? []) this.volumes.set(row.id, row);
    const declared = new Set(this.section.tags.map(row => row.id));
    for (const row of rows) for (const tag of row.tags) if (!declared.has(tag)) throw new Error(`${row.family} ${row.id} carries the undeclared tag ${tag}`);
    this.rows = rows;
    this.poses = poses;
  }
  /** Whether the shard declares `tag`. */
  declares(tag: string): boolean { return this.section.tags.some(row => row.id === tag); }
  /** One point by id, resolved now; undefined when there is no such point, null while what it rides is not there. */
  point(id: string): ResolvedPlacePoint | null | undefined {
    const row = this.points.get(id);
    if (row === undefined) return undefined;
    const pose = anchored(row.at, row.yaw ?? 0, row.on, this.poses);
    return pose === null ? null : { id: row.id, pose, radius: row.radius, tags: row.tags };
  }
  /** The points carrying `tag`, resolved now, in section order; a point whose anchor is not there is left out. */
  pointsTagged(tag: string): ResolvedPlacePoint[] {
    return placesTagged(this.section, tag).flatMap(id => { const point = this.point(id); return point === null || point === undefined ? [] : [point]; });
  }
  /** The ids of the volumes carrying `tag`, in section order. */
  volumesTagged(tag: string): string[] { return placesTagged(this.section, tag).filter(id => this.volumes.has(id)); }
  /** Whether the cell-frame position stands inside the volume `id` (false when there is none, or its anchor is gone). */
  inVolume(id: string, x: number, y: number, z: number): boolean {
    const row = this.volumes.get(id);
    if (row === undefined) return false;
    const at = anchored(row.shape.at, row.shape.kind === 'box' ? row.shape.yaw ?? 0 : 0, row.on, this.poses);
    return at !== null && within(row.shape, at, x, y, z);
  }
  /** The first volume carrying `tag` that holds the position, or undefined. */
  volumeAt(tag: string, x: number, y: number, z: number): string | undefined {
    return this.volumesTagged(tag).find(id => this.inVolume(id, x, y, z));
  }
  /** Every volume id holding the position, whatever its tags. */
  volumesAt(x: number, y: number, z: number): string[] { return [...this.volumes.keys()].filter(id => this.inVolume(id, x, y, z)); }
  /** The tags of every volume holding the position, each once. */
  tagsAt(x: number, y: number, z: number): string[] {
    return [...new Set(this.volumesAt(x, y, z).flatMap(id => this.volumes.get(id)?.tags ?? []))];
  }
  /** The links carrying `tag`, as `from>to` arcs (both ways unless one way). */
  arcsTagged(tag: string): string[] { return linksTagged(this.section, tag); }
  /** The way graph's arcs out of one point: where each goes and what it costs (1 when the link names no cost). */
  arcsFrom(id: string): { readonly to: string; readonly cost: number; readonly tags: readonly string[] }[] {
    return (this.section.links ?? []).flatMap((row: PlaceLink) => {
      const cost = row.cost ?? 1, tags = row.tags ?? [];
      if (row.from === id) return [{ to: row.to, cost, tags }];
      return row.to === id && row.oneWay !== true ? [{ to: row.from, cost, tags }] : [];
    });
  }
  /** The cheapest way from one point to another over the links, as point ids, or undefined when none joins them. */
  route(from: string, to: string): string[] | undefined {
    if (!this.points.has(from) || !this.points.has(to)) return undefined;
    const cost = new Map<string, number>([[from, 0]]), back = new Map<string, string>(), open = new Set([from]);
    while (open.size > 0) {
      let here = '', least = Infinity;
      for (const id of open) { const at = cost.get(id) ?? Infinity; if (at < least) { least = at; here = id; } }
      open.delete(here);
      if (here === to) break;
      for (const arc of this.arcsFrom(here)) {
        const next = least + arc.cost;
        if (next < (cost.get(arc.to) ?? Infinity)) { cost.set(arc.to, next); back.set(arc.to, here); open.add(arc.to); }
      }
    }
    if (!cost.has(to)) return undefined;
    const path = [to];
    for (let at = to; at !== from;) { const prev = back.get(at); if (prev === undefined) return undefined; path.unshift(prev); at = prev; }
    return path;
  }
  /** The placed rows carrying `tag`, in the order they were handed in. */
  rowsTagged(tag: string): TaggedPlaceRow[] { return this.rows.filter(row => row.tags.includes(tag)); }
  /** The tags one placed row carries (none when it carries none). */
  tagsOf(family: string, id: string): readonly string[] { return this.rows.find(row => row.family === family && row.id === id)?.tags ?? []; }
}

/** A row list's tagged rows, as one family. */
export function taggedRows(family: string, rows: readonly { readonly id: string; readonly tags?: readonly string[] }[]): TaggedPlaceRow[] {
  return rows.flatMap(row => row.tags === undefined || row.tags.length === 0 ? [] : [{ family, id: row.id, tags: row.tags }]);
}

/** The parts of a product the index reads: its in-memory shard file and its sections by name. */
export interface PlaceTagSource {
  readonly shardfile: Pick<Shardfile, 'props' | 'meshCollision' | 'targets' | 'runtime' | 'creatures' | 'movers'>;
  readonly has: (name: PlatformSectionName) => boolean;
  readonly section: (name: PlatformSectionName) => unknown;
}

/** Every placed row of a product that carries tags, by family (the format's `place-tag-rules` row list). */
export function productTaggedRows(product: PlaceTagSource): TaggedPlaceRow[] {
  const shard = product.shardfile, spawns = shard.runtime?.spawns;
  const listed = (name: PlatformSectionName, field: string): readonly { readonly id: string; readonly tags?: readonly string[] }[] => {
    if (!product.has(name)) return [];
    const section = product.section(name);
    const rows = typeof section === 'object' && section !== null ? (section as Record<string, unknown>)[field] : undefined;
    return Array.isArray(rows) ? rows as { readonly id: string; readonly tags?: readonly string[] }[] : [];
  };
  return [
    ...taggedRows('prop collider', shard.props?.colliders ?? []),
    ...taggedRows('prop body', shard.props?.bodies ?? []),
    ...taggedRows('mesh collider panel', shard.meshCollision?.panels ?? []),
    ...taggedRows('use target', shard.targets.interactions),
    ...taggedRows('talk', shard.targets.talks ?? []),
    ...taggedRows('runtime home', spawns?.homes ?? []),
    ...taggedRows('runtime boss', spawns?.bosses ?? []),
    ...taggedRows('runtime actor', spawns?.actors ?? []),
    ...taggedRows('creature spawn', shard.creatures.spawns),
    ...taggedRows('mover', shard.movers),
    ...taggedRows('world target', listed('world/targets', 'targets')),
    ...taggedRows('world spot', listed('world/targets', 'spots')),
    ...taggedRows('vehicle dock', listed('world/vehicles', 'docks')),
  ];
}

/** Movers standing at their declared rest: the anchor poses a reader with no live movers resolves against. */
export function restingMovers(shard: Pick<Shardfile, 'movers'>): PlaceAnchorPoses {
  const rest = new Map(shard.movers.map(row => [row.id, { x: row.at.x, y: row.at.y, z: row.at.z, yaw: row.euler.y }]));
  return { anchor: on => 'mover' in on ? rest.get(on.mover) ?? null : null };
}

/** One product's tag index: its `world/tags` (or none) and its tagged rows; riding places read `poses` (movers at rest
 *  when none is lent). */
export function productPlaceTags(product: PlaceTagSource, poses?: PlaceAnchorPoses): PlaceTagIndex {
  return new PlaceTagIndex(product.has('world/tags') ? product.section('world/tags') : undefined, productTaggedRows(product),
    poses ?? restingMovers(product.shardfile));
}
