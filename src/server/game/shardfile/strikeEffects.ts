// HOST-AUDIT HA14 (HD38): a creature strike's timed `effects` (a `combat/strikes` row's): a hit it lands puts each on the
// struck body through the room's status owner, for its own seconds (else the effect's), with its chance rolled on the
// room's seeded stream, as an item attack's do. A shard whose strikes name no effects installs nothing.
import type { Actor } from '@wildshard/engine/combat/pipeline';
import type { EffectId } from '@wildshard/engine/combat/effects/types';
import type { SimHost } from '@wildshard/engine/sim';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { declaredTimedEffects } from '../../../shared/game/systems/effects/timedEffects';
import { installStatusEffects } from './statusEffects';

type HitEffects = readonly { readonly effect: string; readonly seconds?: number; readonly chance?: number }[];

export function installStrikeEffects(host: SimHost, shard: Pick<Shardfile, 'rows'>): void {
  const byStrike = new Map(shard.rows.strikes.flatMap(row => {
    const effects = (row as { readonly effects?: HitEffects }).effects;
    return effects === undefined || effects.length === 0 ? [] : [[row.id, effects] as const];
  }));
  if (byStrike.size === 0) return;
  const status = installStatusEffects(host);
  status.declare(declaredTimedEffects(shard));
  host.events.on('damage.dealt', ({ req, dealt }) => {
    if (dealt <= 0 || req.source === 'env' || !req.source.tags.includes('actor.creature') || req.moveId === undefined) return;
    const effects = byStrike.get(req.moveId), source: Actor = req.source;
    if (effects === undefined) return;
    for (const row of effects) {
      if (!req.target.alive) break;
      if (!row.effect.startsWith('effect.')) continue;
      if ((row.chance ?? 1) >= 1 || host.rng.stream('gameplay').next() < (row.chance ?? 1)) status.apply(req.target, row.effect as EffectId, source, row.seconds);
    }
  }, host.scope);
}
