/**
 * HOST-AUDIT HA18 (lane enc-home, format 0.120): an encounter row's `stand` is its fight host row. The server stands
 * the same host from it, in the same install place (`nativeAssembly.ts` `productFamilies`), and the page stands a room
 * fight's `arena-room.entry` row from its `page`. A world that writes stands writes no `server/boss` or `server/patrol`
 * section and no entry rows: naming both is refused.
 */
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { EncounterStand } from '@wildshard/format/encounterStand';

type StandRows = readonly Readonly<{ readonly stand?: EncounterStand | undefined }>[];
/** The host each stand kind stands (the old row's `host`). */
export const STAND_HOSTS: Readonly<Record<EncounterStand['kind'], string>> = { arena: 'boss.arena', 'open-arena': 'boss.open-arena', ground: 'boss.ground', patrol: 'encounter.patrol' };
/** The section each stand kind's host had its home in. */
const STAND_SECTIONS: Readonly<Record<EncounterStand['kind'], 'server/boss' | 'server/patrol'>> = { arena: 'server/boss', 'open-arena': 'server/boss', ground: 'server/boss', patrol: 'server/patrol' };

/** The host rows the encounters' stands hold, by the section that held them, in the rows' order: the old rows exactly. */
export function standHostRows(encounters: StandRows): ReadonlyMap<'server/boss' | 'server/patrol', readonly Readonly<Record<string, unknown>>[]> {
  const families = new Map<'server/boss' | 'server/patrol', Readonly<Record<string, unknown>>[]>();
  for (const { stand } of encounters) {
    if (stand === undefined) continue;
    const { kind, ...fields } = stand, { page: _page, ...row } = fields as typeof fields & { readonly page?: unknown };
    const section = STAND_SECTIONS[kind], rows = families.get(section) ?? [];
    rows.push({ host: STAND_HOSTS[kind], ...row });
    families.set(section, rows);
  }
  return families;
}

/** The `arena-room.entry` rows the room fights' stands hold (`page`), in the rows' order. */
export function standPageRows(encounters: StandRows): readonly Extract<ClientFeatureRow, { kind: 'arena-room.entry' }>[] {
  return encounters.flatMap(({ stand }) => {
    if (stand === undefined || (stand.kind !== 'arena' && stand.kind !== 'open-arena') || stand.page === undefined) return [];
    const { claims, reward, publish, equipment } = stand.page;
    return [{ kind: 'arena-room.entry', owner: stand.id, claims, reward, publish, ...equipment === undefined ? {} : { equipment } }];
  });
}

/** The page plan with the stands' entry rows, after the rows a plan wrote (a plan may not also write one). */
export function withStandPages(features: readonly ClientFeatureRow[], encounters: StandRows): readonly ClientFeatureRow[] {
  const rows = standPageRows(encounters);
  if (rows.length === 0) return features;
  if (features.some(row => row.kind === 'arena-room.entry')) throw new Error('A room fight\'s entry is named by both its encounter\'s stand and a plan row');
  return [...features, ...rows];
}
