// HOST-AUDIT HA18 (lane f114-pins2): a product's fight host rows as the engine stands them: its `server/boss` and
// `server/patrol` sections' rows where it ships them, else its encounter rows' `stand`s as `standHostRows` reads them back
// into those rows (format 0.120, an `encounters` on build). Tests name a fight's files through its row, never by a fixed
// file name: the `names` switch renames them (Nalati r29: `combat/titan-fight.json` is `combat/fights/titan.json`).
import { standHostRows } from '../../src/shared/game/shardfile/encounterStands';
import { liveSection, liveSections } from './livePin';

type Row = Readonly<Record<string, unknown>>;
type StandRows = Parameters<typeof standHostRows>[0];
interface Sections { has(name: string): boolean; section(name: string): unknown }
const FAMILIES = ['server/boss', 'server/patrol'] as const;

/** Every fight host row the product (a loaded folder or `liveFights`) stands, `host` first, in the rows' order. */
export function fightHostRows(folder: object): readonly Row[] {
  const product = folder as Sections;
  const shipped = FAMILIES.filter(name => product.has(name));
  if (shipped.length > 0) return shipped.flatMap(name => (product.section(name) as { readonly hosts: readonly Row[] }).hosts);
  const encounters = product.has('combat/encounters') ? (product.section('combat/encounters') as { readonly encounters: StandRows }).encounters : [];
  return [...standHostRows(encounters).values()].flat();
}

/** The fight host row whose `id` (or, for a patrol, `step`) is `key`. */
export function fightHostRow(product: object, key: string): Row {
  const row = fightHostRows(product).find(candidate => candidate['id'] === key || candidate['step'] === key);
  if (row === undefined) throw new Error(`The product stands no fight ${key}`);
  return row;
}

/** The file a fight host row names in `field` (`fight`, `geometry`, `file`, `rows`, `looks`). */
export function fightFile(product: object, key: string, field: string): string {
  const file = fightHostRow(product, key)[field];
  if (typeof file !== 'string') throw new Error(`The fight ${key} names no ${field}`);
  return file;
}

/** A live pin as `Sections`, read from its built product. */
export function liveFights(slug: string): Sections {
  return { has: name => liveSections(slug).includes(name), section: name => liveSection(slug, name) };
}
