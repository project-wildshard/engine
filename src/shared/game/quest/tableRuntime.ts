// HOST-AUDIT HA19 (format 0.117): a quest composition's runtime parts as the quest table's rows (one each), which the
// runtime document held until then: the step rules, the death rows, the readings, the lead and the placed
// interactables. Each reads back as the part the document held. An interactable's kind and look are the kit's words:
// the document's own table schema admits them, so the table names none.
import * as v from 'valibot';
import { QuestRuntimeTableSchema, QuestTableDeathsSchema, QuestTableInteractionsSchema, QuestTableLeadSchema, QuestTableReadingsSchema,
  QuestTableStepRulesSchema, type QuestRuntimeDocumentRows, type QuestTableLead, type QuestTableStepRules } from '@wildshard/format/questRuntime';

type TableRows = { readonly quests?: Readonly<Record<string, readonly unknown[] | undefined>> } | undefined;

/** The quest table's one row of a runtime part; a table with none refuses by name. */
function tableRow(section: unknown, part: string): unknown {
  const [row] = (section as TableRows)?.quests?.[part] ?? [];
  if (row === undefined) throw new Error(`Quest composition reads the quest table's ${part}, which quests/quests does not declare`);
  return row;
}

/** The table's step rules (what a talk or a follow does), as the document's `steps`. */
export function tableStepRules(row: unknown): QuestRuntimeDocumentRows['steps'] { return v.parse(QuestTableStepRulesSchema, row).rules; }
/** quest-wasm (0.118): the step rules' zone decision, when the row carries one (the steps' generic host, stepDecision.ts). */
export function tableStepDecision(row: unknown): QuestTableStepRules['decision'] { return v.parse(QuestTableStepRulesSchema, row).decision; }
/** The table's death rows, as the document's `deaths`. */
export function tableDeaths(row: unknown): QuestRuntimeDocumentRows['deaths'] { return v.parse(QuestTableDeathsSchema, row).rows; }
/** The table's readings, as the document's `readings`. */
export function tableReadings(row: unknown): QuestRuntimeDocumentRows['readings'] {
  const { id: _id, ...readings } = v.parse(QuestTableReadingsSchema, row);
  return readings;
}
/** The table's lead walk (the path, its gates and the program), as the document's `lead`. */
export function tableLeadWalk(row: unknown): QuestRuntimeDocumentRows['lead'] { return v.parse(QuestTableLeadSchema, row).walk; }
/** The table's lead, both halves (a page reads its look). */
export function tableLead(section: unknown): QuestTableLead { return v.parse(QuestTableLeadSchema, tableRow(section, 'leads')); }
/** The table's interactables, as the document's `table`, admitted by the kit's words. */
export function tableInteractions(row: unknown): QuestRuntimeDocumentRows['table'] {
  const { id: _id, ...table } = v.parse(QuestTableInteractionsSchema, row);
  return v.parse(QuestRuntimeTableSchema, table);
}
/** A composition read of the quest table's `interactions` row (HA19), not a zone file or another table row. */
export function tableInteractionsRead(input: unknown): boolean {
  if (typeof input !== 'object' || input === null) return false;
  const read = input as { readonly section?: unknown; readonly path?: readonly unknown[] };
  // HOST-AUDIT HA19 (lane dw-quests, 0.118): a read deeper into another table row (an interaction source) is that value
  return read.section === 'quests/quests' && read.path?.[1] === 'interactions';
}
/** The quest table's interactables, read from the `quests/quests` section (a page kit with `table`). */
export function tableKit(section: unknown): QuestRuntimeDocumentRows['table'] { return tableInteractions(tableRow(section, 'interactions')); }
