import * as v from 'valibot';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';
import type { PatrolRow } from '../../src/server/game/boss/patrolNative';

/** HOST-AUDIT HA15 (lane f114-pins2): the files a product's patrol row (`server/patrol`, host `encounter.patrol`) names: its
 *  timed rows, its look book and, where a shard ships one, its species book (Nalati r27 names none: its kinds are on their
 *  species rows). Read from the row, never hard-coded, so a pin that moves them moves these too. */
export function patrolRowFiles(product: Pick<ShardFolder, 'section'>): Pick<PatrolRow, 'rows' | 'actors' | 'looks'> {
  const row = v.parse(v.object({ hosts: v.array(v.looseObject({ host: v.string() })) }), product.section('server/patrol' as never))
    .hosts.find(host => host.host === 'encounter.patrol');
  const files = v.parse(v.object({ rows: v.string(), looks: v.string(), actors: v.optional(v.string()) }), row);
  return { rows: files.rows, looks: files.looks, ...files.actors === undefined ? {} : { actors: files.actors } };
}
