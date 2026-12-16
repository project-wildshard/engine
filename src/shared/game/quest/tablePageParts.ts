// HOST-AUDIT HA19 (lane ha19-3, format 0.117): a quest page's named files as the quest table's rows, one per file,
// which the files held until then: the stall, the service actions, the chapter director, the story, the page
// interaction programs and the page composition. A page row names each by id. Each read returns the row's part as the
// file's bytes decoded, so every reader parses it exactly as it parsed the file.
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { ShardFolder } from '../shardfile/shardFolder';

/** The quest table's page-part members and the key each row keeps its part under. */
// HOST-AUDIT HA19 (lane dw-quests, format 0.118): and the interaction source, the discovery list and the hints
const PART = { stalls: 'stall', serviceActions: 'actions', directors: 'director', stories: 'story', pageInteractions: 'page', pages: 'rows',
  interactionSources: 'source', discoveries: 'discovery', hintSets: 'hints' } as const;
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

/** HOST-AUDIT HA19 (lane quest-page, format 0.118): a page row's entry, what its plan rows held. */
interface PageEntry {
  readonly equipment?: { readonly ranged: string; readonly animals: string; readonly sounds: string };
  readonly figures?: { readonly file?: string; readonly draws: string }; readonly reference?: string;
  readonly spawns?: readonly { readonly id: string; readonly spawn: string }[];
}
interface PageRow { readonly id: string; readonly entry?: PageEntry }

/** HOST-AUDIT HA19 (lane quest-page, format 0.118): each quest table page row that carries its `entry` installs as its
 *  composition and its spawns with no plan row naming them. The rows it adds are the rows the plan held: the composition
 *  names its table row, and each spawn draws on the page's animals and sounds under its owner id (its moments' name). */
export function withTablePages(features: readonly ClientFeatureRow[], section: unknown): readonly ClientFeatureRow[] {
  const quests = (section as { readonly quests?: { readonly pages?: readonly PageRow[]; readonly spawns?: readonly { readonly id: string }[] } } | undefined)?.quests;
  const pages = (quests?.pages ?? []).filter(row => row.entry !== undefined);
  if (pages.length === 0) return features;
  const rows: ClientFeatureRow[] = [];
  for (const { id, entry = {} } of pages) {
    const { spawns = [], ...owners } = entry;
    if (features.some(row => (row.kind === 'quest.composition' && row.id === id) || (row.kind === 'quest.spawns' && (row.quest === id || spawns.some(spawn => spawn.id === row.id)))))
      throw new Error(`Quest page ${id} is named by both its table entry and a plan row`);
    rows.push({ kind: 'quest.composition', id, table: id, ...owners });
    for (const spawn of spawns) {
      if (!(quests?.spawns ?? []).some(row => row.id === spawn.spawn)) throw new Error(`Quest page ${id} draws table spawn ${spawn.spawn}, which quests/quests does not declare`);
      if (owners.equipment === undefined) throw new Error(`Quest page ${id} draws spawns without its equipment`);
      rows.push({ kind: 'quest.spawns', id: spawn.id, spawn: spawn.spawn, quest: id, animals: owners.equipment.animals, sounds: owners.equipment.sounds });
    }
  }
  return [...features, ...rows];
}

/** HOST-AUDIT HA19 (lane dw-quests, 0.118): an entry row that reads a page (`quest.continuation`, `quest.world`) names its
 *  file or the quest table's `pages` row, one of the two; it is admitted when that file or the table is shipped. */
export function pageEntryAdmitted(product: Pick<ShardFolder, 'has' | 'hasFile'>, row: { readonly file?: string; readonly table?: string }): boolean {
  if ((row.file === undefined) === (row.table === undefined)) return false;
  return row.file === undefined ? product.has('quests/quests') : product.hasFile(row.file);
}
