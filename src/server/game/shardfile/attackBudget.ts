// HOST-AUDIT HA15 (G8): the population's attack budget. At most `attackers` foes strike one player at once (fewer below a
// level band: `bands`, read against the player's level when an owner serves it), at most a kind's own cap of each kind
// (`kinds`), over the kinds it counts (`counts`, every kind by default). A body's claim (the brains' `ai.claim`) takes a
// token against its nearest player, held from its wind-up to its last beat (its strike's wind-up, active and recover
// seconds); a body that cannot take one waits. A dead or absent body's token comes back at once. A body's kind is its
// boss row's `boss`, else `ranged` for a strike that reaches past `MELEE_REACH`, else `melee`.
//
// It answers only for the declared spawn bodies; every other claim passes as before. Tokens are short-lived and not
// saved: a restored room starts with every token free, as a fresh fight would.
import type { ATTACK_KINDS, Population } from '@wildshard/format/population';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost } from '@wildshard/engine/sim';
import { fnv1a32 } from '@wildshard/format/seededRng';
import { spawnAbsent } from './declaredSpawnWhen';

type SpawnRow = Shardfile['creatures']['spawns'][number];
type Budget = NonNullable<Population['budget']>;
export type AttackKind = (typeof ATTACK_KINDS)[number];

/** A strike reaching further than this (metres) is a shot or a throw. */
export const MELEE_REACH = 6;
/** How long a claim holds when its body names no strike row (seconds). */
const DEFAULT_HOLD = 1.5;
/** The step that walks refused bodies on the budget's ring. */
export const RING_STEP = 'data.budget.ring';
/** How long a refusal keeps a body on the ring after its last claim (a brain claims each beat it would strike). */
const RING_HOLD = 0.75;

interface Holder { readonly target: string; readonly kind: AttackKind; readonly until: number }

/** How many may strike a player of `level` (undefined: no level served) at once. */
export function budgetAttackers(budget: Budget, level: number | undefined): number {
  if (level === undefined) return budget.attackers;
  const band = [...budget.bands ?? []].sort((a, b) => a.below - b.below).find(row => level < row.below);
  return band?.attackers ?? budget.attackers;
}

/** Install the budget when the population declares one; null otherwise. `level` reads a player's level, when known. */
export function installAttackBudget(host: SimHost, shard: Pick<Shardfile, 'creatures' | 'rows' | 'encounters'>, level: (player: string) => number | undefined = () => undefined): { readonly holders: () => ReadonlyMap<string, string> } | null {
  const budget = shard.creatures.population?.budget;
  if (budget === undefined) return null;
  const strikes = new Map(shard.rows.strikes.map(row => [row.id, row]));
  const bosses = new Set(shard.encounters.flatMap(entry => entry.kind === 'boss' ? [entry.entity] : []));
  const rows = new Map<string, { kind: AttackKind; hold: number }>(shard.creatures.spawns.map((row: SpawnRow) => {
    const strike = row.strike === null ? undefined : strikes.get(row.strike);
    const kind: AttackKind = bosses.has(row.id) ? 'boss' : (strike?.range ?? 0) > MELEE_REACH ? 'ranged' : 'melee';
    return [row.id, { kind, hold: strike === undefined ? DEFAULT_HOLD : strike.windup + strike.active + strike.recover }];
  }));
  const counted = new Set<AttackKind>(budget.counts ?? ['melee', 'ranged', 'cast', 'adds', 'boss']);
  const caps = new Map((budget.kinds ?? []).map(row => [row.kind, row.attackers]));
  const holders = new Map<string, Holder>(), refused = new Map<string, { target: string; at: number }>();
  const sweep = (now: number): void => {
    for (const [id, holder] of holders) {
      const body = host.entities.get(id);
      if (now >= holder.until || body === undefined || !body.alive || spawnAbsent(body)) holders.delete(id);
    }
  };
  const nearest = (x: number, z: number): string | undefined => {
    let best: string | undefined, far = Infinity;
    for (const player of host.players.values()) {
      if (!player.health.alive) continue;
      const d = Math.hypot(player.position.x - x, player.position.z - z);
      if (d < far) { far = d; best = player.id; }
    }
    return best;
  };
  const claim = (id: string): boolean => {
    const row = rows.get(id), body = host.entities.get(id);
    if (row === undefined || body === undefined || !counted.has(row.kind)) return true;
    const now = host.clock.now; sweep(now);
    if (holders.has(id)) return true;
    const target = nearest(body.position.x, body.position.z); if (target === undefined) return true;
    let all = 0, same = 0;
    for (const holder of holders.values()) if (holder.target === target) { all++; if (holder.kind === row.kind) same++; }
    if (all >= budgetAttackers(budget, level(target)) || same >= (caps.get(row.kind) ?? Infinity)) { refused.set(id, { target, at: now }); return false; }
    refused.delete(id);
    holders.set(id, { target, kind: row.kind, until: now + row.hold });
    return true;
  };
  host.events.answer('ai.claim', value => {
    if (typeof value !== 'object' || value === null || !('entityId' in value)) return value as never;
    const id: unknown = value.entityId;
    return typeof id === 'string' ? claim(id) : true;
  }, host.scope);
  // the budget's ring: a refused body keeps between `inner` and `outer` of its target, circling, until it gets a token
  const ring = budget.ring;
  if (ring !== undefined) host.onStep(RING_STEP, () => {
    const now = host.clock.now;
    for (const [id, row] of refused) {
      const body = host.entities.get(id), player = host.players.get(row.target);
      if (now - row.at > RING_HOLD || holders.has(id) || body === undefined || !body.alive || player === undefined) { refused.delete(id); continue; }
      const dx = body.position.x - player.position.x, dz = body.position.z - player.position.z, d = Math.hypot(dx, dz), speed = Math.max(1, body.speed);
      if (d > ring.outer) continue; // outside the ring the brain closes in
      const out = Math.atan2(dx, dz);
      body.cancelAttack();
      if (d < ring.inner) body.setMotion(out, speed, 4); // too close: back out to the ring
      else body.setMotion(out + ((fnv1a32(id) & 1) === 0 ? 1 : -1) * Math.PI / 2, speed * 0.5, 4); // on it: circle, half the pack each way
    }
  });
  return { holders: () => new Map([...holders].map(([id, holder]) => [id, holder.target])) };
}
