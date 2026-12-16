/** HOST-AUDIT HA21: the room's read of a shard's saved-record policy, from its plan's `state.records` row, else (a file
 * written before the row) the fixed file `state.adventure` names. */
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { SAVED_RECORDS_FILE, declaredSavedRecords, savedRecordsRow } from '../../../shared/game/quest/savedRecords';
import { serverPlanFeatures } from '../shardfile/serverPlan';

/** The policy `product` declares; with no row, the fixed file (an old product, or a test folder with no plan). */
export async function serverSavedRecords(product: Pick<ShardFolder, 'has' | 'section' | 'json'>): Promise<unknown> {
  await Promise.resolve(); // a plan naming both rows refuses as a rejection, as a missing file does
  const row = savedRecordsRow(serverPlanFeatures(product));
  return row === undefined ? product.json(SAVED_RECORDS_FILE) : declaredSavedRecords(row, name => product.json(name));
}
