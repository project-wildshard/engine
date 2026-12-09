// HOST-AUDIT HA15 (G8): a camp's burrow and breach moves, native motion (never shard WASM).
//
// - burrow: a body whose camp lists `burrow` travels under the ground while it moves and no player is within its strike's
//   reach plus `SURFACE_GAP`. Under, it takes no hits (`damage.modify` drops them to nothing). It surfaces to strike, when
//   it stops, or when it dies.
// - breach: a body whose camp also lists `breach` rising next to a player breaches: its surfacing is marked so a look or a
//   script can burst it out of the ground or the water.
//
// Both are written on the body's own memory (`under`, 1 or 0; `breach`, the clock time of its last breach), which the
// body's save already holds, so a restored room keeps a body under. No one-zone field: the camp's `moves` decide.
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost } from '@wildshard/engine/sim';
import { campOf } from '../../../shared/game/shardfile/creatureCamps';

/** The step that moves burrowing bodies over and under. */
export const BURROW_STEP = 'data.camp.burrow';
/** A body surfaces this far (metres) past its strike's reach from the nearest player. */
export const SURFACE_GAP = 3;
/** Below this speed (metres a second) a body is still, and surfaces. */
const MOVING = 0.5;
/** A strike row with no range reaches this far. */
const DEFAULT_REACH = 2;
/** The memory fields a look or a script reads. */
export const UNDER_FIELD = 'under', BREACH_FIELD = 'breach';

/** Install burrowing for the camps whose moves list `burrow`; null when none does. */
export function installCampBurrow(host: SimHost, shard: Pick<Shardfile, 'creatures' | 'rows'>, spawns: readonly Pick<Shardfile['creatures']['spawns'][number], 'id' | 'strike'>[]): { readonly under: () => ReadonlySet<string> } | null {
  const reach = new Map(shard.rows.strikes.map(row => [row.id, row.range ?? DEFAULT_REACH]));
  const bodies = spawns.flatMap(row => {
    const moves = campOf(shard, row.id)?.camp.moves;
    if (moves?.includes('burrow') !== true) return [];
    return [{ id: row.id, reach: (row.strike === null ? undefined : reach.get(row.strike)) ?? DEFAULT_REACH, breach: moves.includes('breach') }];
  });
  if (bodies.length === 0) return null;
  const under = new Set<string>();
  host.events.answer('damage.modify', req => {
    if (req === null) return req;
    const id = (req.target as { readonly id?: unknown }).id;
    return typeof id === 'string' && under.has(id) ? { ...req, amount: 0 } : req;
  }, host.scope);
  host.onStep(BURROW_STEP, () => {
    for (const row of bodies) {
      const body = host.entities.get(row.id); if (body === undefined) continue;
      let near = Infinity;
      for (const player of host.players.values()) if (player.health.alive) near = Math.min(near, Math.hypot(player.position.x - body.position.x, player.position.z - body.position.z));
      const was = (body.mem[UNDER_FIELD] ?? 0) > 0;
      const now = body.alive && body.speed > MOVING && near > row.reach + SURFACE_GAP;
      if (now) under.add(row.id); else under.delete(row.id);
      if (now === was) continue;
      body.mem[UNDER_FIELD] = now ? 1 : 0;
      if (!now && row.breach && body.alive && near <= row.reach + SURFACE_GAP) body.mem[BREACH_FIELD] = host.clock.now;
    }
  });
  return { under: () => under };
}
