// HOST-AUDIT HA13 (lane ha13, S12): a shard's dressing is `world/scenes`' declared `dressing` tiers. They install as the
// dressing feature with no plan row, as mover views install the movers (`withMoverViews`). The format's `world.dressing`
// kind is deleted (lane ha13's delete); the row is the engine's own (`DressingRow`).
import type { DressingRow } from '../../../shared/game/shardfile/engineFeatureRow';

/** A product as far as this reads it. */
interface ScenesSource { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown }

/** The plan's rows, with the dressing row its declared scene tiers stand. */
export function withSceneDressing<Row extends { readonly kind: string }>(features: readonly Row[], product: ScenesSource): readonly (Row | DressingRow)[] {
  if (features.some(row => row.kind === 'world.dressing') || !product.has('world/scenes')) return features;
  const scenes = product.section('world/scenes') as { readonly dressing?: unknown };
  return scenes.dressing === undefined ? features : [...features, { kind: 'world.dressing' }];
}
