// HOST-AUDIT HA13 (lane ha13-3): a shard's baked tiles are `world/scenes`' declared `bakedTiles` rows (format 0.118). They
// install as the baked feature with no `world.baked` plan row, as the scene's dressing tiers install the dressing
// (`withSceneDressing`). Read loosely: the engine pins a format whose scenes have no `bakedTiles`. Once the format deletes
// the kind, the row is the engine's own.
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';

type BakedRow = Extract<ClientFeatureRow, { kind: 'world.baked' }>;
/** A product as far as this reads it. */
interface ScenesSource { readonly has: (name: 'world/scenes') => boolean; readonly section: (name: 'world/scenes') => unknown }

/** The baked rows `world/scenes` declares, if any. */
export function sceneBakedRows(product: ScenesSource): BakedRow['rows'] | undefined {
  if (!product.has('world/scenes')) return undefined;
  return (product.section('world/scenes') as { readonly bakedTiles?: BakedRow['rows'] }).bakedTiles;
}

/** The plan's rows, with the baked row its scene's declared rows stand; scene rows beside a plan row are refused. */
export function withSceneBaked<Row extends ClientFeatureRow>(features: readonly Row[], product: ScenesSource): readonly (Row | BakedRow)[] {
  const rows = sceneBakedRows(product);
  if (rows === undefined) return features;
  if (features.some(row => row.kind === 'world.baked')) throw new Error('Scene baked tiles and a baked plan row both draw the tiles');
  return [...features, { kind: 'world.baked', rows }];
}

/** Every declared baked row, from the plan or the scene (a native runtime's world build reads them before any phase). */
export function declaredBakedRows(plan: { readonly features: readonly { readonly kind: string }[] }, product: ScenesSource): BakedRow['rows'] {
  const planned = plan.features.flatMap(feature => feature.kind === 'world.baked' ? (feature as BakedRow).rows : []);
  return [...planned, ...sceneBakedRows(product) ?? []];
}
