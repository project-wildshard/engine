// HOST-AUDIT HA19 (lane ha19-3, format 0.117): a quest page's named files as the quest table's rows, one per file,
// which the files held until then: the stall, the service actions, the chapter director, the story, the page
// interaction programs and the page composition. A page row names each by id. Each read returns the row's part as the
// file's bytes decoded, so every reader parses it exactly as it parsed the file.
import type { ShardFolder } from '../shardfile/shardFolder';

/** The quest table's page-part members and the key each row keeps its part under. */
const PART = { stalls: 'stall', serviceActions: 'actions', directors: 'director', stories: 'story', pageInteractions: 'page', pages: 'rows' } as const;
export type QuestPagePartMember = keyof typeof PART;
type TableRows = { readonly quests?: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[] | undefined>> } | undefined;

/** The `quests/quests` section's `member` row with `id`, its part as the file held it; a table without it refuses by name. */
export function tablePagePart(section: unknown, member: QuestPagePartMember, id: string): unknown {
  const row = (section as TableRows)?.quests?.[member]?.find(entry => entry['id'] === id);
  if (row === undefined) throw new Error(`Quest page reads the quest table's ${member} row ${id}, which quests/quests does not declare`);
  return row[PART[member]];
}

/** A page part from the product's quest table. */
export function productPagePart(product: Pick<ShardFolder, 'section'>, member: QuestPagePartMember, id: string): unknown {
  return tablePagePart(product.section('quests/quests'), member, id);
}

/** A file read or its table row: `file` when named, else the quest table row `row`. */
export async function pagePartOrFile(product: Pick<ShardFolder, 'section' | 'json'>, member: QuestPagePartMember, file: string | undefined, row: string | undefined): Promise<unknown> {
  const read = file === undefined ? undefined : await product.json<unknown>(file);
  if (file !== undefined) return read;
  if (row === undefined) throw new Error(`Quest page names neither a file nor a quest table ${member} row`);
  return productPagePart(product, member, row);
}

/** A `quest.composition` plan row's page rows: its file, or the quest table's `pages` row it names. */
export async function questCompositionRows(product: Pick<ShardFolder, 'section' | 'json'>, row: { readonly file?: string; readonly table?: string }): Promise<unknown> {
  const rows = await pagePartOrFile(product, 'pages', row.file, row.table);
  return rows;
}
