// HOST-AUDIT HA13 (lane ha13): a page's population field (its grass, pond and drift) is the file its plan's grass row
// names: the generic `world.grass-field` row, or the old `world.meadow` row. A product whose plan names neither keeps the
// old exact name, which only a native riding roster reads (the delete drops it once no served head needs it).
export const MEADOW_FILE = 'world/meadow.json';

/** A product as far as this reads it. */
export interface PlanSource { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown }
const FIELD_KINDS: ReadonlySet<unknown> = new Set(['world.grass-field', 'world.meadow']);

/** The population field file the product's plan names. */
export function populationFieldFile(product: PlanSource): string {
  const plan = product.has('client/plan') ? product.section('client/plan') as { readonly features?: readonly { readonly kind?: unknown; readonly file?: unknown }[] | null } : undefined;
  const row = plan?.features?.find(feature => FIELD_KINDS.has(feature.kind));
  return typeof row?.file === 'string' ? row.file : MEADOW_FILE;
}
