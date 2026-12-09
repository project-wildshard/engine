// HOST-AUDIT HA14 (HD38): the items section's `credit`: a hit's causer keeps the kill for `seconds` after the hit. A death
// that no player's blow lands in that time (a creature's, a script's) is theirs; with `environment`, so is one the world
// causes (a fall, a hazard). After the window, or a world death without `environment`, the death is nobody's hand: everyone
// present, as before. A player's own killing blow is untouched. The hit clocks ride the save, so a resumed room credits alike.
import type { SimHost, SimValue } from '@wildshard/engine/sim';
import { FIXED_STEP } from '@wildshard/engine/core/fixedStep';
import { landedBy } from '@wildshard/engine/combat/damageBook';

/** A shard's declared kill credit (`items.credit`). */
export interface KillCredit { readonly seconds: number; readonly environment: boolean }

export const KILL_CREDIT = 'host.kill-credit';

/** Install a shard's kill credit on a room. No `credit`: the room keeps its default rule. */
export function installKillCredit(host: SimHost, credit: KillCredit | undefined): void {
  if (credit === undefined || host.adapters.has(KILL_CREDIT)) return;
  // body -> [player, tick] of the last blow a player landed on it
  const last = new Map<string, readonly [string, number]>();
  const window = Math.round(credit.seconds / FIXED_STEP);
  host.events.on('damage.dealt', ({ req, dealt }) => {
    if (dealt <= 0 || req.target.tags.includes('actor.player')) return;
    const by = landedBy(req, host.players);
    if (by !== null) last.set(req.target.id, [by, host.state.tick]);
  }, host.scope);
  host.creditRule = (body, req) => {
    const hit = last.get(body); last.delete(body);
    if (req !== undefined && landedBy(req, host.players) !== null) return undefined;
    if (hit === undefined || host.state.tick - hit[1] > window) return [];
    if ((req === undefined || req.source === 'env') && !credit.environment) return [];
    const shares = host.damage.meaningful(body);
    return shares.length > 0 ? shares : [hit[0]];
  };
  host.adapters.set(KILL_CREDIT, { joined: true,
    snapshot: (): SimValue => [...last].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([body, [player, tick]]) => [body, player, tick]),
    restore: saved => {
      if (!Array.isArray(saved)) throw new Error('Invalid kill credit continuation');
      last.clear();
      for (const row of saved) {
        if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string' || !Number.isSafeInteger(row[2])) throw new Error('Invalid kill credit continuation');
        last.set(row[0], [row[1], row[2] as number]);
      }
    } });
}
