// HOST-AUDIT HA19 (lane quest-wasm-2, format 0.118): the server owners' rows as the quest table's one `servers` row, which
// a composition rows file held until then: how a reading paces, the board's finish, the trader's counter, the lead's
// follow, and whether the page's chapter director runs on the server. Each joins the composition's rows as the part the
// file held, so the owners (the reading roster, the contract board, the exchange, the lead walk, the chapter clock) run
// as before, read from the table. A part the file and the table both declare refuses by name.
import * as v from 'valibot';
import { QuestTableServerSchema, type QuestTableServer } from '@wildshard/format/questRuntime';

type TableRows = { readonly quests?: Readonly<Record<string, readonly unknown[] | undefined>> } | undefined;
/** The server row's parts, without its id. */
export type QuestServerParts = Omit<QuestTableServer, 'id'>;
/** HOST-AUDIT HA19 (lane quest-wasm-3): the row's quest secret. */
export type QuestServerSecret = NonNullable<QuestTableServer['secret']>;
/** What a chapter director's rows carry that the server keeps: its actions by event key. */
interface DirectorRows { readonly actions: Readonly<Record<string, readonly { readonly kind: string }[]>> }

const ROW_PARTS = ['reading', 'board', 'trade', 'lead'] as const;
/** The effects a server's director commits; every other one (a toast, a sting) is the page's to show. */
const SERVER_EFFECTS: ReadonlySet<string> = new Set(['flag', 'phase']);

/** The quest table's server row, when it has one. */
export function tableServer(section: unknown): QuestServerParts | undefined {
  const [row] = (section as TableRows)?.quests?.['servers'] ?? [];
  if (row === undefined) return undefined;
  const { id: _id, ...parts } = v.parse(QuestTableServerSchema, row);
  return parts;
}

/** The composition's rows with the server row's parts; `chapter` is the server's director when the row asks for it. */
export function withServerParts(rows: unknown, parts: QuestServerParts | undefined, chapter: unknown): unknown {
  if (parts === undefined) return rows;
  if (typeof rows !== 'object' || rows === null || Array.isArray(rows)) throw new Error('Quest composition rows are not an object');
  const own = rows as Readonly<Record<string, unknown>>, joined: Record<string, unknown> = { ...own };
  for (const part of ROW_PARTS) {
    const value = parts[part];
    if (value === undefined) continue;
    if (own[part] !== undefined) throw new Error(`Quest composition declares its ${part} in both its rows and the quest table`);
    joined[part] = value;
  }
  if (parts.director === true) {
    if (own['chapter'] !== undefined) throw new Error('Quest composition declares its chapter in both its rows and the quest table');
    if (chapter === undefined) throw new Error('Quest table server row runs the director, but the table has no director row');
    joined['chapter'] = chapter;
  }
  return joined;
}

/** The server's chapter director: the page's, its actions kept to the director's output events and to their flag and
 *  phase effects, in the page's order. */
export function serverChapterDirector<Rows extends DirectorRows>(page: Rows, outputs: readonly string[]): Rows {
  return { ...page, actions: Object.fromEntries(outputs.map(key => [key, (page.actions[key] ?? []).filter(effect => SERVER_EFFECTS.has(effect.kind))])) };
}

/** The server's chapter director from the quest table's one director row (the page's) and the director's output keys. */
export function tableServerChapter(section: unknown, outputs: readonly string[]): unknown {
  const [row] = (section as TableRows)?.quests?.['directors'] ?? [];
  const page = (row as { readonly director?: DirectorRows } | undefined)?.director;
  if (page === undefined) throw new Error('Quest table server row runs the director, but the table has no director row');
  return serverChapterDirector(page, outputs);
}

const SECTION = 'quests/quests';
/** The registered counters file a quest composition counts its feats from. */
const COUNTERS = 'quests/achievements.json';
/** The quest table rows a composition reads, each under the host row's field that names it (row 0 of each). */
const TABLE_READS = [['table', 'interactions'], ['steps', 'stepRules'], ['deaths', 'deaths'], ['readings', 'readings'], ['lead', 'leads'],
  ['contracts', 'contracts']] as const;
/** A read of the quest table, as a host row names it (a native plan read's shape). */
interface TableRead { readonly section: string; readonly path: string[] }
const tableAt = (...path: string[]): TableRead => ({ section: SECTION, path: ['quests', ...path] });
/** HOST-AUDIT HA19 (lane deletes-22): the reward director's chapter and the kill steps, the engine's own host rows. Only the
 *  quest table's `servers` row stands them (format 0.120 names no `quest.chapter` or `quest.kill-steps` host), so they
 *  are typed here, not borrowed from the native plan. */
export interface QuestChapterHostRow { readonly host: 'quest.chapter'; readonly id: string; readonly rows: TableRead; readonly reward: unknown }
export interface QuestKillStepsHostRow { readonly host: 'quest.kill-steps'; readonly rows: TableRead; readonly counters: { readonly file: string } }
export type QuestTableOwnRow = QuestChapterHostRow | QuestKillStepsHostRow;
/** The quest family's rows the table stands: the engine's own two, and the composition, which the native plan admits. */
type QuestCompositionHostRow = { readonly host: 'quest.composition' } & Readonly<Record<string, unknown>>;
export type QuestTableHostRow = QuestTableOwnRow | QuestCompositionHostRow;
/** Whether a table row is one of the engine's own (not a native plan row). */
export function isQuestTableOwnRow(row: QuestTableHostRow): row is QuestTableOwnRow { return row.host === 'quest.chapter' || row.host === 'quest.kill-steps'; }

/**
 * HOST-AUDIT HA19 (lane quest-wasm-3, format 0.118): the quest family's host row, from the quest table alone, when its
 * `servers` row carries the composition's frame: the frame is the rows; the table's spots stand at their tagged points;
 * the counters are the registered counters file; each runtime part, and the contracts, is the table row the table has; a
 * trader barters; the director runs when the row runs it. Undefined without a frame, so a zone with a `server/quest`
 * section plays as before.
 */
export function tableQuestHost(section: unknown): Record<string, unknown> | undefined {
  return tableQuestHosts(section)?.find((row): row is QuestCompositionHostRow => row.host === 'quest.composition');
}

/** The interaction source's interactables, which a composition reads when the table has no `interactions` row. */
const SOURCE_INTERACT = ['interactionSources', '0', 'source', 'constants', 'interact'] as const;
const serverAt = (part: string): ReturnType<typeof tableAt> => tableAt('servers', '0', part);
/** What a frame's reward names: its director, and the channels its chapter rewards on. */
interface FrameReward { readonly director: string; readonly channels: unknown }

/**
 * HOST-AUDIT HA19 (lane dw-quests-2, format 0.118): the quest family's host rows from the quest table alone, in the order
 * a `server/quest` section stood them: the reward director's chapter, when the frame names a reward and the table has a
 * director row; the kill steps, when the `servers` row carries them (counted on the registered counters file); and the
 * composition (`tableQuestHost`). The composition reads the row's own spot table (`readSpots`) where the table has no
 * placed `spots`, the row's props, the interaction source's interactables where the table has no `interactions` row,
 * and the row's `nativeFeats` and `restoring` switches. Undefined without a frame.
 */
export function tableQuestHosts(section: unknown): readonly QuestTableHostRow[] | undefined {
  const parts = tableServer(section);
  if (parts?.frame === undefined) return undefined;
  const quests = (section as TableRows)?.quests ?? {}, has = (key: string): boolean => (quests[key]?.length ?? 0) > 0;
  if (has('spots') && parts.spots !== undefined) throw new Error('Quest table declares both placed spots and its server row\'s spot table');
  const reward = (parts.frame as { readonly reward?: FrameReward }).reward;
  const chapter: QuestChapterHostRow[] = reward === undefined || !has('directors') ? [] : [{ host: 'quest.chapter', id: reward.director, rows: tableAt('directors', '0', 'director'), reward: reward.channels }];
  const kills: QuestKillStepsHostRow[] = parts.kills === undefined ? [] : [{ host: 'quest.kill-steps', rows: serverAt('kills'), counters: { file: COUNTERS } }];
  const spots = has('spots') ? { spots: tableAt('spots'), placed: true } : parts.spots === undefined ? {} : { spots: serverAt('spots'), readSpots: true };
  const source = !has('interactions') && has('interactionSources') ? { table: tableAt(...SOURCE_INTERACT) } : {};
  const composition = { host: 'quest.composition' as const, rows: serverAt('frame'), ...spots, counters: { file: COUNTERS },
    ...Object.fromEntries(TABLE_READS.filter(([, key]) => has(key)).map(([field, key]) => [field, tableAt(key, '0')])), ...source,
    ...parts.props === undefined ? {} : { props: serverAt('props') }, ...parts.nativeFeats === true ? { nativeFeats: true } : {},
    ...parts.restoring === true ? { restoring: true } : {},
    ...parts.trade === undefined ? {} : { barter: true }, ...parts.director === true ? { director: true } : {} };
  return [...chapter, ...kills, composition];
}
