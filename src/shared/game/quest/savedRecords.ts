/** HOST-AUDIT HA21: where a shard's saved-record policy is declared. `state.records` carries it in its row; the older
 * `state.adventure` named a fixed file. Both bind the same `state/state` fields, so a save does not move between them. */
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';

/** The fixed file `state.adventure` names (a file written before `state.records`). */
export const SAVED_RECORDS_FILE = 'quests/persistence.json';
/** The plan rows that declare saved records. */
export type SavedRecordsRow = Extract<ClientFeatureRow, { kind: 'state.adventure' | 'state.records' }>;

/** Whether `row` declares saved records. */
export function isSavedRecordsRow(row: ClientFeatureRow): row is SavedRecordsRow {
  return row.kind === 'state.adventure' || row.kind === 'state.records';
}

/** The one saved-record row of a plan, or none; a plan naming both rows (or either twice) is refused. */
export function savedRecordsRow(features: readonly ClientFeatureRow[]): SavedRecordsRow | undefined {
  const rows = features.filter(isSavedRecordsRow);
  if (rows.length > 1) throw new Error('A plan declares one saved-record row (state.records or state.adventure)');
  return rows[0];
}

/** The unparsed policy `row` declares: its own records, or its file's. */
export function declaredSavedRecords(row: SavedRecordsRow, json: (name: string) => Promise<unknown>): Promise<unknown> {
  return row.kind === 'state.records' ? Promise.resolve(row.records) : json(row.file);
}
