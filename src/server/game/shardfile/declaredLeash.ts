// HOST-AUDIT HA15 (G8): a declared spawn row's `leash` (a camp's, or the population's default). How far a body chases
// from home (its row's `at`), stretched for `stretch.seconds` after it is hit (`radius * scale + add`); past it, or once
// it has gained no ground on the nearest player for `stall` seconds away from home, the leash breaks:
//   - `return`: it walks home (no strike while it goes) and mends `mend` of its health there (all of it by default);
//   - `guard`: it holds where it stands and takes `guard.damageTaken` of each blow, until a player is back inside the leash;
//   - `reset`: it stands at home again at full health.
// This step runs after the brains, so while a leash holds a body the brain's own steering is overridden. A row with no
// leash is untouched, and nothing is installed when no row declares one (so older saves restore unchanged). The leash's
// state is the host's (one adapter), so a save keeps a body walking home.
import * as v from 'valibot';
import type { Leash } from '@wildshard/format/population';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost } from '@wildshard/engine/sim';
import { spawnAbsent } from './declaredSpawnWhen';

type SpawnRow = Shardfile['creatures']['spawns'][number];
type Body = NonNullable<ReturnType<SimHost['entities']['get']>>;

export const LEASH_STEP = 'data.leash';
/** Within this many metres of home a walk home has arrived. */
const HOME = 1.5;
/** Metres of ground a chase must gain on its quarry to count as progress. */
const GAIN = 0.5;
/** A body walking home goes at least this fast (m/s). */
const HOME_SPEED = 3;

const Mode = v.picklist(['free', 'return', 'guard']);
const Saved = v.strictObject({ version: v.literal(1), bodies: v.array(v.strictObject({ id: v.string(), mode: Mode, hit: v.number(), best: v.number(), since: v.number() })) });

interface State { mode: v.InferOutput<typeof Mode>; hp: number; hit: number; best: number; since: number }

/** The leash radius at `now`: stretched while the last blow is fresh. */
export function leashRadius(leash: Leash, now: number, hitAt: number): number {
  const stretch = leash.stretch;
  return stretch !== undefined && now - hitAt <= stretch.seconds ? leash.radius * stretch.scale + stretch.add : leash.radius;
}

/** Install the leash for the rows that declare one; null when none does. */
export function installDeclaredLeash(host: SimHost, rows: readonly SpawnRow[]): { readonly mode: (id: string) => string | undefined } | null {
  const leashed = rows.flatMap(row => row.leash === undefined ? [] : [{ row, leash: row.leash }]);
  if (leashed.length === 0) return null;
  const states = new Map<string, State>();
  for (const { row } of leashed) states.set(row.id, { mode: 'free', hp: Infinity, hit: -Infinity, best: Infinity, since: 0 });
  const nearest = (body: Body): { distance: number; x: number; z: number } | undefined => {
    let best: { distance: number; x: number; z: number } | undefined;
    for (const player of host.players.values()) {
      if (!player.health.alive) continue;
      const { x, z } = player.position, distance = Math.hypot(x - body.position.x, z - body.position.z);
      if (best === undefined || distance < best.distance) best = { distance, x, z };
    }
    return best;
  };
  const guarded = new Map<string, number>();
  host.events.answer('damage.modify', req => {
    if (req === null) return req;
    const id = (req.target as { readonly id?: unknown }).id, scale = typeof id === 'string' ? guarded.get(id) : undefined;
    return scale === undefined ? req : { ...req, amount: req.amount * scale };
  }, host.scope);
  host.onStep(LEASH_STEP, () => {
    const now = host.clock.now;
    for (const { row, leash } of leashed) {
      const body = host.entities.get(row.id), state = states.get(row.id);
      if (body === undefined || state === undefined) continue;
      if (!body.alive || spawnAbsent(body)) { state.mode = 'free'; state.hp = Infinity; guarded.delete(row.id); continue; }
      if (body.hp < state.hp) state.hit = now;
      state.hp = body.hp;
      const [hx, , hz] = row.at, home = Math.hypot(body.position.x - hx, body.position.z - hz);
      if (state.mode === 'return') {
        body.cancelAttack();
        if (home <= HOME) {
          body.hp = Math.min(body.maxHp, body.hp + (leash.mend ?? 1) * body.maxHp); state.hp = body.hp;
          state.mode = 'free'; state.best = Infinity; state.since = now; body.setMotion(body.yaw, 0, 2);
        } else body.setMotion(Math.atan2(hx - body.position.x, hz - body.position.z), Math.max(HOME_SPEED, body.speed), 4);
        continue;
      }
      const radius = leashRadius(leash, now, state.hit), quarry = nearest(body);
      if (state.mode === 'guard') {
        body.cancelAttack(); body.setMotion(body.yaw, 0, 2);
        if (quarry !== undefined && Math.hypot(quarry.x - hx, quarry.z - hz) <= radius) { state.mode = 'free'; guarded.delete(row.id); state.best = Infinity; state.since = now; }
        continue;
      }
      // free: chasing or idle; a stall counts only away from home
      if (quarry === undefined || home <= HOME || quarry.distance < state.best - GAIN) { state.best = quarry?.distance ?? Infinity; state.since = now; }
      const stalled = leash.stall !== undefined && home > HOME && now - state.since >= leash.stall;
      if (home <= radius && !stalled) continue;
      state.best = Infinity; state.since = now;
      if (leash.mode === 'reset') {
        body.place(hx, hz, row.yaw, row.at[1]); body.motor?.resetAt?.(body.position); body.cancelAttack();
        body.hp = body.maxHp; state.hp = body.hp; state.hit = -Infinity;
      } else if (leash.mode === 'guard') { state.mode = 'guard'; guarded.set(row.id, leash.guard?.damageTaken ?? 1); body.setMotion(body.yaw, 0, 2); }
      else { state.mode = 'return'; body.cancelAttack(); }
    }
  }, {
    snapshot: () => ({ version: 1, bodies: [...states].filter(([, state]) => state.mode !== 'free' || Number.isFinite(state.hit))
      .map(([id, state]) => ({ id, mode: state.mode, hit: Number.isFinite(state.hit) ? state.hit : -1, best: Number.isFinite(state.best) ? state.best : -1, since: state.since })) }),
    restore: (value) => {
      const saved = v.parse(Saved, value);
      for (const [id, state] of states) { state.mode = 'free'; state.hp = Infinity; state.hit = -Infinity; state.best = Infinity; state.since = 0; guarded.delete(id); }
      for (const row of saved.bodies) {
        const state = states.get(row.id); if (state === undefined) throw new Error(`Incompatible leash continuation: ${row.id}`);
        state.mode = row.mode; state.hit = row.hit < 0 ? -Infinity : row.hit; state.best = row.best < 0 ? Infinity : row.best; state.since = row.since;
        const leash = leashed.find(entry => entry.row.id === row.id)?.leash;
        if (row.mode === 'guard') guarded.set(row.id, leash?.guard?.damageTaken ?? 1);
      }
    },
  });
  return { mode: id => states.get(id)?.mode };
}
