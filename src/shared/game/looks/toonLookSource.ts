import { toonLookOf } from '@wildshard/format/lookWorldRows';
import { parseToonLook, type ToonLookRow } from '@wildshard/format/toonLook';
import type { ShardFolder } from '../shardfile/shardFolder';

/** What the toon look is read from: the product's sections and its assembled look. */
export type ToonLookProduct = Pick<ShardFolder, 'has' | 'section'> & { readonly shardfile: { readonly look: unknown } };

/** HOST-AUDIT HA7 (lane ha7-5): the toon look's input. Its generic rows on `look/look` (format 0.118: `look.style.fog`,
 *  `look.style.shadows`, `look.ground`, `look.backdrop`), joined back into the section (`toonLookOf`; its light the
 *  style's toon preset, its day the first `world/days` row), are read before a `look/toon` section. Read loosely: the
 *  look's type on an older pin names none of the rows. */
export function toonLookInput(product: ToonLookProduct): unknown {
  return toonLookOf(product.shardfile.look) ?? (product.has('look/toon') ? product.section('look/toon') : undefined);
}

/** Whether the product draws a toon look, from its rows or its section. */
export function hasToonLook(product: ToonLookProduct): boolean {
  return toonLookInput(product) !== undefined;
}

/** The product's admitted toon look; one with neither rows nor a section is refused. */
export function toonLookRow(product: ToonLookProduct): ToonLookRow {
  const input = toonLookInput(product);
  if (input === undefined) throw new Error('Toon look requires look/look rows (look.ground, look.backdrop) or a look/toon section');
  return parseToonLook(input);
}
