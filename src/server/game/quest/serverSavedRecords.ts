/** HOST-AUDIT HA21: the room's read of a shard's saved-record policy, from its plan's `state.records` row. */
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { declaredSavedRecords, savedRecordsRow } from '../../../shared/game/quest/savedRecords';
import { serverPlanFeatures } from '../shardfile/serverPlan';

/** The policy `product` declares; a product with no `state.records` row is refused. */
export async function serverSavedRecords(product: Pick<ShardFolder, 'has' | 'section'>): Promise<unknown> {
  await Promise.resolve(); // a refusal is a rejection, as a missing file was
  const row = savedRecordsRow(serverPlanFeatures(product));
  if (row === undefined) throw new Error('Saved records require their state.records row');
  return declaredSavedRecords(row);
}
