// HOST-AUDIT HA19 (lane ha19-3, format 0.117): a quest page's named files as the quest table's rows, one per file,
// which the files held until then: the stall, the service actions, the chapter director, the story, the page
// interaction programs and the page composition. A page row names each by id. Each read returns the row's part as the
// file's bytes decoded, so every reader parses it exactly as it parsed the file.
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { ChapterViewRows } from '@wildshard/format/questPageComposition';
import type { ShardFolder } from '../shardfile/shardFolder';

/** The quest table's page-part members and the key each row keeps its part under. */
// HOST-AUDIT HA19 (lane dw-quests, format 0.118): and the interaction source, the discovery list and the hints
const PART = { stalls: 'stall', serviceActions: 'actions', directors: 'director', stories: 'story', pageInteractions: 'page', pages: 'rows',
  interactionSources: 'source', discoveries: 'discovery', hintSets: 'hints',
  // HOST-AUDIT HA19 (lane nal-quests, format 0.118): and a chapter view's three files
  chapterViews: 'view', chapterStories: 'story', carriedProps: 'carried' } as const;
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
  readonly figures?: { readonly file?: string; readonly draws: string; readonly catalogue?: string; readonly models?: string }; readonly reference?: string;
  readonly spawns?: readonly { readonly id: string; readonly spawn: string }[];
  // HOST-AUDIT HA19 (lane dw-quest-rows, format 0.120): the page's continuation, quest world and owned places reference
  readonly continuation?: true; readonly world?: { readonly ambient?: string }; readonly referenceOwner?: true;
}
interface PageRow { readonly id: string; readonly entry?: PageEntry }

/** HOST-AUDIT HA19 (lane quest-page, format 0.118): each quest table page row that carries its `entry` installs as its
 *  composition and its spawns with no plan row naming them. The rows it adds are the rows the plan held: the composition
 *  names its table row, and each spawn draws on the page's animals and sounds under its owner id (its moments' name). */
export function withTablePages(features: readonly ClientFeatureRow[], section: unknown): readonly ClientFeatureRow[] {
  const quests = (section as { readonly quests?: { readonly pages?: readonly PageRow[]; readonly spawns?: readonly { readonly id: string }[]; readonly chapterViews?: readonly ChapterViewRow[] } } | undefined)?.quests;
  const pages = (quests?.pages ?? []).filter(row => row.entry !== undefined), views = quests?.chapterViews ?? [];
  if (pages.length === 0 && views.length === 0) return features;
  const rows: ClientFeatureRow[] = [];
  // HOST-AUDIT HA19 (lane nal-quests, format 0.118): a chapter view row stands its view with the owners its entry names
  for (const { id, entry } of views) {
    if (features.some(row => row.kind === 'quest.chapter-view')) throw new Error(`Chapter view ${id} is named by both its table entry and a plan row`);
    rows.push({ kind: 'quest.chapter-view', table: id, ...entry });
  }
  for (const { id, entry = {} } of pages) {
    const { spawns = [], continuation: _continuation, world: _world, referenceOwner: _owner, ...owners } = entry;
    if (features.some(row => (row.kind === 'quest.composition' && row.id === id) || (row.kind === 'quest.spawns' && (row.quest === id || spawns.some(spawn => spawn.id === row.id)))))
      throw new Error(`Quest page ${id} is named by both its table entry and a plan row`);
    rows.push({ kind: 'quest.composition', id, table: id, ...owners });
    rows.push(...pageEntryRows(features, id, entry));
    for (const spawn of spawns) {
      if (!(quests?.spawns ?? []).some(row => row.id === spawn.spawn)) throw new Error(`Quest page ${id} draws table spawn ${spawn.spawn}, which quests/quests does not declare`);
      if (owners.equipment === undefined) throw new Error(`Quest page ${id} draws spawns without its equipment`);
      rows.push({ kind: 'quest.spawns', id: spawn.id, spawn: spawn.spawn, quest: id, animals: owners.equipment.animals, sounds: owners.equipment.sounds });
    }
  }
  return [...features, ...rows];
}

/** HOST-AUDIT HA19 (lane dw-quest-rows, format 0.120): the continuation, quest world and places reference rows a page's
 *  entry stands, each the very row the plan held; a plan that also names one refuses. */
function pageEntryRows(features: readonly ClientFeatureRow[], id: string, entry: PageEntry): ClientFeatureRow[] {
  const rows: ClientFeatureRow[] = [];
  if (entry.continuation === true) rows.push({ kind: 'quest.continuation', table: id });
  if (entry.world !== undefined) rows.push({ kind: 'quest.world', table: id, ...entry.world });
  if (entry.referenceOwner === true) {
    if (entry.reference === undefined) throw new Error(`Quest page ${id} owns a places reference it does not publish to`);
    rows.push({ kind: 'quest.reference', id: entry.reference });
  }
  for (const row of rows) if (features.some(feature => feature.kind === row.kind)) throw new Error(`Quest page ${id}'s ${row.kind} is named by both its table entry and a plan row`);
  return rows;
}

interface ChapterViewRow { readonly id: string; readonly entry: { readonly arena: string; readonly fight: string; readonly taming?: string } }
/** A chapter view's three parts, as its files held them. */
export interface ChapterViewParts { readonly content: ChapterViewRows; readonly story: unknown; readonly carried: unknown }
/** The view as its file was read (`json<ChapterViewRows>`): its readers parse what they use; its two names must be there. */
const viewOf = (content: unknown): ChapterViewRows => {
  const view = (content as { readonly view?: { readonly story?: unknown; readonly carried?: unknown } } | null)?.view;
  if (typeof view?.story !== 'string' || typeof view.carried !== 'string') throw new Error('Chapter view names no story and carried rows');
  return content as ChapterViewRows;
};
/** HOST-AUDIT HA19 (lane nal-quests, format 0.118): a chapter view's view, presentation and carried prop: its two files
 *  and the carried file its view names, or the quest table's `chapterViews` row and the two rows its view names. */
export async function chapterViewParts(product: Pick<ShardFolder, 'section' | 'json'>, row: { readonly chapterView?: string | undefined; readonly story?: string | undefined; readonly table?: string | undefined }): Promise<ChapterViewParts> {
  if (row.table !== undefined) {
    const content = viewOf(productPagePart(product, 'chapterViews', row.table)), names = content.view;
    return { content, story: productPagePart(product, 'chapterStories', names.story), carried: productPagePart(product, 'carriedProps', names.carried) };
  }
  if (row.chapterView === undefined || row.story === undefined) throw new Error('Chapter view names neither its files nor a quest table row');
  const [read, story] = await Promise.all([product.json<unknown>(row.chapterView), product.json<unknown>(row.story)]);
  const content = viewOf(read), names = content.view;
  if (names.story !== row.story) throw new Error('Chapter view story differs from its admitted entry');
  return { content, story, carried: await product.json<unknown>(names.carried) };
}
/** The file a shard's chapter view stood in before the quest table held it. */
export const CHAPTER_CONTENT = 'quests/content.json';
/** A product's chapter view, for its server: the content file and what it names, else the quest table's first
 *  `chapterViews` row; undefined where it has neither. */
export async function productChapterView(product: Pick<ShardFolder, 'section' | 'json' | 'hasFile'> & Partial<Pick<ShardFolder, 'has'>>): Promise<ChapterViewParts | undefined> {
  if (product.hasFile(CHAPTER_CONTENT)) {
    const content = viewOf(await product.json<unknown>(CHAPTER_CONTENT)), names = content.view;
    return { content, story: await product.json<unknown>(names.story), carried: await product.json<unknown>(names.carried) };
  }
  if (product.has?.('quests/quests') !== true) return undefined;
  const id = (product.section('quests/quests') as { readonly quests?: { readonly chapterViews?: readonly { readonly id: string }[] } } | undefined)?.quests?.chapterViews?.[0]?.id;
  return id === undefined ? undefined : chapterViewParts(product, { table: id });
}

/** HOST-AUDIT HA19 (lane dw-quests, 0.118): an entry row that reads a page (`quest.continuation`, `quest.world`) names its
 *  file or the quest table's `pages` row, one of the two; it is admitted when that file or the table is shipped. */
export function pageEntryAdmitted(product: Pick<ShardFolder, 'has' | 'hasFile'>, row: { readonly file?: string; readonly table?: string }): boolean {
  if ((row.file === undefined) === (row.table === undefined)) return false;
  return row.file === undefined ? product.has('quests/quests') : product.hasFile(row.file);
}
