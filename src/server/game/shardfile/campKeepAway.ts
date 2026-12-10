// HOST-AUDIT HA15 (G8): a camp's keep-away, its `keepAway` (shard-format 0.109; read off the camp, so it runs on any pin).
//
// Ambient life that stands round one viewer (one zone's old hares: five seated out of sight in a ring round the page's
// player, re-seated out of sight as they fell behind) keeps out of a walker's path: it is seldom near and seldom startled.
// Server camps stand on fixed points every player shares, so a walker walks into them. A camp with `keepAway` gives that
// back on places the camp names (`places`, open ground its kind may stand on): once a second, a calm body of it (grazing
// or idle) that no player sees and that stands nearer a player than `near` moves to a free place that no player sees, at
// least `near` from every player and at most `far` from the one it kept away from. No player ever sees it go or come; a
// body in view stays, and startles as ever. With no such place it stays.
//
// It takes the nearest such place (it drifts away no farther than it must, so a walker's way clears ahead and the camp
// stays as thick round the walker as it stood). The cadence is the host's tick and the pick needs no draw, so the step
// keeps no state and a restored room moves the same bodies to the same places. No one-zone field: the camp's numbers
// decide.
import type { Camp } from '@wildshard/format/population';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost } from '@wildshard/engine/sim';
import { campOf } from '../../../shared/game/shardfile/creatureCamps';
import { UNSEEN_RANGE } from './dataRespawn';

/** The step that keeps camp bodies away. */
export const KEEP_AWAY_STEP = 'data.camp.keepAway';
/** Ticks between looks (one a second at the sim's 60). */
const EVERY = 60;
/** A place is free when no living body of its camp stands within this (metres). */
const FREE = 2;
const UNSEEN_COS = Math.cos((70 * Math.PI) / 180);
/** The states a body moves in: calm, never one that has noticed a player. */
const CALM: ReadonlySet<string> = new Set(['graze', 'idle']);

/** A camp's keep-away numbers, or null for none. Read loosely: a pin before the field carries none. */
export function campKeepAway(camp: Camp): { readonly near: number; readonly far: number; readonly places: readonly (readonly [number, number, number])[] } | null {
  const row: unknown = Reflect.get(camp, 'keepAway');
  if (row === undefined) return null;
  const field = (key: string): unknown => (row !== null && typeof row === 'object' ? Reflect.get(row, key) : undefined);
  const near = field('near'), far = field('far'), places = field('places');
  const place = (value: unknown): value is [number, number, number] => Array.isArray(value) && value.length === 3 && value.every(item => typeof item === 'number' && Number.isFinite(item));
  if (typeof near !== 'number' || typeof far !== 'number' || !(near > 0) || !(far > near) || !Number.isFinite(far)
    || !Array.isArray(places) || places.length === 0 || !places.every(place)) throw new Error(`Camp ${camp.id} has an invalid keepAway`);
  if (camp.mover !== undefined) throw new Error(`Camp ${camp.id}: keepAway places stand in the cell, never on a mover`);
  return { near, far, places };
}

/** Whether a standing player sees (x, z): within the unseen range and its view's width, as a camp's `unseen` respawn reads it. */
function seen(host: SimHost, x: number, z: number): boolean {
  for (const player of host.players.values()) {
    if (host.parked.has(player.id)) continue;
    const dx = x - player.position.x, dz = z - player.position.z, d = Math.hypot(dx, dz);
    if (d > UNSEEN_RANGE) continue;
    if (d < 1e-6 || (-Math.sin(player.yaw) * dx - Math.cos(player.yaw) * dz) / d >= UNSEEN_COS) return true;
  }
  return false;
}

/** Install keep-away for the camps that declare it; null when none does. */
export function installCampKeepAway(host: SimHost, shard: Pick<Shardfile, 'creatures'>, spawns: readonly Pick<Shardfile['creatures']['spawns'][number], 'id'>[]): { readonly moved: () => number } | null {
  const camps = new Map<string, { near: number; far: number; places: readonly (readonly [number, number, number])[]; ids: string[] }>();
  for (const row of spawns) {
    const of = campOf(shard, row.id); if (of === undefined) continue;
    const keep = campKeepAway(of.camp); if (keep === null) continue;
    const entry = camps.get(of.camp.id) ?? { ...keep, ids: [] };
    entry.ids.push(row.id); camps.set(of.camp.id, entry);
  }
  if (camps.size === 0) return null;
  let moved = 0;
  host.onStep(KEEP_AWAY_STEP, () => {
    const tick = host.state.tick;
    if (tick % EVERY !== 0) return;
    const players = [...host.players.values()].filter(player => !host.parked.has(player.id));
    if (players.length === 0) return;
    for (const { near, far, places, ids } of camps.values()) {
      for (const id of ids) {
        const body = host.entities.get(id);
        if (body?.alive !== true || !CALM.has(body.state)) continue;
        const { x, z } = body.position;
        let from: (typeof players)[number] | undefined, nearest = near;
        for (const player of players) { const d = Math.hypot(player.position.x - x, player.position.z - z); if (d < nearest) { nearest = d; from = player; } }
        if (from === undefined || seen(host, x, z)) continue;
        const free = places.filter(([px, , pz]) => {
          const d = Math.hypot(px - from.position.x, pz - from.position.z);
          if (d > far || players.some(player => Math.hypot(px - player.position.x, pz - player.position.z) < near) || seen(host, px, pz)) return false;
          return ids.every(other => { const mate = host.entities.get(other); return mate === undefined || !mate.alive || Math.hypot(mate.position.x - px, mate.position.z - pz) >= FREE; });
        });
        // the nearest free place: it drifts out of the walker's way, no farther than it must
        let to: (typeof free)[number] | undefined, best = Infinity;
        for (const place of free) { const d = Math.hypot(place[0] - x, place[2] - z); if (d < best) { best = d; to = place; } }
        if (to === undefined) continue;
        // it faces away from the player it kept away from, as a seated forager faced anywhere but that player
        body.place(to[0], to[2], Math.atan2(to[0] - from.position.x, to[2] - from.position.z), to[1]);
        body.motor?.resetAt?.(body.position);
        moved++;
      }
    }
  });
  return { moved: () => moved };
}
