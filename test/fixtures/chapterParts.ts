// HOST-AUDIT HA19 (lane f114-pins2): a product's chapter view as the engine reads it (tablePageParts.ts
// productChapterView): `quests/content.json`, its story and carried files where the product ships them, else the quest
// table's `chapterViews` row and the story and carried rows it names (Nalati r27 ships no quest files).
import { productChapterView, type ChapterViewParts } from '../../src/shared/game/quest/tablePageParts';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';

/** The product's chapter view parts; a product with none refuses. */
export async function requireChapterView(product: Pick<ShardFolder, 'section' | 'json' | 'hasFile'> & Partial<Pick<ShardFolder, 'has'>>): Promise<ChapterViewParts> {
  const parts = await productChapterView(product);
  if (parts === undefined) throw new Error('The product stands no chapter view');
  return parts;
}
