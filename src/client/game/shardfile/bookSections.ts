/**
 * HOST-AUDIT HA11 (G6, lane dw-books): a product's baked geometry book (fixed draws, groups, figures, collection
 * slots) and its displays (display models and their flag-placed keepsakes) under the generic sections
 * `models/baked-blocks` and `models/displays` (format 0.117). The one-zone names they replaced,
 * `models/island-library` and `collections/displays`, are deleted (HA11 D step): no served head carries them.
 */
import type { PlatformSections } from '@wildshard/format/sections';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';

type BookProduct = Pick<ShardFolder, 'has' | 'section'>;
type Book = PlatformSections['models/baked-blocks'];
type Displays = PlatformSections['models/displays'];
/** The generic names are format 0.117's; this reads them by string until the engine's pin carries their types. */
const loose = (product: BookProduct): { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown } =>
  product as unknown as { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown };

/** The baked geometry book's rows (`models/island-library`'s shape). */
export function bakedBookSection(product: BookProduct): Book {
  const read = loose(product);
  return read.section('models/baked-blocks') as Book;
}

/** The displays' rows (`collections/displays`'s shape). */
export function displaysSection(product: BookProduct): Displays {
  const read = loose(product);
  return read.section('models/displays') as Displays;
}
