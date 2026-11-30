/** Meta ZONE-SIZE-LIMITS ZL16 (J544, J549): the cook makes two desktop KTX2 of a ground set image (`/assets/<slug>/tex/<set>/
 * diffuse|nor_gl|arm.jpg`): its plain file, which a mesh's PBR material reads (`loadPBR`, `gpu()`), and its unflipped `#layer`
 * twin, which a texture array reads (`loadPBRArray`, `ktx2Layers`: the terrain's ground layers, a tree set's bark). Pine Hollow's
 * desktop whole set listed both for every set, 51 MB it never read: its bark sets are read only as layers, its cabin, door and
 * rock sets only plain.
 *
 * Which copy a zone reads is named in its discovery document: a set in `data.assets.groundLayers` or in a boot row's `terrain`
 * or `trees` list is read as a layer; a set named anywhere else (`data.assets.slabRock`, `data.trees.bark`, a `cabins` or
 * `props` row) is read plain. A copy no reference reads is left out of the sets; it stays published, so a reader the
 * document does not name still fetches it. A set the document never names keeps both.
 *
 * Pure: JSON in, a map out. */

/** Each set's reads, by set name (`pine_bark`); absent when the document never names it. */
export type TexSetReads = ReadonlyMap<string, {readonly plain: boolean; readonly layer: boolean}>;

const SET = /\/assets\/[a-z0-9-]+\/tex\/([a-z0-9_]+)(?:\/|$)/u;
const LAYER_PATH = /^\.data\.assets\.groundLayers\.|\.modes\.[a-z]+\.[a-z0-9]+\.(?:terrain|trees)\./u;
const LAYER_TARGET = /\.layer-[a-f0-9]{8}\.ktx2$/u;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export function texSetReads(discovery: unknown): TexSetReads {
  const names = new Set<string>();
  const collect = (value: unknown): void => {
    if (typeof value === 'string') { const match = SET.exec(value); if (match?.[1] !== undefined) names.add(match[1]); return; }
    if (isRecord(value)) for (const child of Object.values(value)) collect(child);
  };
  collect(discovery);
  const reads = new Map<string, {plain: boolean; layer: boolean}>();
  const walk = (value: unknown, path: string): void => {
    if (typeof value === 'string') {
      const set = SET.exec(value)?.[1] ?? (names.has(value) ? value : undefined);
      if (set === undefined) return;
      const row = reads.get(set) ?? {plain: false, layer: false};
      if (LAYER_PATH.test(path)) row.layer = true; else row.plain = true;
      reads.set(set, row);
      return;
    }
    if (!isRecord(value)) return;
    // The KTX2 table names every set's files by URL; it is the cook's own index, not a reader.
    for (const [key, child] of Object.entries(value)) if (!(path === '.native' && key === 'ktx2')) walk(child, `${path}.${key}`);
  };
  walk(discovery, '');
  return reads;
}

/** Whether a set lists `target`, one of the cooked files of mount `url`: a `#layer` twin only where the set is read as a layer,
 *  its plain file only where it is read plain; every other mount's targets as they are. */
export function listsTexTarget(reads: TexSetReads, url: string, target: string): boolean {
  const set = SET.exec(url)?.[1];
  const row = set === undefined ? undefined : reads.get(set);
  if (row === undefined) return true;
  return LAYER_TARGET.test(target) ? row.layer : row.plain;
}
