// HOST-AUDIT HA19 (lane ha19-3, format 0.117): a quest page's named files as the quest table's rows, one per file,
// which the files held until then: the stall, the service actions, the chapter director, the story, the page
// interaction programs and the page composition. A page row names each by id. Each read returns the row's part as the
// file's bytes decoded, so every reader parses it exactly as it parsed the file.
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { ChapterViewRows } from '@wildshard/format/questPageComposition';
import type { ShardFolder } from '../shardfile/shardFolder';
import { namesDerivedPageRow, type EngineFeatureRow, type PageEntry, type PlannedFeatureRow, type StandPageRow } from '../shardfile/engineFeatureRow';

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

/** A page's rows: the quest table's `pages` row its entry stands for (HOST-AUDIT HA19, lane quest-page delete: no file). */
export function questCompositionRows(product: Pick<ShardFolder, 'section' | 'json'>, row: { readonly file?: string; readonly table?: string }): Promise<unknown> {
  if (row.table === undefined || row.file !== undefined) throw new Error('Quest page rows are the quest table\'s pages row');
  return Promise.resolve(productPagePart(product, 'pages', row.table));
}

interface PageRow { readonly id: string; readonly entry?: PageEntry }
// HOST-AUDIT HA18 (D32): a room fight's entry row, and a patrol's night and elites, come in from their
// stands (`withStandPages`), as the engine's own rows
type PageInputRow = ClientFeatureRow | StandPageRow;
const STAND_KINDS: ReadonlySet<string> = new Set<StandPageRow['kind']>(['arena-room.entry', 'patrol.page', 'patrol.elites', 'patrol.elites.entry']);
function allPlanned(rows: readonly PageInputRow[]): rows is readonly (PlannedFeatureRow | StandPageRow)[] {
  return !rows.some(row => !STAND_KINDS.has(row.kind) && namesDerivedPageRow(row as ClientFeatureRow));
}

/** HOST-AUDIT HA19 (lane quest-page, format 0.118): each quest table page row that carries its `entry` installs as its
 *  composition and its spawns with no plan row naming them; a plan that names either kind itself is refused (the delete). The rows it adds are the rows the plan held: the composition
 *  names its table row, and each spawn draws on the page's animals and sounds under its owner id (its moments' name). */
export function withTablePages(features: readonly PageInputRow[], section: unknown): readonly EngineFeatureRow[] {
  if (!allPlanned(features)) throw new Error('A quest page installs from its quest table row, not a plan row');
  const quests = (section as { readonly quests?: { readonly pages?: readonly PageRow[]; readonly spawns?: readonly { readonly id: string }[]; readonly chapterViews?: readonly ChapterViewRow[] } } | undefined)?.quests;
  const pages = (quests?.pages ?? []).filter(row => row.entry !== undefined), views = quests?.chapterViews ?? [];
  if (pages.length === 0 && views.length === 0) return features;
  const rows: EngineFeatureRow[] = [];
  // HOST-AUDIT HA19 (lane nal-quests, format 0.118): a chapter view row stands its view with the owners its entry names
  for (const { id, entry } of views) {
    if (features.some(row => row.kind === 'quest.chapter-view')) throw new Error(`Chapter view ${id} is named by both its table entry and a plan row`);
    rows.push({ kind: 'quest.chapter-view', table: id, ...entry });
  }
  for (const { id, entry = {} } of pages) {
    const { spawns = [], continuation: _continuation, world: _world, referenceOwner: _owner, ...owners } = entry;
    rows.push({ kind: 'quest.composition', id, table: id, ...owners });
    rows.push(...pageEntryRows(id, entry));
    for (const spawn of spawns) {
      if (!(quests?.spawns ?? []).some(row => row.id === spawn.spawn)) throw new Error(`Quest page ${id} draws table spawn ${spawn.spawn}, which quests/quests does not declare`);
      if (owners.equipment === undefined) throw new Error(`Quest page ${id} draws spawns without its equipment`);
      rows.push({ kind: 'quest.spawns', id: spawn.id, spawn: spawn.spawn, quest: id, animals: owners.equipment.animals, sounds: owners.equipment.sounds });
    }
  }
  return [...features, ...rows];
}

/** HOST-AUDIT HA19 (lane dw-quest-rows, format 0.120): the continuation, quest world and places reference rows a page's
 *  entry stands, each the very row the plan held (D30: the plan names none of the three; withTablePages refuses one). */
function pageEntryRows(id: string, entry: PageEntry): EngineFeatureRow[] {
  const rows: EngineFeatureRow[] = [];
  if (entry.continuation === true) rows.push({ kind: 'quest.continuation', table: id });
  if (entry.world !== undefined) rows.push({ kind: 'quest.world', table: id, ...entry.world });
  if (entry.referenceOwner === true) {
    if (entry.reference === undefined) throw new Error(`Quest page ${id} owns a places reference it does not publish to`);
    rows.push({ kind: 'quest.reference', id: entry.reference });
  }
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
export function chapterViewParts(product: Pick<ShardFolder, 'section'>, row: { readonly chapterView?: string | undefined; readonly story?: string | undefined; readonly table?: string | undefined }): Promise<ChapterViewParts> {
  // HOST-AUDIT HA19 (lane nal-quests, delete): only the table's rows; the chapter view's files are gone
  return new Promise(resolve => {
    if (row.table === undefined) throw new Error('Chapter view names no quest table row');
    const content = viewOf(productPagePart(product, 'chapterViews', row.table)), names = content.view;
    resolve({ content, story: productPagePart(product, 'chapterStories', names.story), carried: productPagePart(product, 'carriedProps', names.carried) });
  });
}
/** A product's chapter view, for its server: the quest table's first `chapterViews` row; undefined where it has none. */
export function productChapterView(product: Pick<ShardFolder, 'section' | 'json' | 'hasFile'> & Partial<Pick<ShardFolder, 'has'>>): Promise<ChapterViewParts | undefined> {
  if (product.has?.('quests/quests') !== true) return Promise.resolve(undefined);
  const id = (product.section('quests/quests') as { readonly quests?: { readonly chapterViews?: readonly { readonly id: string }[] } } | undefined)?.quests?.chapterViews?.[0]?.id;
  return id === undefined ? Promise.resolve(undefined) : chapterViewParts(product, { table: id });
}

/** HOST-AUDIT HA19 (lane dw-quests, 0.118): an entry row that reads a page (`quest.continuation`, `quest.world`) names
 *  the quest table's `pages` row (lane dw-quest-rows, D30: its entry stands the row; no file); admitted with the table. */
export function pageEntryAdmitted(product: Pick<ShardFolder, 'has'>, _row: { readonly table: string }): boolean {
  return product.has('quests/quests');
}
