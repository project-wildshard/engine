import * as v from 'valibot';
import { restoreSavedPlace, SavedPlaceSchema, WaypointsSchema, type PlaceReader, type SavedPlace, type WaypointPost, type Waypoints } from '@wildshard/format/waypoints';
import type { PlaceArea } from '@wildshard/engine/quest/lastPlace';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { PlaceTagIndex, productPlaceTags, type PlacePose, type PlaceTagSource } from './placeTags';

/**
 * HOST-AUDIT HA29 (G26 with G21): the one reader of `world/waypoints`, where the engine may put a player. Each post
 * stands at its own position or on a `world/tags` point (resolved through the tag index, so a post riding a mover
 * moves with it). It answers:
 *
 * - `start()`: the open respawn post a player with no other stands at (the shard's `world/spawn` when the shard
 *   declares no posts, so nothing changes for a shard that has none);
 * - `checkpoints()`: the posts reached by walking in, as the respawn book's places (`LastPlace`, which keeps where the
 *   player last stood on footing inside one, by the post's id);
 * - `encounterRespawn(id)`: an encounter's retry post;
 * - `travel(network, reached)`: the open travel posts of a network a player has reached;
 * - `restore(saved)`: a save's place read against today's posts (`restoreSavedPlace`: renamed ids, unknown ones
 *   dropped, a newer save refused, the position kept only under the same world stamp).
 *
 * Physics (the open-ground check, the settle after a teleport, Unstuck) stays the engine's; this is data.
 */

/** Where a shard with no posts starts its players: its `world/spawn`. */
export interface SpawnPose { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }
/** One post resolved now. */
export interface ResolvedPost { readonly id: string; readonly kind: WaypointPost['kind']; readonly pose: PlacePose; readonly row: WaypointPost }

/** The save steps a restore reads (`state/migrations`), loosely: each step's span and its place renames. */
export type PlaceSteps = PlaceReader['steps'];

export class WaypointPlaces {
  readonly section: Waypoints;
  private readonly tags: Pick<PlaceTagIndex, 'point'> | undefined;
  private readonly spawn: SpawnPose;

  /** `input` is the admitted `world/waypoints` section, or undefined when the shard declares none. */
  constructor(input: unknown, spawn: SpawnPose, tags?: Pick<PlaceTagIndex, 'point'>) {
    this.section = input === undefined ? { posts: [] } : v.parse(WaypointsSchema, input);
    this.tags = tags;
    this.spawn = spawn;
    for (const row of this.section.posts) if (row.place !== undefined && tags?.point(row.place) === undefined) throw new Error(`Waypoint ${row.id} stands on ${row.place}, which world/tags does not declare`);
  }
  /** Whether the shard declares any post. */
  get declared(): boolean { return this.section.posts.length > 0; }
  /** Whether a save keeps the player's position too, or only the post. A section that says nothing keeps it, as every
   *  save did before posts (a reload stands where the player was). */
  get keepsPosition(): boolean { return this.section.save?.place !== 'post'; }
  /** One post resolved now; undefined when there is none, or what it stands on is not there. */
  post(id: string): ResolvedPost | undefined {
    const row = this.section.posts.find(post => post.id === id);
    return row === undefined ? undefined : this.resolve(row);
  }
  /** Where a player with no other place stands: the start post, else the shard's spawn. */
  start(): PlacePose {
    const row = this.section.posts.find(post => post.start === true);
    return (row === undefined ? undefined : this.resolve(row)?.pose) ?? { ...this.spawn };
  }
  /** The checkpoint posts, as the places a respawn book watches (each the post's id, its label key and its reach). */
  checkpoints(): PlaceArea[] {
    return this.section.posts.flatMap(row => {
      if (row.kind !== 'checkpoint' || row.radius === undefined) return [];
      const at = this.resolve(row)?.pose;
      return at === undefined ? [] : [{ id: row.id, label: row.label ?? row.id, x: at.x, z: at.z, r: row.radius }];
    });
  }
  /** The retry post of an encounter, if it names one. */
  encounterRespawn(encounter: string): ResolvedPost | undefined {
    const row = this.section.posts.find(post => post.kind === 'respawn' && post.encounter === encounter);
    return row === undefined ? undefined : this.resolve(row);
  }
  /** The travel posts open to a player who has reached `reached`, in `network` (all networks when undefined): reach-opened
   *  posts only once reached, flag-opened ones when `flag` says so, open ones always. */
  travel(reached: readonly string[], flag: (name: string, scope: 'player' | 'shared') => boolean, network?: string): ResolvedPost[] {
    const seen = new Set(reached);
    return this.section.posts.flatMap(row => {
      if (row.kind !== 'travel' || network !== undefined && row.network !== network) return [];
      const by = row.unlock?.by ?? 'reach';
      const open = by === 'open' || by === 'reach' && seen.has(row.id) || by === 'flag' && row.unlock?.flag !== undefined && row.unlock.scope !== undefined && flag(row.unlock.flag, row.unlock.scope);
      const post = open ? this.resolve(row) : undefined;
      return post === undefined ? [] : [post];
    });
  }
  /** The reach-opened posts (checkpoints and travel posts) whose radius holds (x, z). */
  reachedAt(x: number, z: number): string[] {
    return this.section.posts.flatMap(row => {
      if (row.radius === undefined || (row.unlock?.by ?? (row.kind === 'respawn' ? 'open' : 'reach')) !== 'reach') return [];
      const at = this.resolve(row)?.pose;
      return at !== undefined && Math.hypot(at.x - x, at.z - z) <= row.radius ? [row.id] : [];
    });
  }
  /** A save's place read against today's posts (the format's `restoreSavedPlace`). */
  restore(saved: unknown, reader: { readonly version: number; readonly steps: PlaceSteps; readonly stamp?: string }): SavedPlace {
    const place = v.parse(SavedPlaceSchema, saved);
    return restoreSavedPlace(place, { version: reader.version, steps: reader.steps, posts: this.section.posts, ...(reader.stamp === undefined ? {} : { stamp: reader.stamp }) });
  }
  /** Where a restored place stands a player: its position under the same stamp, else its post, else the start. */
  standOf(place: SavedPlace): PlacePose {
    if (place.at !== undefined) return { x: place.at[0], y: place.at[1], z: place.at[2], yaw: place.yaw ?? 0 };
    return (place.post === undefined ? undefined : this.post(place.post)?.pose) ?? this.start();
  }
  private resolve(row: WaypointPost): ResolvedPost | undefined {
    if (row.at !== undefined) return { id: row.id, kind: row.kind, pose: { x: row.at[0], y: row.at[1], z: row.at[2], yaw: row.yaw ?? 0 }, row };
    const point = row.place === undefined ? undefined : this.tags?.point(row.place);
    if (point === undefined || point === null) return undefined;
    return { id: row.id, kind: row.kind, pose: { ...point.pose, yaw: row.yaw ?? point.pose.yaw }, row };
  }
}

/** The parts of a product the waypoint reader reads: its sections, its spawn and its tags. */
export interface WaypointSource extends PlaceTagSource {
  readonly shardfile: PlaceTagSource['shardfile'] & { readonly spawn: SpawnPose };
}
/** One product's waypoints, its posts on `world/tags` points read through its tag index. */
export function productWaypoints(product: WaypointSource): WaypointPlaces {
  if (!product.has('world/waypoints')) return new WaypointPlaces(undefined, product.shardfile.spawn);
  // The tag index is built only when a post stands on a point: a shard with no posts never reads its tags here
  let index: PlaceTagIndex | undefined;
  return new WaypointPlaces(product.section('world/waypoints'), product.shardfile.spawn, { point: id => (index ??= productPlaceTags(product)).point(id) });
}
/** The same from a spawn and the sections by name (a native world's preparation holds no product). */
export function sectionWaypoints(spawn: SpawnPose, sections: ReadonlyMap<string, unknown>): WaypointPlaces {
  return new WaypointPlaces(sections.get('world/waypoints'), spawn, new PlaceTagIndex(sections.get('world/tags')));
}

/** Two 32-bit FNV-1a style passes over a string (two multipliers), as 16 hex digits. */
function fnv(text: string): string {
  let a = 0x811c9dc5, b = 0x5bd1e995;
  for (let at = 0; at < text.length; at++) {
    const code = text.codePointAt(at) ?? 0;
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/** What a world stamp covers: the fixed colliders a saved position stands among. */
export interface StampSource {
  readonly terrain: unknown;
  readonly colliders: readonly { readonly id: string; readonly panel: string | null; readonly initialActive: boolean; readonly shapes: unknown }[];
  readonly collision: unknown;
}

/**
 * HA29 (G26): the world stamp a saved position is held against. It hashes the fixed colliders (the terrain's admitted
 * row, the prop colliders that stand from the start and belong to no toggled panel, the mesh collision) and leaves out
 * movers and progress-toggled colliders, which move without the world changing. A position saved under another stamp
 * is dropped and the player stands at their post: the world moved under them.
 */
export function worldStamp(source: StampSource): string {
  const fixed = source.colliders.filter(row => row.panel === null && row.initialActive).map(row => [row.id, row.shapes]);
  return `w${fnv(JSON.stringify([source.terrain ?? null, fixed, source.collision ?? null]))}`;
}

/** The world stamp of a shard file: its terrain, its prop colliders and its mesh collision. */
export function shardStamp(shard: Pick<Shardfile, 'terrain' | 'props' | 'meshCollision'>): string {
  return worldStamp({ terrain: shard.terrain, colliders: shard.props?.colliders ?? [], collision: shard.meshCollision });
}
