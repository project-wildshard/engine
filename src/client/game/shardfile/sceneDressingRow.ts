// HOST-AUDIT HA13 (lane ha13, S12): a shard's dressing is `world/scenes`' declared `dressing` tiers. They install as the
// dressing feature with no `world.dressing` plan row, as mover views install the movers (`withMoverViews`); a plan that
// still names the row keeps its own. The row is the engine's from here on: the format's kind can go.
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';

/** A product as far as this reads it. */
interface ScenesSource { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown }

/** The plan's rows, with the dressing row its declared scene tiers stand. */
export function withSceneDressing<Row extends ClientFeatureRow>(features: readonly Row[], product: ScenesSource): readonly (Row | Extract<ClientFeatureRow, { kind: 'world.dressing' }>)[] {
  if (features.some(row => row.kind === 'world.dressing') || !product.has('world/scenes')) return features;
  const scenes = product.section('world/scenes') as { readonly dressing?: unknown };
  return scenes.dressing === undefined ? features : [...features, { kind: 'world.dressing' }];
}
