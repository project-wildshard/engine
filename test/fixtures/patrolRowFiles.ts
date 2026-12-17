import * as v from 'valibot';
import { fightHostRows } from './fightRows';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';
import type { PatrolRow } from '../../src/server/game/boss/patrolNative';

/** HOST-AUDIT HA15 (lane f114-pins2): the files a product's patrol row (`server/patrol`'s `encounter.patrol` row, or from
 *  Nalati r29 its encounter's stand, `fightHostRows`) names: its timed rows and its look book (HA15's delete: no species
 *  book; its kinds are on their species rows). Read from the row, never hard-coded, so a pin that moves them moves these too. */
export function patrolRowFiles(product: Pick<ShardFolder, 'section'>): Pick<PatrolRow, 'rows' | 'looks'> {
  const row = fightHostRows(product).find(host => host['host'] === 'encounter.patrol');
  const files = v.parse(v.looseObject({ rows: v.string(), looks: v.string() }), row);
  return { rows: files.rows, looks: files.looks };
}
