import type { Shardfile } from '@wildshard/format/shardSchema';
import type { EffectDef } from '@wildshard/engine/combat/effects/types';

/**
 * HOST-AUDIT HA14 (HD38): a shard's declared timed effects (its economy's `timed` rows) as the status owner runs them: they
 * last their `seconds`, `refresh` as they say, and a `tick` that takes health is the periodic damage the owner deals. Any
 * other tick (a heal, or a change to another attribute) is a `tickChange` the owner applies (`applyTickChange`).
 */
export function declaredTimedEffects(shard: Pick<Shardfile, 'rows'>): EffectDef[] {
  return shard.rows.loot.flatMap(row => row.economy === undefined || !('effects' in row.economy) ? [] : row.economy.effects).flatMap(row => {
    if (row.kind !== 'timed') return [];
    const damage = row.tick !== undefined && row.tick.attr === 'health' && row.tick.value < 0 ? -row.tick.value : undefined;
    return [{ id: row.id, tags: row.tags, kind: 'timed' as const, duration: row.seconds, modifiers: row.modifiers, stacking: row.stacking, refresh: row.refresh,
      ...(row.tick === undefined ? {} : { period: row.tick.every }), ...(damage === undefined ? {} : { tickDamage: damage }),
      ...(row.tick === undefined || damage !== undefined || row.tick.value === 0 ? {} : { tickChange: { attr: row.tick.attr, value: row.tick.value } }),
      ...(row.grants === undefined ? {} : { grants: row.grants }), ...(row.group === undefined ? {} : { group: row.group }),
      ...(row.removes === undefined ? {} : { removes: row.removes }) }];
  });
}
