import type { Shardfile } from '@wildshard/format/shardSchema';
import type { EffectDef } from '@wildshard/engine/combat/effects/types';

/**
 * HOST-AUDIT HA14 (HD38): a shard's declared timed effects (its economy's `timed` rows) as the status owner runs them: they
 * last their `seconds`, `refresh` as they say, and a `tick` that takes health is the periodic damage the owner deals. A
 * tick on any other attribute is not run yet (no owner ticks attributes); the effect's modifiers still hold while it lasts.
 */
export function declaredTimedEffects(shard: Pick<Shardfile, 'rows'>): EffectDef[] {
  return shard.rows.loot.flatMap(row => row.economy === undefined || !('effects' in row.economy) ? [] : row.economy.effects).flatMap(row => {
    if (row.kind !== 'timed') return [];
    const damage = row.tick !== undefined && row.tick.attr === 'health' && row.tick.value < 0 ? -row.tick.value : undefined;
    return [{ id: row.id, tags: row.tags, kind: 'timed' as const, duration: row.seconds, modifiers: row.modifiers, stacking: row.stacking, refresh: row.refresh,
      ...(row.tick === undefined ? {} : { period: row.tick.every }), ...(damage === undefined ? {} : { tickDamage: damage }),
      ...(row.grants === undefined ? {} : { grants: row.grants }), ...(row.group === undefined ? {} : { group: row.group }),
      ...(row.removes === undefined ? {} : { removes: row.removes }) }];
  });
}
