/**
 * HOST-AUDIT HA18 (lane enc-home, format 0.120): an encounter row's `stand` is its fight host row. The server stands
 * the same host from it, in the same install place (`nativeAssembly.ts` `productFamilies`), and the page stands a room
 * fight's `arena-room.entry` row from its `page` (D32: the hosts and the kind are the engine's own types). A world that writes stands writes no `server/boss` or `server/patrol`
 * section and no entry rows: naming both is refused.
 */
import type { EncounterStand } from '@wildshard/format/encounterStand';
import type { ArenaEntryRow } from './engineFeatureRow';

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

/** The `arena-room.entry` rows the room fights' stands hold (`page`), in the rows' order. */
export function standPageRows(encounters: StandRows): readonly ArenaEntryRow[] {
  return encounters.flatMap(({ stand }) => {
    if (stand === undefined || (stand.kind !== 'arena' && stand.kind !== 'open-arena') || stand.page === undefined) return [];
    const { claims, reward, publish, equipment } = stand.page;
    return [{ kind: 'arena-room.entry', owner: stand.id, claims, reward, publish, ...equipment === undefined ? {} : { equipment } }];
  });
}

/** The page plan with the stands' entry rows, after the rows a plan wrote (a plan may not also write one). */
export function withStandPages<Row extends { readonly kind: string }>(features: readonly Row[], encounters: StandRows): readonly (Row | ArenaEntryRow)[] {
  const rows = standPageRows(encounters);
  if (rows.length === 0) return features;
  if (features.some(row => row.kind === 'arena-room.entry')) throw new Error('A room fight\'s entry is named by both its encounter\'s stand and a plan row');
  return [...features, ...rows];
}
