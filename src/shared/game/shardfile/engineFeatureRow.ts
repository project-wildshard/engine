// HOST-AUDIT HA19 (lane gaps): the rows a table page's entry stands, the engine's own types. Once the format deletes
// `quest.composition` and `quest.spawns` from the plan (its quest-kinds delete), `ClientFeatureRow` has neither kind,
// yet the engine still installs a quest page as these two rows; so they are typed here, not borrowed from the plan.
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { BakedTilesRow } from '@wildshard/format/bakedTiles';
import type { PageHerd } from '@wildshard/format/creatures';
import type { EliteEntryPageRows } from '@wildshard/format/eliteEntryRows';
import type { EncounterStandPatrolPage } from '@wildshard/format/encounterStand';
import type { MountPlanRow } from '../riding/mountSession';

/** HOST-AUDIT HA19 (lane quest-page, format 0.118): a page row's entry, what its plan rows held. */
export interface PageEntry {
  readonly equipment?: { readonly ranged: string; readonly animals: string; readonly sounds: string };
  readonly figures?: { readonly file?: string; readonly draws: string; readonly catalogue?: string; readonly models?: string }; readonly reference?: string;
  readonly spawns?: readonly { readonly id: string; readonly spawn: string }[];
  // HOST-AUDIT HA19 (lane dw-quest-rows, format 0.120): the page's continuation, quest world and owned places reference
  readonly continuation?: true; readonly world?: { readonly ambient?: string }; readonly referenceOwner?: true;
}
/** A table page's composition, as its entry stands it. */
export interface DerivedCompositionRow extends Omit<PageEntry, 'spawns' | 'continuation' | 'world' | 'referenceOwner'> { readonly kind: 'quest.composition'; readonly id: string; readonly table: string }
export interface DerivedSpawnsRow { readonly kind: 'quest.spawns'; readonly id: string; readonly spawn: string; readonly quest: string; readonly animals: string; readonly sounds: string }
/** HOST-AUDIT HA19 (lane dw-quest-rows, D30): the continuation, quest world and places reference a page's entry stands;
 *  the format deletes the three kinds from the plan, so the engine types them as it does the composition. */
export interface DerivedContinuationRow { readonly kind: 'quest.continuation'; readonly table: string }
export interface DerivedWorldRow { readonly kind: 'quest.world'; readonly table: string; readonly ambient?: string }
export interface DerivedReferenceRow { readonly kind: 'quest.reference'; readonly id: string }
export type DerivedPageRow = DerivedCompositionRow | DerivedSpawnsRow | DerivedContinuationRow | DerivedWorldRow | DerivedReferenceRow;
/** HOST-AUDIT HA13 (lane ha13, S12): the dressing, which the engine stands from `world/scenes`' declared tiers; the format's
 *  fieldless `world.dressing` kind is deleted, so the row is the engine's own. */
export interface DressingRow { readonly kind: 'world.dressing' }
/** HOST-AUDIT HA13 (lane ha13-3): the baked tiles, which the engine stands from `world/scenes`' `bakedTiles`; the format's
 *  `world.baked` kind is deleted, so the row is the engine's own. */
export interface BakedRow { readonly kind: 'world.baked'; readonly rows: readonly BakedTilesRow[] }
/** HOST-AUDIT HA13 (lane ha13-3): the named-place binding, which the engine stands from a `world.sets` row's `bind`; the
 *  format's `world.bind-sets` kind is deleted, so the row is the engine's own. */
export interface BindSetsRow { readonly kind: 'world.bind-sets'; readonly placed: readonly string[]; readonly groups: readonly { readonly id: string; readonly placed: readonly string[] }[]; readonly quest?: string }
/** HOST-AUDIT HA7 (lane ha7-2): the painterly light, which the engine stands from the `look/look` style's `painterly`
 *  preset; the format's `look.painterly` page row is deleted, so the row is the engine's own. */
export interface PainterlyRow {
  readonly kind: 'look.painterly'; readonly shadeTint: [number, number, number]; readonly rimColor: [number, number, number];
  readonly wind: { readonly x: number; readonly z: number; readonly strength: number };
}
/** HOST-AUDIT HA15 (lane ha15-5 delete): the camps' page herd stands as the engine's own wildlife row (format 0.120 has no
 *  `population.wildlife` kind). */
export type PageHerdRow = { readonly kind: 'population.wildlife' } & PageHerd;
/** HOST-AUDIT HA18 (lane enc-home, D32): a room fight's page entry, which the engine stands from its encounter row's
 *  `stand.page`; the format's `arena-room.entry` kind is deleted, so the row is the engine's own. */
export interface ArenaEntryRow { readonly kind: 'arena-room.entry'; readonly owner: string; readonly claims: string; readonly reward: string; readonly publish: string; readonly equipment?: 'held-finishes' }
/** HOST-AUDIT HA18: a patrol's night, which the engine stands from its encounter row's `stand.page`;
 *  it is what the format's `timed.encounters` row held, so the engine types it for the kind's delete. */
export interface TimedEntryRow {
  readonly kind: 'timed.encounters'; readonly owner: string; readonly file: string; readonly draws: string; readonly guest: string; readonly weather: string;
  readonly sites?: string; readonly figures: Readonly<EncounterStandPatrolPage['figures']>;
}
/** HOST-AUDIT HA18: a patrol's elites, as the page constructs them over its night and weather (the
 *  format's `elite.construct` row) and binds them at play (its `elite.entry` row), from the stand's `page.elites`. */
export interface EliteConstructRow {
  readonly kind: 'elite.construct'; readonly owner: string; readonly rows: EliteEntryPageRows; readonly admission: string; readonly models: string;
  readonly program: string; readonly weather: string; readonly night: string; readonly ledges: { readonly part: string; readonly anchor: string };
}
export interface EliteEntryRow {
  readonly kind: 'elite.entry'; readonly owner: string; readonly adventure: string; readonly body: string;
  readonly rock: { readonly x: number; readonly z: number; readonly top: number }; readonly taming?: string;
}
/** The rows the engine stands from encounter rows' stands. */
export type StandPageRow = ArenaEntryRow | TimedEntryRow | EliteConstructRow | EliteEntryRow;
/** A plan row as the engine reads it: every plan kind but the two derived ones, which only a table page stands. */
export type PlannedFeatureRow = Exclude<ClientFeatureRow, { readonly kind: DerivedPageRow['kind'] | DressingRow['kind'] | BindSetsRow['kind'] | BakedRow['kind'] | PainterlyRow['kind'] }>;
/** The rows the engine installs: the plan's, the derived page rows and the rows the engine stands from sections. */
export type EngineFeatureRow = PlannedFeatureRow | DerivedPageRow | DressingRow | BindSetsRow | BakedRow | PainterlyRow | MountPlanRow | PageHerdRow | StandPageRow;
/** A row as an installer takes it: any parsed plan row or a derived page row. At the format's quest-kinds delete it is
 *  `EngineFeatureRow`; before it, a plan's own page rows still parse, and the plan's admission refuses them. */
export type FeatureRowInput = ClientFeatureRow | DerivedPageRow | DressingRow | BindSetsRow | BakedRow | PainterlyRow | MountPlanRow | PageHerdRow | StandPageRow;
const DERIVED_KINDS: ReadonlySet<string> = new Set<DerivedPageRow['kind']>(['quest.composition', 'quest.spawns', 'quest.continuation', 'quest.world', 'quest.reference']);
/** Whether a plan names a page row itself (a format before the quest-kinds delete still parses one). */
export function namesDerivedPageRow(row: ClientFeatureRow): boolean { return DERIVED_KINDS.has(row.kind); }
