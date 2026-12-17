import * as v from 'valibot';
import type { PlaceArea } from '@wildshard/engine/quest/lastPlace';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';

/** The files a shard's named places are published in. */
const PLACE_FILES = ['quests/page-composition.json', 'quests/content.json'];
const finite = v.pipe(v.number(), v.finite());
const Row = v.object({ id: v.string(), label: v.string(), r: finite, x: v.optional(finite), z: v.optional(finite),
  at: v.optional(v.object({ poi: v.string(), x: finite, z: finite })) });
const File = v.object({ places: v.optional(v.array(Row)) });

/**
 * Every authored discovery. Scene-relative places have no server position, but remain valid names.
 * Only those authored names may use the page's distance assertion.
 */
export async function serverDiscoveries(product: Pick<ShardFolder, 'hasFile' | 'json'> & Partial<Pick<ShardFolder, 'has' | 'section'>>): Promise<readonly { readonly id: string; readonly area: PlaceArea | null }[]> {
  // HOST-AUDIT HA19 (0.117): a page composition in the quest table's `pages` row stands first, where its file stood
  // HOST-AUDIT HA19 (lane dw-quests, 0.118): and a discovery list in its `discoveries` row, where its file stood
  // HOST-AUDIT HA19 (lane nal-quests, 0.118): and a chapter view's places in its `chapterViews` row, where its file stood
  const quests = product.has?.('quests/quests') === true ? (product.section?.('quests/quests') as { quests?: { pages?: { rows: unknown }[]; discoveries?: { discovery: unknown }[]; chapterViews?: { view: unknown }[] } } | undefined)?.quests : undefined;
  // lane f114: the discovery file is gone (D28), its row is not: each source is a file, a row, or both
  const sources: readonly (readonly [string | undefined, unknown])[] = [[PLACE_FILES[0], quests?.pages?.[0]?.rows],
    [undefined, quests?.discoveries?.[0]?.discovery], [PLACE_FILES[1], quests?.chapterViews?.[0]?.view]];
  for (const [name, row] of sources) {
    const page = name !== undefined && product.hasFile(name) ? undefined : row;
    if (page === undefined && (name === undefined || !product.hasFile(name))) continue;
    const { places } = v.parse(File, page ?? await product.json<unknown>(name ?? ''));
    if (places === undefined) continue;
    return places.map(({ id, label, r, x, z, at }) => {
      const area = x !== undefined && z !== undefined ? { x, z } : at?.poi === 'world' ? { x: at.x, z: at.z } : null;
      return { id, area: area === null ? null : { id, label, r, ...area } };
    });
  }
  return [];
}

/** Positioned discoveries used for respawn; scene-relative discoveries remain in the admission allowlist. */
export async function serverPlaces(product: Pick<ShardFolder, 'hasFile' | 'json'> & Partial<Pick<ShardFolder, 'has' | 'section'>>): Promise<readonly PlaceArea[]> {
  return (await serverDiscoveries(product)).flatMap(row => row.area === null ? [] : [row.area]);
}
