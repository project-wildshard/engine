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
const tableAt = (...path: string[]): { readonly section: string; readonly path: readonly string[] } => ({ section: SECTION, path: ['quests', ...path] });

/**
 * HOST-AUDIT HA19 (lane quest-wasm-3, format 0.118): the quest family's host row, from the quest table alone, when its
 * `servers` row carries the composition's frame: the frame is the rows; the table's spots stand at their tagged points;
 * the counters are the registered counters file; each runtime part, and the contracts, is the table row the table has; a
 * trader barters; the director runs when the row runs it. Undefined without a frame, so a zone with a `server/quest`
 * section plays as before.
 */
export function tableQuestHost(section: unknown): Record<string, unknown> | undefined {
  const parts = tableServer(section);
  if (parts?.frame === undefined) return undefined;
  const quests = (section as TableRows)?.quests ?? {}, has = (key: string): boolean => (quests[key]?.length ?? 0) > 0;
  return { host: 'quest.composition', rows: tableAt('servers', '0', 'frame'), ...has('spots') ? { spots: tableAt('spots'), placed: true } : {},
    counters: { file: COUNTERS }, ...Object.fromEntries(TABLE_READS.filter(([, key]) => has(key)).map(([field, key]) => [field, tableAt(key, '0')])),
    ...parts.trade === undefined ? {} : { barter: true }, ...parts.director === true ? { director: true } : {} };
}
