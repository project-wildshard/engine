/**
 * HOST-AUDIT HA18 (lane enc-home, format 0.120): an encounter row's `stand` is its fight host row. The server stands
 * the same host from it, in the same install place (`nativeAssembly.ts` `productFamilies`), and the page stands a room
 * fight's `arena-room.entry` row from its `page` (D32: the hosts and the kind are the engine's own types). A world that writes stands writes no `server/boss` or `server/patrol`
 * section and no entry rows: naming both is refused.
 */
import type { EncounterStand } from '@wildshard/format/encounterStand';
import type { StandPageRow } from './engineFeatureRow';

type StandRows = readonly Readonly<{ readonly stand?: EncounterStand | undefined }>[];
/** The host each stand kind stands (the old row's `host`). */
export const STAND_HOSTS = { arena: 'boss.arena', 'open-arena': 'boss.open-arena', ground: 'boss.ground', patrol: 'encounter.patrol' } as const;
type StandHosts = typeof STAND_HOSTS;
/** HOST-AUDIT HA18 (lane enc-home, D32): a fight host row as the engine stands it from a stand; format 0.120 names none of
 *  the four hosts, so the rows are the engine's own. */
export type StandHostRow = { [Kind in EncounterStand['kind']]: { readonly host: StandHosts[Kind] } & Omit<Extract<EncounterStand, { kind: Kind }>, 'kind' | 'page'> }[EncounterStand['kind']];
/** The section each stand kind's host had its home in. */
const STAND_SECTIONS: Readonly<Record<EncounterStand['kind'], 'server/boss' | 'server/patrol'>> = { arena: 'server/boss', 'open-arena': 'server/boss', ground: 'server/boss', patrol: 'server/patrol' };

/** The host rows the encounters' stands hold, by the section that held them, in the rows' order: the old rows exactly. */
export function standHostRows(encounters: StandRows): ReadonlyMap<'server/boss' | 'server/patrol', readonly StandHostRow[]> {
  const families = new Map<'server/boss' | 'server/patrol', StandHostRow[]>();
  for (const { stand } of encounters) {
    if (stand === undefined) continue;
    const { kind, ...fields } = stand, { page: _page, ...row } = fields as typeof fields & { readonly page?: unknown };
    const section = STAND_SECTIONS[kind], rows = families.get(section) ?? [];
    rows.push({ host: STAND_HOSTS[kind], ...row } as StandHostRow);
    families.set(section, rows);
  }
  return families;
}

/** The page rows the stands hold, in the rows' order: a room fight's `arena-room.entry` (`page`), and a patrol's
 *  `patrol.page` (`page`, its rows' file the stand's `rows`) with its `patrol.elites` and `patrol.elites.entry`
 *  (`page.elites`, over the page's night and weather; HOST-AUDIT HA18, lane last-names: keyed by the stand's own names). */
export function standPageRows(encounters: StandRows): readonly StandPageRow[] {
  return encounters.flatMap(({ stand }): StandPageRow[] => {
    if (stand === undefined || stand.kind === 'ground' || stand.page === undefined) return [];
    if (stand.kind === 'patrol') {
      const { elites, ...page } = stand.page, night: StandPageRow = { kind: 'patrol.page', ...page, file: stand.rows };
      if (elites === undefined) return [night];
      const { owner, rows, admission, models, program, ledges, adventure, body, taming } = elites;
      return [night, { kind: 'patrol.elites', owner, rows, admission, models, program, weather: page.weather, night: page.owner, ledges },
        { kind: 'patrol.elites.entry', owner, adventure, body, ...taming === undefined ? {} : { taming } }];
    }
    const { claims, reward, publish, equipment } = stand.page;
    return [{ kind: 'arena-room.entry', owner: stand.id, claims, reward, publish, ...equipment === undefined ? {} : { equipment } }];
  });
}

/** The page plan with the stands' page rows, after the rows a plan wrote (a plan may not also write a kind a stand
 *  stands). */
export function withStandPages<Row extends { readonly kind: string }>(features: readonly Row[], encounters: StandRows): readonly (Row | StandPageRow)[] {
  const rows = standPageRows(encounters);
  if (rows.length === 0) return features;
  const kinds: ReadonlySet<string> = new Set(rows.map(row => row.kind)), named = features.find(row => kinds.has(row.kind));
  if (named !== undefined) throw new Error(`A ${named.kind} row is named by both an encounter's stand and a plan row`);
  return [...features, ...rows];
}
