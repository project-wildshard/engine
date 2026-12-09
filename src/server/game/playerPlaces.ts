import type { SimHost } from '@wildshard/engine/sim';
import type { SavedPlace } from '@wildshard/format/waypoints';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { productWaypoints, shardStamp, type PlaceSteps, type WaypointPlaces, type WaypointSource } from '@wildshard/engine/game/shardfile/waypoints';

/** The most posts a save keeps reached (the format's cap); the oldest go first. */
const MAX_REACHED = 4096;
/** The format's bound on a saved coordinate; a position past it is not kept. */
const MAX_COORD = 100_000;
const HOSTED = new WeakMap<SimHost, PlayerPlaces>();

/** What a restore is read against: the shard's state version, its steps and its world stamp. */
export interface PlaceSaveReader { readonly version: number; readonly steps: PlaceSteps; readonly stamp: string }
/** Where a doc stands a player. */
interface Pose { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }

/** A yaw folded into one turn about zero (the format bounds a saved yaw). */
const turned = (yaw: number): number => yaw - Math.PI * 2 * Math.round(yaw / (Math.PI * 2));

/**
 * HOST-AUDIT HA29 (G26 with G21): each player's place on a shard that declares `world/waypoints`, by id: the posts they
 * have reached (walking into a post's radius, seen on the respawn book's observe ticks) and, through the save, their
 * respawn post, their position and the world stamp it was taken under. A save reads back through the format's
 * `restoreSavedPlace`: renamed posts follow `state/migrations`, gone ones drop, and a position taken under another stamp
 * is dropped so the player stands at their post.
 */
export class PlayerPlaces {
  private readonly reachedBy = new Map<string, string[]>();
  readonly posts: WaypointPlaces;
  readonly reader: PlaceSaveReader;
  constructor(posts: WaypointPlaces, reader: PlaceSaveReader) { this.posts = posts; this.reader = reader; }
  /** A player stood at (x, z): any reach-opened post there is reached, the newest last. */
  observe(id: string, x: number, z: number): void {
    const found = this.posts.reachedAt(x, z);
    if (found.length === 0) return;
    const list = this.reachedBy.get(id) ?? [];
    for (const post of found) {
      if (list.at(-1) === post) continue;
      const at = list.indexOf(post);
      if (at !== -1) list.splice(at, 1);
      list.push(post);
    }
    if (list.length > MAX_REACHED) list.splice(0, list.length - MAX_REACHED);
    this.reachedBy.set(id, list);
  }
  /** The posts a player has reached, oldest first. */
  reached(id: string): readonly string[] { return this.reachedBy.get(id) ?? []; }
  /** A player's place as a save holds it. `respawn` is their respawn book's place, kept when it is a post. */
  save(id: string, at: Pose, respawn: string | null): SavedPlace {
    const post = respawn === null ? undefined : this.posts.post(respawn)?.row;
    const keeps = this.posts.keepsPosition && [at.x, at.y, at.z].every(value => Number.isFinite(value) && Math.abs(value) <= MAX_COORD);
    return {
      version: this.reader.version,
      ...(post !== undefined && (post.kind === 'respawn' || post.kind === 'checkpoint') && post.encounter === undefined ? { post: post.id } : {}),
      reached: [...this.reached(id)],
      ...(keeps ? { at: [at.x, at.y, at.z], yaw: turned(at.yaw), stamp: this.reader.stamp } : {}),
    };
  }
  /** A saved place read back for a player: their reached posts are set, and the place returned. */
  restore(id: string, saved: unknown): SavedPlace {
    const place = this.posts.restore(saved, this.reader);
    this.reachedBy.set(id, [...place.reached]);
    return place;
  }
  /** Keep only the players still in the room (as the respawn book keeps its seats). */
  keep(players: ReadonlyMap<string, unknown>): void { for (const id of this.reachedBy.keys()) if (!players.has(id)) this.reachedBy.delete(id); }
}

/** Bind a room's player places to its host, for the save to read. */
export function bindPlayerPlaces(host: SimHost, places: PlayerPlaces): void { HOSTED.set(host, places); }
/** A room's player places, or undefined when its shard declares no posts. */
export function hostPlayerPlaces(host: SimHost): PlayerPlaces | undefined { return HOSTED.get(host); }

/** A product whose players' places are kept: its waypoints, its state version and steps, and its world stamp. */
export interface PlacesSource extends WaypointSource {
  readonly shardfile: WaypointSource['shardfile'] & Pick<Shardfile, 'state' | 'migrations' | 'terrain' | 'props' | 'meshCollision'>;
}
/** HA29: a product's players' places, or undefined when it declares no `world/waypoints` (its placement stays the old one). */
export function productPlayerPlaces(product: PlacesSource): PlayerPlaces | undefined {
  if (!product.has('world/waypoints')) return undefined;
  const shard = product.shardfile;
  return new PlayerPlaces(productWaypoints(product), { version: shard.state.version, steps: shard.migrations, stamp: shardStamp(shard) });
}
