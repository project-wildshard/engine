// HOST-AUDIT HA13 (lane ha13): a page's population field (its grass, pond and drift) is the file its plan's
// `world.grass-field` row names. The old `world.meadow` row and the exact name `world/meadow.json` are deleted.

/** A product as far as this reads it. */
export interface PlanSource { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown }

/** The population field file the product's plan names, if it names one. */
export function populationFieldFile(product: PlanSource): string | undefined {
  const plan = product.has('client/plan') ? product.section('client/plan') as { readonly features?: readonly { readonly kind?: unknown; readonly file?: unknown }[] | null } : undefined;
  const row = plan?.features?.find(feature => feature.kind === 'world.grass-field');
  return typeof row?.file === 'string' ? row.file : undefined;
}
