/**
 * HOST-AUDIT HA11 (G6, lane dw-books): a product's baked geometry book (fixed draws, groups, figures, collection
 * slots) and its displays (display models and their flag-placed keepsakes) under the generic sections
 * `models/baked-blocks` and `models/displays` (format 0.117), else under the one-zone names they replace,
 * `models/island-library` and `collections/displays`. Same rows either way; the readers below take whichever the
 * product carries, so a product built before the move reads as it did.
 */
import type { PlatformSections } from '@wildshard/format/sections';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';

type BookProduct = Pick<ShardFolder, 'has' | 'section'>;
type Book = PlatformSections['models/island-library'];
type Displays = PlatformSections['collections/displays'];
/** The generic names are format 0.117's; this reads them by string until the engine's pin carries their types. */
const loose = (product: BookProduct): { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown } =>
  product as unknown as { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown };

/** The baked geometry book's rows (`models/island-library`'s shape). */
export function bakedBookSection(product: BookProduct): Book {
  const read = loose(product);
  return read.has('models/baked-blocks') ? read.section('models/baked-blocks') as Book : product.section('models/island-library');
}

/** The displays' rows (`collections/displays`'s shape). */
export function displaysSection(product: BookProduct): Displays {
  const read = loose(product);
  return read.has('models/displays') ? read.section('models/displays') as Displays : product.section('collections/displays');
}
