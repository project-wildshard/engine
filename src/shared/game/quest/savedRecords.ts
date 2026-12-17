/** HOST-AUDIT HA21: where a shard's saved-record policy is declared: the `state.records` row carries it (the older
 * `state.adventure` and its fixed file `quests/persistence.json` are deleted). It binds `state/state` fields. */
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';

/** The plan row that declares saved records. */
export type SavedRecordsRow = Extract<ClientFeatureRow, { kind: 'state.records' }>;

/** Whether `row` declares saved records. */
export function isSavedRecordsRow(row: { readonly kind: string }): row is SavedRecordsRow {
  return row.kind === 'state.records';
}

/** The one saved-record row of a plan, or none; a plan naming it twice is refused. */
export function savedRecordsRow(features: readonly { readonly kind: string }[]): SavedRecordsRow | undefined {
  const rows = features.filter(isSavedRecordsRow);
  if (rows.length > 1) throw new Error('A plan declares one saved-record row (state.records)');
  return rows[0];
}

/** The unparsed policy `row` declares. */
export function declaredSavedRecords(row: SavedRecordsRow): unknown {
  return row.records;
}
