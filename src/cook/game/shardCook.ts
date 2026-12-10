/// <reference types="node" />
/** C1 (J28, J83, J84): `cook <shardfile> → <packs>`. A shard's half of the spawn download, from its tarball alone: no
 * bundle, no `src/shards`, no `public/`. The engine half (code, common files, boot tables) is per build and stays with
 * the app build, which calls this once per product and keeps today's grouping for what is left.
 *
 * What comes out: one manifest per tier and set (`entry`, what every player gets; `whole`, the level with its parts), the
 * q11 parts, and each mount at its public URL when it can't go in a part. Part bodies follow `placeByKey`, so a product's
 * sections and level files fall in the same parts whether one shard cooks or twenty-eight do (DL18). */
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {createHash} from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {mkdirSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {dirname, join} from 'node:path';
import {COOK_DATA_PATH, readCookData, type CookData, type CookMount} from '@wildshard/format/cookData';
import {requireCookPreparation} from '@wildshard/format/cookPreparation';
import {cookPreparedLine, judgeSidecar, sidecarRefusedLine, type CookSidecar} from './cookSidecar';
import {rendererRevision} from '../../scripts/renderer-revision.mjs';
import {assembleOutputShardfile, parseOutputIndex, type OutputIndex} from '@wildshard/format/outputIndex';
import {checkEngineFloor} from './engineFloor';
import {budgetTierLimits} from '@wildshard/format/budget-tiers';
import {SPAWN_PART_ALIGN, readSpawnManifest, type SpawnFile, type SpawnManifest, type SpawnPart} from '../../shared/game/shardfile/spawnManifest';
import type {Shardfile} from '@wildshard/format/shardSchema';
import {readTar} from '@wildshard/format/tar';
import {validationSourceBytes} from '@wildshard/format/validationReceipt';
import type {ServerPack, ServerPackPart} from '../../shared/game/shardfile/serverPack';
import { serverReadsFile } from '@wildshard/format/serverReads';
import {serverHashReads} from '../../shared/game/shardfile/serverSkinRigs';
import { entryReadSet } from '@wildshard/format/entryReadSet';
import { tierLibrarySteps } from '@wildshard/format/tierSelection';
import {phoneTier, splatPhoneTier, type Astc6Encode, type SplatPhoneLayer} from './tierTextures';
import {splatTerrainOf} from '@wildshard/format/splatTerrain';
import {tableTextureRefs} from '../../shared/game/shardfile/tableTextureRefs';
import {blobKtx2, blobTextureUses, compendiumImageRefs, type TextureBlob} from './blobKtx2';
import {skinLookTextureRefs} from '@wildshard/format/skinAssets';
import {wasmAstc6} from './astc6Wasm';
import {figureAtlasSources, desktopKtx2, heldMapRoles, atlasOnlyFiles} from './cookedKtx2';
import {wasmImageKtx2, type ImageKtx2Encode} from './imageKtx2Wasm';
import {cookedKtx2TableOf, EMPTY_COOKED_KTX2_TABLE, type CookedKtx2Table} from '../../shared/game/shardfile/cookedKtx2Table';
import {createPartEncoder, packable, writeSpawnParts, type CookedMember, type PartEncoder} from './spawnParts';
import {cookedMapPngs, type CookedMapOptions, type CookedMapStats, type MapDrawn} from './cookedMap';
import {cookedMapPath} from '../../shared/game/shardfile/cookedMapPath';
import {ENGINE_MUSIC_STYLE} from '@wildshard/engine/audio/bootAudio';
import {audioManifestRow, zoneScoreSet} from '@wildshard/engine/boot/zoneAssets';
import {listsTexTarget, texSetReads} from './texSetReads';

export type CookTier = 'phone' | 'desktop';
export type CookSet = 'entry' | 'whole';
export const COOK_TIERS: readonly CookTier[] = ['phone', 'desktop'];
export const COOK_SETS: readonly CookSet[] = ['entry', 'whole'];
/** The size a served file has on the wire; the cook has no opinion on how a host compresses a loose file. */
export type WireBytes = (url: string, bytes: Uint8Array, hash: string) => number;

/** Bytes a host serves as they are: small files and formats that are already compressed (J84). */
export const servedAsIs = (url: string, bytes: Uint8Array): boolean => bytes.length < 1024 || /\.(?:png|jpe?g|webp|avif|gif|ico|woff2?|ttf|mp4|webm|mp3|ogg|m4a|wav)$/iu.test(url);

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const CONTENT_NAMED = /\/[a-f0-9]{64}\.[a-z0-9]+$/u;
const NO_FILES: ReadonlySet<string> = new Set();

/** J262 (SP1a): which author preparation a cook goes by. `current`: recorded on this renderer fingerprint, the fast path.
 *  `stale`: recorded on another one and used as it is (fence, fence policy, recorded programs): a stale list costs link
 *  hitches after control, never a wrong frame, and nobody re-uploads. `none`: no author preparation (no preparation spec),
 *  or a capture-only open. SHARD-COMPAT PR4 (J487): preparation spec 4 names no renderer, so any engine that reads the spec
 *  takes it as `current`; only spec 3 still compares the renderer fingerprint. A cook preparation made for this renderer
 *  (SP1b2): `cook`, the author's was stale and a cook preparation sidecar recorded on this renderer stood in for it. */
export type PreparationState = 'current' | 'stale' | 'cook' | 'none';
/** The line every entry point prints for a cook that took the stale path, so `grep 'stale preparation'` finds them all. */
export const stalePreparationLine = (slug: string): string => `stale preparation: ${slug}`;

/** A shardfile opened from its tarball, every read checked against its index. */
export interface OpenShardfile {
  readonly preparationOnly?: boolean;
  readonly preparation: PreparationState;
  readonly slug: string;
  readonly index: OutputIndex;
  readonly source: Shardfile;
  readonly sections: ReadonlyMap<string, unknown>;
  readonly cook: CookData | undefined;
  readonly header: Uint8Array;
  readonly read: (path: string) => Uint8Array;
}

/** This engine's renderer fingerprint, once per process: hashing the client inputs costs a git listing. A host that can't
 *  compute it (no checkout, no stamp) cooks anyway; it just can't call any preparation `current`. */
let ownRenderer: string | null | undefined;
function engineRenderer(): string | null {
  if (ownRenderer === undefined) { try { ownRenderer = rendererRevision(); } catch { ownRenderer = null; } }
  return ownRenderer;
}

function parsedCook(bytes: Uint8Array, slug: string): CookData {
  try { return readCookData(JSON.parse(new TextDecoder().decode(bytes))); }
  catch (cause) { throw new Error(`Invalid cook preparation for ${slug}: run wildshard prepare <product-dir> --base <exact-preview-url>`, {cause}); }
}
export function openShardfile(tarball: Uint8Array, options: Readonly<{preparationOnly?: boolean; renderer?: string; shardVersion?: string; sidecar?: CookSidecar; warn?: (line: string) => void}> = {}): OpenShardfile {
  const files = new Map(readTar(tarball));
  const read = (path: string): Uint8Array => { const bytes = files.get(path); if (bytes === undefined) throw new Error(`No ${path} in the shardfile`); return bytes; };
  const raw: unknown = JSON.parse(new TextDecoder().decode(read('shard.json')));
  const index = parseOutputIndex(raw);
  checkEngineFloor(index);
  const sections = new Map<string, unknown>();
  for (const row of index.sections) {
    const bytes = read(row.path);
    if (bytes.length !== row.bytes || sha256(bytes) !== row.hash) throw new Error('Spawn section differs from index');
    sections.set(row.name, JSON.parse(new TextDecoder().decode(bytes)));
  }
  const cookBytes = index.cook === undefined ? undefined : files.get(COOK_DATA_PATH);
  if (index.cook !== undefined && cookBytes === undefined) throw new Error(`Missing cook preparation for ${index.identity.slug}: run wildshard prepare <product-dir> --base <exact-preview-url>`);
  if (cookBytes !== undefined && (cookBytes.length !== index.cook?.bytes || sha256(cookBytes) !== index.cook.hash)) {
    throw new Error(`Stale cook preparation bytes for ${index.identity.slug}: run wildshard prepare <product-dir> --base <exact-preview-url>`);
  }
  const authoredCook = cookBytes === undefined ? undefined : parsedCook(cookBytes, index.identity.slug);
  let cook = authoredCook;
  for (const mount of cook?.mounts ?? []) {
    const bytes = files.get(mount.path);
    if (bytes === undefined || bytes.length !== mount.bytes || sha256(bytes) !== mount.hash) throw new Error(`Stale cook preparation mount ${mount.url}: run wildshard prepare <product-dir> --base <exact-preview-url>`);
  }
  let preparation: PreparationState = 'none';
  if (options.preparationOnly !== true) {
    // Checked whole against its own stored renderer and inputs: corrupt or forged preparation still refuses here.
    requireCookPreparation(index, cook, sha256);
    // J262: a renderer move no longer refuses. The cook goes by the author's lists and says so (SP1a).
    if (cook?.version === 3) preparation = cook.renderer === (options.renderer ?? engineRenderer()) ? 'current' : 'stale';
    if (cook?.version === 4) preparation = 'current';
    if (preparation === 'stale' && cook !== undefined && options.sidecar !== undefined) {
      const outcome = judgeSidecar(options.sidecar, cook, options.renderer ?? engineRenderer(), {index, read: path => files.get(path), hash: sha256});
      if (outcome.kind === 'hit') {
        for (const [path, bytes] of outcome.mounts) files.set(path, bytes);
        cook = outcome.cook; preparation = 'cook';
      } else options.warn?.(sidecarRefusedLine(index.identity.slug, outcome));
    }
  }
  // Transport metadata is fixed before the client lists and the server packs hash the header.
  if (options.shardVersion !== undefined) {
    const bytes = validationSourceBytes({...authoredCook ?? {version: 1, mounts: []}, shardVersion: options.shardVersion});
    files.set(COOK_DATA_PATH, bytes);
    const descriptor = {path: COOK_DATA_PATH, hash: sha256(bytes), bytes: bytes.length};
    if (typeof raw !== 'object' || raw === null) throw new Error('Invalid cooked header');
    files.set('shard.json', validationSourceBytes({...raw, cook: descriptor}));
  }
  return {slug: index.identity.slug, index, source: assembleOutputShardfile(raw, sections), sections, cook, header: read('shard.json'), read, preparationOnly: options.preparationOnly === true, preparation};
}

/** Each string's first place in the sections (`world/scenes:libraries.24.tiles.0.files.3.file`), in section order: a
 * blob with no name keeps its part by where a section names it, so an edit that renames it stays put (DL18). */
function namedPlaces(sections: ReadonlyMap<string, unknown>): ReadonlyMap<string, string> {
  const named = new Map<string, string>();
  const walk = (value: unknown, at: string): void => {
    if (typeof value === 'string') { if (!named.has(value)) named.set(value, at); return; }
    if (Array.isArray(value)) { value.forEach((item: unknown, row) => { walk(item, `${at}.${row}`); }); return; }
    if (typeof value === 'object' && value !== null) for (const [key, item] of Object.entries(value)) walk(item, `${at}.${key}`);
  };
  for (const [name, value] of sections) walk(value, `${name}:`);
  return named;
}

/** The mounts a boot's download can list. A shard's recorded programs (`/programs/<slug>.json`) ride in the tarball too, but
 *  a page reads them by their own fetch, so no manifest or part holds them and the cook writes them at their URL. */
const downloaded = (shard: OpenShardfile): readonly CookMount[] => (shard.cook?.mounts ?? []).filter(row => row.url.startsWith('/assets/'));

/** D5: a stale hint costs seconds; it never refuses a cook. A prepared cook (version 2 and up) records its fence as the
 *  content hashes a cold boot read before control; this shard's mounts with those hashes are the fence. FORMAT-PRUNE FP23:
 *  version 1's identity fence (resolved against the sections) is gone: no kept original carries one, and version 1 now
 *  means an unprepared build, which records no fence. */
function fenceHints(shard: OpenShardfile): {readonly hashes: ReadonlySet<string>; readonly mounts: readonly string[]} {
  const reads = shard.cook?.fence;
  if (shard.preparationOnly === true || reads === undefined || shard.cook?.version === 1) return {hashes: new Set(), mounts: []};
  const hashes = new Set(reads);
  return {hashes, mounts: downloaded(shard).filter(row => hashes.has(row.hash)).map(row => row.url)};
}

/** The image URLs a glTF document names (`images[].uri`, resolved against its own URL; never a `data:` URI). */
export function gltfImageUrls(url: string, bytes: Uint8Array): readonly string[] {
  try {
    const document: unknown = JSON.parse(new TextDecoder().decode(glbJson(bytes) ?? bytes));
    const images = typeof document === 'object' && document !== null && Array.isArray(Reflect.get(document, 'images')) ? Reflect.get(document, 'images') as unknown[] : [];
    return images.flatMap(image => {
      const uri: unknown = typeof image === 'object' && image !== null ? Reflect.get(image, 'uri') : undefined;
      return typeof uri !== 'string' || uri.startsWith('data:') ? [] : [decodeURI(new URL(uri, `https://cook.invalid${url}`).pathname)];
    });
  } catch { return []; }
}

/** A file's bytes, or undefined when the shardfile does not hold it (a preparation-only corpus indexes more than it carries). */
function heldBytes(shard: OpenShardfile, path: string): Uint8Array | undefined {
  try { return shard.read(path); } catch { return undefined; }
}

/** A binary glTF's JSON chunk, or undefined for any other bytes (a `.gltf` document is its JSON already). */
function glbJson(bytes: Uint8Array): Uint8Array | undefined {
  if (bytes.length < 20) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67 || view.getUint32(16, true) !== 0x4e4f534a) return undefined;
  const length = view.getUint32(12, true);
  return 20 + length > bytes.length ? undefined : bytes.subarray(20, 20 + length);
}

/** SF4: a zone's own far view (`/assets/<slug>/baked/far.json`, `far.glb`, `far-impostor.png`), which the grid's far ring reads. */
export const ownFarView = (url: string, slug: string): boolean => url.startsWith(`/assets/${slug.replace(/^_/u, '')}/baked/far`) && /\/baked\/far(?:-impostor)?\.(?:json|glb|png)$/u.test(url);
/** SF11: a zone's own sound-effect set folders (`/assets/<slug>/sfx/<set>/`, each beside its `sfx.json`). With no pin
 *  copying them under public/, the boot reads a set's manifest and default variants from the zone's own mounts only, so
 *  a fence shard's phone whole set carries each folder as it carries an own score (one zone's 16 variants). */
export const ownSfxDirs = (urls: readonly string[], slug: string): readonly string[] => urls.flatMap(url => {
  const row = audioManifestRow(url);
  return row?.kind === 'sfx' && row.dir?.startsWith(`/assets/${slug.replace(/^_/u, '')}/sfx/`) === true ? [row.dir] : [];
});

/** A mount's tier by its name: `.desktop`, `.phone` and a shard's `astc6/` overlay say so, and a file with a `.phone` sibling is the desktop's. */
/** Which tiers carry a mount. SF7j (J525): a phone keeps a shard's original even beside a hand-made `.phone` copy. The client
 *  never names a shard's copy (`phoneUrl` knows the engine's own files only), so a phone set holding one zone's `scroll.phone.png`
 *  in place of `scroll.png` answered the page's `scroll.png` with two 404s and an abort. The copy still rides on the phone,
 *  where its KTX2 row is keyed by both names (SF5d); the cook makes the tier forms, so a hand-made copy is legacy. */
function mountTiers(): (url: string, tier: CookTier) => boolean {
  return (url, tier) => {
    if (/\.phone[.-]|\/astc6\//u.test(url)) return tier === 'phone';
    if (/\.desktop[.-]/u.test(url)) return tier === 'desktop';
    return true;
  };
}

export interface ShardHalf {
  readonly shard: OpenShardfile;
  /** The header row, kept loose: it carries the build's validator stamp, so it changes every build (DL18). */
  readonly header: SpawnFile;
  /** The product's rows of one manifest, in manifest order. */
  readonly folderRows: (tier: CookTier, set: CookSet) => readonly SpawnFile[];
  /** The mounts of one manifest. */
  readonly mountRows: (tier: CookTier, set: CookSet) => readonly SpawnFile[];
  /** Any mount the cook publishes, by its page URL, listed or not: a desktop set lists a cooked image mount's KTX2 alone
   *  (ZL14), yet a zone's boot inventory still names the mount itself. */
  readonly publishedMount: (url: string) => SpawnFile | undefined;
  readonly read: (url: string) => Uint8Array;
  /** S12d: the phone tier's own files (`phoneTier`), each at its content-named URL; none with the tiers off. */
  readonly tierFiles: readonly SpawnFile[];
  /** The discovery document as this cook serves it (the phone tier's table when the tiers are on), and its row. */
  readonly discovery: {readonly row: SpawnFile; readonly bytes: Uint8Array} | undefined;
  readonly stableKey: (url: string) => string | undefined;
  /** A mount's bytes as this cook serves it: the discovery document carries the phone tier's table (S12b). */
  readonly mountBytes: (row: CookMount) => Uint8Array;
  /** SF15: the KTX2 table this cook serves, as the cooked index carries it (`cookedKtx2Table.ts`). */
  readonly ktx2Table: CookedKtx2Table;
  /** The mounts a set may name by a cooked form alone: a mount with the cook's KTX2 (ZL14: an image, or a GLB holding
   *  images), or a phone target the phone tier cooked its own file of (S12d). A page that reads images (a GPU the KTX2
   *  probe vetoed) reads each one as itself, at its URL (`looseMount`). */
  readonly imageForms: ReadonlySet<string>;
}

/** DL14: whether a build writes `url`, one of a product's mounts, loose at its URL: what no part may hold, and a mount a
 *  set may name by a cooked form alone (`imageForms`), which a page that reads images fetches as itself. QA 12-06 row 1:
 *  one zone's sets named its crowd rig `sheep.phone.rigged.glb` by its `.t512-` KTX2 GLB alone, and a phone whose GPU
 *  vetoed KTX2 died on "Crowd rig failed" when the raw rig 404ed. */
export function looseMount(url: string, half: Pick<ShardHalf, 'imageForms'>): boolean {
  return !(packable(url) && url.startsWith('/assets/')) || half.imageForms.has(url);
}

/** S12b: what the cook does with a shard's textures per tier. `phone`: give each phone row of the KTX2 table its own
 *  trimmed file (`phoneTier`), listed in the phone manifests in place of the file it stands in for. Off by default until
 *  the cook's own 6×6 encode (S12c) can replace the hand-made sets. `encode` (S12c): cook each phone row from its desktop
 *  master as ASTC 6×6 (`basisuAstc6`), what the phone reads once the hand-made sets are gone. */
export interface CookTiers {readonly phone?: boolean; readonly encode?: Astc6Encode
  /** SF15 (J525): encode every JPG and PNG mount as a desktop UASTC KTX2 (`desktopKtx2`), named in the table; the phone's
   *  6x6 files are then cooked from those. */
  readonly images?: ImageKtx2Encode
  /** S12d: run the encodes a cook will ask for on worker threads first (`wasmAstc6`'s `record` and `flush`; SF15's
   *  `images`, run before them, as the phone's encodes read their output). */
  readonly prepare?: {readonly record: Astc6Encode; readonly flush: () => Promise<void>; readonly images?: {readonly record: ImageKtx2Encode; readonly flush: () => Promise<void>}}}

/** S12d: the phone tier is on by default, 6×6 by basisu's WebAssembly build: no child process, nothing to install, so
 *  the box's cook job and CI's bake cook what `cook --phone-astc6` did. `cacheDir` keeps encodes between cooks; a cook
 *  job passes none (its files can't be relied on by the next job). */
export async function defaultCookTiers(cacheDir?: string): Promise<CookTiers> {
  const lanes = process.env['COOK_CPU_SLOTS'] === undefined ? undefined : Math.max(1, Number(process.env['COOK_CPU_SLOTS']) - 1);
  const options = {...(cacheDir === undefined ? {} : {cacheDir}), ...(lanes === undefined || !Number.isSafeInteger(lanes) ? {} : {lanes})};
  const [astc6, images] = await Promise.all([wasmAstc6(options), wasmImageKtx2(options)]);
  return {phone: true, encode: astc6.encode, images: images.encode, prepare: {record: astc6.record, flush: astc6.flush, images}};
}

/** `shardHalf` with its encodes run in parallel first, when the tiers can. */
export async function preparedShardHalf(shard: OpenShardfile, wireBytes: WireBytes, folder: string, tiers: CookTiers): Promise<ShardHalf> {
  // SF15: the images first, as the phone's 6x6 encodes read the desktop files they make.
  if (tiers.images !== undefined && tiers.prepare?.images !== undefined) {
    shardHalf(shard, () => 0, folder, {images: tiers.prepare.images.record});
    await tiers.prepare.images.flush();
  }
  if (tiers.phone === true && tiers.prepare !== undefined) {
    // Only the encodes' inputs matter here: no file of this pass is sized or kept.
    shardHalf(shard, () => 0, folder, {phone: true, encode: tiers.prepare.record, ...(tiers.images === undefined ? {} : {images: tiers.images})});
    await tiers.prepare.flush();
  }
  return shardHalf(shard, wireBytes, folder, tiers);
}

/** The shard half of every manifest: what the app build's `write` and the standalone cook share. `folder` is where the
 *  product is served; a catalogue names it by slug, and a `_` prototype's folder (`_proto`) differs from its slug (`proto`). */
export function shardHalf(shard: OpenShardfile, wireBytes: WireBytes, folder: string = shard.slug, tiers: CookTiers = {}): ShardHalf {
  const prefix = `/shardfiles/${folder}/`, {index, source, sections} = shard, named = namedPlaces(sections);
  // D5-4: a preparation-only preview lists the default set alone (no stored fence), so `wildshard prepare` sees the boot's
  // own reads beyond it. Listing the whole level there made every recorded fence the whole level (one zone, a second zone).
  // SF5d: an unprepared build (cook data version 1) records no fence (FP23), so a `fence` pack set there would leave the
  // phone's whole set without the level's mounts: one zone 0.0.18's phone asked code-parts and the navmesh from the page.
  const fence = fenceHints(shard), fenceSet = shard.preparationOnly === true || (shard.cook?.packs === 'fence' && shard.cook.version !== 1);
  // S3: a shard's `fence` set is a phone's recorded reads, so a desktop always lists its whole level.
  const wholeSet = (tier: CookTier, set: CookSet): boolean => set === 'whole' && (!fenceSet || tier === 'desktop');
  const sources = new Map<string, () => Uint8Array>(), stableKeys = new Map<string, string>(), rows = new Map<string, SpawnFile>();
  const folderFile = (path: string, bytes: number, hash: string, name?: string): SpawnFile => {
    const url = CONTENT_NAMED.test(path) ? `${prefix}${path}` : `${prefix}${path}?v=${hash.slice(0, 8)}`;
    const kept = rows.get(url); if (kept !== undefined) return kept;
    const body = shard.read(path);
    if (body.length !== bytes || sha256(body) !== hash) throw new Error('Spawn file differs from index');
    sources.set(url, () => shard.read(path));
    // DL18: an unnamed blob keeps its place by where a section names it (its rewritten version takes the same key).
    const at = name ?? named.get(hash) ?? named.get(path);
    if (at !== undefined) stableKeys.set(url, `${prefix}${at}`);
    const row = {url, bytes, hash, wireBytes: wireBytes(path, body, hash)}; rows.set(url, row); return row;
  };
  const headerHash = sha256(shard.header), headerURL = `${prefix}shard.json?v=${headerHash.slice(0, 8)}`;
  sources.set(headerURL, () => shard.header);
  const header = {url: headerURL, bytes: shard.header.length, hash: headerHash, wireBytes: wireBytes(`${prefix}shard.json`, shard.header, headerHash)};
  // C3: a page reads this before it knows the product, and a cold offline entry reads it too.
  const document = shard.cook?.mounts.find(row => row.url === `${prefix}discovery.json`), mounts = downloaded(shard);
  // S12b: the phone tier's files, made from the KTX2 table's own targets; the discovery document names them.
  const onTier = mountTiers(), mountByURL = new Map(mounts.map(row => [row.url, row])), mountOf = (url: string): Uint8Array | undefined => { const row = mountByURL.get(url); return row === undefined ? undefined : shard.read(row.path); };
  const mountUrls = new Set(mounts.map(row => row.url));
  // PLAY-IN-30S TP11: and a product glTF does too, by an absolute URI (one zone's cabin-materials crate, barrel, bucket and
  // hatchet name their 1k JPG mounts): a phone that listed none of them read 2.2 MB past its download, on every visit
  // (only a shard with image mounts can name one; a preparation-only corpus indexes blobs its tarball does not hold)
  const imageMounts = mounts.some(row => /\.(?:jpe?g|png|webp)$/iu.test(row.url));
  const blobTextures = new Map(!imageMounts ? [] : shard.index.files.filter(row => row.kind === 'glb' || row.kind === 'bin').flatMap(row => {
    const bytes = heldBytes(shard, row.path), uris = bytes === undefined ? [] : gltfImageUrls(`${prefix}${row.path}`, bytes).filter(url => mountUrls.has(url));
    return uris.length === 0 ? [] : [[row.hash, uris] as const];
  }));
  // PLAY-IN-30S TP17 (D1, Jake: "Swap"): a phone's glTF loaders read those images as their phone KTX2 (`gltfKtx2Key`)
  const blobImages = new Set([...blobTextures.values()].flat());
  // SF15: the cook's desktop KTX2 of each image mount, named in the table; a mount row may keep its image (`keepImage`).
  // SF7h: a held rig map is encoded as its held document says (data or normal, unflipped), not by its URL.
  const held = tiers.images !== undefined && document !== undefined ? heldMapRoles(shard.index, path => shard.read(path)) : new Map<string, never>();
  // Meta ZONE-SIZE-LIMITS ZL20: a figure atlas's source GLBs are read in image form, so they get no KTX2 copy and stay listed
  const atlasSources = tiers.images !== undefined && document !== undefined ? figureAtlasSources(shard.index, path => shard.read(path)) : new Set<string>();
  const images = tiers.images !== undefined && document !== undefined ? desktopKtx2(shard.read(document.path), mounts.map(row => {
    const heldMapRole = held.get(row.url);
    return {url: row.url, read: () => shard.read(row.path), ...(Reflect.get(row, 'keepImage') === true ? {keepImage: true} : {}), ...(heldMapRole === undefined ? {} : {heldMapRole}),
      ...(blobImages.has(row.url) ? {gltfKtx2: true} : {})};
  }).filter(row => !atlasSources.has(row.url)), tiers.images) : undefined;
  // SF16: the cook's KTX2 of each image blob a texture rule names (material maps, prop slots, splat layers), named in the table.
  const imageBytes = images?.discovery ?? (document === undefined ? undefined : shard.read(document.path));
  const textured = tiers.images !== undefined && imageBytes !== undefined ? textureBlobs(shard, prefix) : [];
  const blobs = tiers.images !== undefined && imageBytes !== undefined ? blobKtx2(imageBytes, folder, textured, tiers.images) : undefined;
  // Meta ZONE-SIZE-LIMITS ZL24: a splat ground's layer blobs, which the desktop samples as their `#layer` KTX2 alone
  const layerBlobs = new Set(textured.filter(blob => blob.use.layer).map(blob => blob.hash));
  const cooked = new Map([...images?.files ?? [], ...blobs?.files.values() ?? [], ...blobs?.desktopFiles.values() ?? []].map(file => [file.url, file.bytes]));
  const ownBytes = blobs?.discovery ?? imageBytes;
  const phone = tiers.phone === true && ownBytes !== undefined ? phoneTier(ownBytes, url => cooked.get(url) ?? mountOf(url), undefined, tiers.encode) : undefined;
  const tieredBytes = phone?.discovery ?? ownBytes;
  // the images each `.gltf` mount names by URI: its loader fetches them as they are, never through the KTX2 table
  const gltfTextures = new Map(mounts.filter(row => row.url.endsWith('.gltf')).map(row => [row.url, gltfImageUrls(row.url, shard.read(row.path)).filter(url => mountUrls.has(url))] as const));
  const gltfImages = new Set([...gltfTextures.values(), ...blobTextures.values()].flat());
  // TP17: each glTF image's phone copy (`.phone.webp`), which no phone reads in its place: the image's own row lists what is read
  const gltfCopies = new Map<string, string>();
  for (const url of gltfImages) {
    const stem = url.slice(0, url.lastIndexOf('.'));
    for (const other of mountUrls) if (other !== url && /[.-]phone\.[a-z0-9]+$/iu.test(other) && (other.startsWith(`${stem}.phone.`) || other.startsWith(`${stem}-phone.`))) gltfCopies.set(other, url);
  }
  const copyOf = new Map([...gltfCopies].map(([copy, url]) => [url, copy] as const));
  /** TP17: the phone files a product GLB's image is read as (its `#gltf` row's target, cooked under its served copy) */
  const gltfKtx2Targets = (url: string): readonly string[] => blobImages.has(url) ? images?.phoneTargets.get(copyOf.get(url) ?? url) ?? [] : [];
  // S12f2b1: a splat ground's own phone layers (product blobs) get 6×6 files too, named in the same table
  const layers = tiers.phone === true && tiers.encode !== undefined && tieredBytes !== undefined ? splatPhoneTier(tieredBytes, folder, splatPhoneLayers(shard, prefix), tiers.encode) : undefined;
  const documentBytes = layers?.discovery ?? tieredBytes;
  const discovery: readonly SpawnFile[] = document === undefined || documentBytes === undefined ? [] : [(() => {
    const hash = images === undefined && blobs === undefined && phone === undefined && layers === undefined ? document.hash : sha256(documentBytes);
    return {url: `${document.url}?v=${hash.slice(0, 8)}`, bytes: documentBytes.length, hash, wireBytes: wireBytes(document.url, documentBytes, hash)};
  })()];
  for (const row of discovery) if (documentBytes !== undefined) sources.set(row.url, () => documentBytes);
  const mountRow = new Map(mounts.map(row => {
    const url = CONTENT_NAMED.test(row.url) || /-[a-f0-9]{8}\.[a-z0-9]+$/u.test(row.url) ? row.url : `${row.url}?v=${row.hash.slice(0, 8)}`;
    sources.set(url, () => shard.read(row.path));
    return [row.url, () => ({url, bytes: row.bytes, hash: row.hash, wireBytes: wireBytes(row.url, shard.read(row.path), row.hash)})] as const;
  }));
  const tierRows = new Map([...phone?.files ?? []].map(([from, files]) => [from, files.map(file => {
    const hash = sha256(file.bytes);
    sources.set(file.url, () => file.bytes);
    return {url: file.url, bytes: file.bytes.length, hash, wireBytes: wireBytes(file.url, file.bytes, hash)};
  })]));
  // S12f2b1: the phone lists each cooked layer as a mount (the page reads it by URL) and never its blob
  const layerRows = new Map([...layers?.files ?? []].map(([hash, file]) => {
    const sum = sha256(file.bytes);
    sources.set(file.url, () => file.bytes);
    return [hash, {url: file.url, bytes: file.bytes.length, hash: sum, wireBytes: wireBytes(file.url, file.bytes, sum)}] as const;
  }));
  // SF15: the cook's desktop files; a phone reads one only where the phone tier made no 6x6 file of it.
  const cookedRows = new Map([...cooked].map(([url, bytes]) => {
    const hash = sha256(bytes);
    sources.set(url, () => bytes);
    return [url, {url, bytes: bytes.length, hash, wireBytes: wireBytes(url, bytes, hash)}] as const;
  }));
  // Meta ZONE-SIZE-LIMITS ZL16: which copy of each ground set image the zone reads, a `#layer` twin or the plain file (`texSetReads`).
  const setReads = texSetReads(document === undefined ? undefined : JSON.parse(new TextDecoder().decode(shard.read(document.path))));
  /** A phone list names each trimmed target's phone files in its place, and the target too while a kept row still reads it. SF15:
   *  an image mount brings its cooked files, the desktop's KTX2 on the desktop and the phone's 6x6 files on the phone. */
  const tiered = (tier: CookTier, url: string): readonly string[] => {
    if (tier === 'desktop') {
      // Meta ZONE-SIZE-LIMITS ZL14 (J547): a desktop samples a cooked image mount's KTX2 too (texMode `ktx2` once its zone has a
      // KTX2 set), so its sets list the KTX2 alone, as a phone's do: one zone's desktop whole set carried 53.8 MB of `tex/` JPGs beside
      // their KTX2. The image stays published as a mount, so a GPU that can't sample KTX2 still reads it, and a raw reader keeps it.
      // ZL24: a glTF's loader fetches the images it names raw, so their KTX2 is never read (one zone's cabin props, 3.3 MB)
      const targets = gltfImages.has(url) && !ownFarView(url, shard.slug) ? [] : (images?.desktopTargets.get(url) ?? []).filter(target => listsTexTarget(setReads, url, target));
      const cookedOnly = targets.length > 0 && !ownFarView(url, shard.slug) && !gltfImages.has(url);
      return [...(cookedOnly ? [] : [url]), ...targets.map(target => `cooked:${target}`)];
    }
    // TP17 (meta PLAY-IN-30S D1): a phone's glTF loaders read a product GLB's image as its phone KTX2 (the 1k JPGs of one zone's crate, barrel,
    // bucket and hatchet, 2.2 MB, leave the phone set), and no phone reads a glTF image's phone copy (the fire pit's
    // `.phone.webp` brought its unread 512 KTX2)
    if (gltfCopies.has(url)) return [];
    const swapped = gltfKtx2Targets(url);
    if (swapped.length > 0) return swapped.map(target => (tierRows.has(target) ? `tier:${target}` : `cooked:${target}`));
    // a phone samples a cooked image mount's KTX2 and never fetches its source (the load estimate charges it so too, SF25),
    // but two readers fetch the image raw: the grid's far ring (session.ts decodes far-impostor.png) and a glTF's loader
    const cookedOnly = (images?.phoneTargets.get(url)?.length ?? 0) > 0 && !ownFarView(url, shard.slug) && !gltfImages.has(url);
    const rawRead = phone?.kept.has(url) === true || gltfImages.has(url);
    const own = !tierRows.has(url) ? (cookedOnly ? [] : [url]) : rawRead ? [url, `tier:${url}`] : [`tier:${url}`];
    const phoneTargets = gltfImages.has(url) && !ownFarView(url, shard.slug) ? [] : images?.phoneTargets.get(url) ?? [];
    return [...own, ...phoneTargets.filter(target => listsTexTarget(setReads, url, target)).map(target => (tierRows.has(target) ? `tier:${target}` : `cooked:${target}`))];
  };
  /** SF16: the cooked files of the texture blobs a set reads (every one for a whole set): the desktop's KTX2, or the phone's 6x6. */
  const blobRows = (tier: CookTier, hashes: ReadonlySet<string> | undefined): SpawnFile[] => {
    const out: SpawnFile[] = [];
    for (const [hash, file] of blobs?.files ?? []) {
      if (hashes !== undefined && !hashes.has(hash)) continue;
      // Meta ZONE-SIZE-LIMITS D2 (ZL21): the desktop lists its ETC1S file; the phone its 6x6 copies of the UASTC one
      const cookedRow = cookedRows.get(tier === 'desktop' ? (blobs?.desktopFiles.get(hash) ?? file).url : file.url);
      if (tier === 'phone' && tierRows.has(file.url)) {
        out.push(...tierRows.get(file.url) ?? []);
        if (phone?.kept.has(file.url) === true && cookedRow !== undefined) out.push(cookedRow);
      } else if (cookedRow !== undefined) out.push(cookedRow);
    }
    return out;
  };
  // SF28: a phone that loads KTX2 reads a material's image as the cook's KTX2 of it (`standInRead.ts`), so its lists name
  // the KTX2 (`blobRows`) and never the image (one zone 30 images, 7.5 MB; a second zone 19, 9.5 MB). A named image stays listed: a
  // reader that names it decodes it raw (one zone's horse atlas is a skin's map and a posed specimen's atlas)
  // Meta ZONE-SIZE-LIMITS ZL23: and a specimen atlas no other row names, which reads its KTX2 by hash (one zone's desktop listed 29
  // atlas PNGs, 36.7 MB, beside their KTX2)
  const atlasOnly = blobs === undefined ? new Set<string>() : atlasOnlyFiles(shard.index, path => shard.read(path));
  const standInsOf = (tier: CookTier): ReadonlySet<string> => {
    const tableRefs = tableTextureRefs(shard.source, tier);
    return new Set(shard.index.files.filter(row => blobs?.files.has(row.hash) === true
      && ((row.name === undefined && tableRefs.has(row.hash)) || (row.name !== undefined && atlasOnly.has(row.name))
        || (tier === 'desktop' && layerBlobs.has(row.hash)))).map(row => row.hash));
  };
  // Meta ZONE-SIZE-LIMITS ZL21: a desktop that loads KTX2 reads them the same way, and listed every one of them beside its KTX2
  // (one zone 114 images, 28.7 MB asked raw in a local desktop boot); a desktop the probe sends to images reads the published image
  const phoneStandIns = standInsOf('phone'), desktopStandIns = standInsOf('desktop');
  // PLAY-IN-30S TP15: an entry or fence set (`entryReadSet` not whole) follows each recorded file's dependencies with no
  // tier check, so one zone's phone, which reads its looks' desktop skin and variant table JSON, listed the desktop GLBs and
  // 1024 maps under them (19.7 MB) beside the phone skins it draws. Those sets drop what tier selection says this tier
  // never fetches (`tierLibrarySteps`: the other tier's skins, horizons, scene models and texture variants), as a whole
  // set does; a file the fence recorded itself is a fact and stays (DL22).
  const offTiers = new Map<CookTier, ReadonlySet<string>>();
  const otherTierFiles = (tier: CookTier, set: CookSet): ReadonlySet<string> => {
    if (wholeSet(tier, set)) return NO_FILES;
    const known = offTiers.get(tier); if (known !== undefined) return known;
    const steps = tierLibrarySteps(source, tier, {index, sections});
    let step = steps.next(); while (step.done !== true) step = steps.next();
    const off = new Set([...step.value].filter(hash => !fence.hashes.has(hash))); offTiers.set(tier, off);
    return off;
  };
  // PLAY-IN-30S TP16: a shard that declares L1 props tiles draws every one of them before entry (`wholeRefinementCover`:
  // "every parent precedes entry"), so a set that is not whole carries them and what they need. One zone's fence predates
  // that read: a phone fetched its 16 LOD 1 props tiles (0.99 MB) one by one in world assembly, past its download.
  // A shard whose ring is 'cell' draws every fine tile in full and never retires one (`ringRadius`), so a phone reads all of
  // its LOD 0 tiles: the spawn's ring before PLAY (17 of one zone's, 0.25 MB, fetched one by one past the download) and the
  // rest just after. Its sets carry every one, so the download holds them and nothing streams in after PLAY (J546).
  const coverTiles: string[] = [];
  for (const tile of source.props?.tiles ?? []) if (tile.lod === 1 || source.ring === 'cell') coverTiles.push(tile.file, ...tile.additionalFiles ?? []);
  if (source.ring === 'cell') for (const tile of source.tiles) coverTiles.push(...tile.files.map(ref => ref.replace(/^commons:/u, '')));
  const coverClosure = coverTiles.length === 0 ? NO_FILES : (() => {
    const deps = new Map(source.files.map(file => [file.hash, file.dependencies])), out = new Set<string>(), pending = [...coverTiles];
    for (let hash = pending.pop(); hash !== undefined; hash = pending.pop()) if (!out.has(hash)) { out.add(hash); pending.push(...deps.get(hash) ?? []); }
    return out;
  })();
  const coverFiles = (tier: CookTier, set: CookSet): ReadonlySet<string> => wholeSet(tier, set) ? NO_FILES : coverClosure;
  const ktx2Table = documentBytes === undefined ? EMPTY_COOKED_KTX2_TABLE : cookedKtx2TableOf(JSON.parse(new TextDecoder().decode(documentBytes)));
  const imageForms = new Set([...images?.desktopTargets.keys() ?? [], ...images?.phoneTargets.keys() ?? [], ...tierRows.keys()].filter(url => mountUrls.has(url)));
  return {shard, header, ktx2Table, imageForms, tierFiles: [...cookedRows.values(), ...[...tierRows.values()].flat(), ...layerRows.values()], discovery: discovery[0] === undefined || documentBytes === undefined ? undefined : {row: discovery[0], bytes: documentBytes},
    read: url => { const read = sources.get(url); if (read === undefined) throw new Error(`Spawn file has no source: ${url}`); return read(); },
    stableKey: url => stableKeys.get(url),
    publishedMount: url => mountRow.get(url)?.(),
    mountBytes: row => (row.url === document?.url && documentBytes !== undefined ? documentBytes : shard.read(row.path)),
    folderRows: (tier, set) => {
      const selected: SpawnFile[] = [header, ...discovery];
      const offTier = otherTierFiles(tier, set);
      for (const row of index.sections) selected.push(folderFile(row.path, row.bytes, row.hash, `section:${row.name}`));
      for (const row of index.schemas ?? []) selected.push(folderFile(row.path, row.bytes, row.hash, `schema:${row.path}`));
      const wanted = entryReadSet(source, tier, index, sections, wholeSet(tier, set), fence.hashes), cover = coverFiles(tier, set);
      for (const row of index.files) if ((wanted.has(row.hash) || cover.has(row.hash) || row.name?.startsWith('ui/images/card-') === true) && !offTier.has(row.hash) && (tier !== 'phone' || (!layerRows.has(row.hash) && !phoneStandIns.has(row.hash))) && (tier !== 'desktop' || !desktopStandIns.has(row.hash))) selected.push(folderFile(row.path, row.compressed, row.hash, row.name));
      return selected;
    },
    mountRows: (tier, set) => {
      // SF4: a fence shard's phone whole set also carries its own far view, which the grid reads outside any fence (the
      // preparation records the client flow): without it a cooked one zone's phone read the page's engine-wide copy.
      const music = source.audio.music;
      // SF23: and a slots score's own sets (`sets: { <slot>: '<slug>' }`): the night or race slot plays outside the fence.
      // a set's folder is named for its zone, so the slug filter below drops another zone's set
      const ownSets = Object.values(music?.sets ?? {}).flatMap(name => zoneScoreSet(name, ENGINE_MUSIC_STYLE)?.dir ?? []);
      const scoreDirs = [...(music?.catalogue?.mode === 'bank' && music.source ? [music.source.dir] : []), ...ownSets]
        .filter(dir => dir.startsWith(`/assets/${shard.slug}/music/`));
      // Muted author preparation can read the score manifest without playing its recordings.
      const ownScore = (url: string): boolean => scoreDirs.some(dir => url.startsWith(dir));
      const sfxDirs = ownSfxDirs(mounts.map(row => row.url), shard.slug), ownSfx = (url: string): boolean => sfxDirs.some(dir => url.startsWith(dir));
      // SF11: and every phone-only mount past its fence (one zone's `baked/rain.phone.bin`, its props' `.phone.glb` LODs): no desktop
      // set carries a phone-only file and no pin copies it under public/ any more, so outside this set no phone could read it.
      const phoneOnly = (url: string): boolean => onTier(url, 'phone') && !onTier(url, 'desktop');
      const picked = wholeSet(tier, set) ? mounts.map(row => row.url).filter(url => onTier(url, tier))
        : set === 'whole' ? [...new Set([...fence.mounts, ...mounts.map(row => row.url).filter(url => (ownFarView(url, shard.slug) || ownScore(url) || ownSfx(url) || phoneOnly(url)) && onTier(url, tier))])] : fence.mounts;
      // a listed glTF brings the images it names: a fence that recorded the document alone left its loader fetching them
      // from the page (one zone's props, 15 textures in a WebKit phone boot)
      // and a listed product glTF the images it names (TP11)
      const products = blobTextures.size === 0 ? new Set<string>() : entryReadSet(source, tier, index, sections, wholeSet(tier, set), fence.hashes);
      const urls = [...new Set([...picked, ...picked.flatMap(url => gltfTextures.get(url) ?? []), ...[...blobTextures].flatMap(([hash, uris]) => products.has(hash) ? uris : [])])];
      // A phone file whose target no phone list names (a fence shard's file read past its fence) rides in the phone's whole
      // set: no other tier's part holds it, and it costs less than the target a phone read from a desktop part before.
      const textures = blobRows(tier, wholeSet(tier, set) ? undefined : fence.hashes);
      const listed = new Set([...urls, ...urls.flatMap(url => images?.phoneTargets.get(url) ?? [])]);
      // A texture blob already selected for the phone may also appear in those tier fallbacks.
      const listedTextures = new Set(textures.map(row => row.url));
      const unlisted = tier === 'phone' && set === 'whole' ? [...tierRows].flatMap(([url, files]) =>
        listed.has(url) ? [] : files.filter(row => !listedTextures.has(row.url))) : [];
      const selected = [...urls.flatMap(url => tiered(tier, url)).flatMap(url => {
        if (url.startsWith('tier:')) return tierRows.get(url.slice(5)) ?? [];
        if (url.startsWith('cooked:')) { const row = cookedRows.get(url.slice(7)); return row === undefined ? [] : [row]; }
        const row = mountRow.get(url); return row === undefined ? [] : [row()];
      }), ...unlisted, ...tier === 'phone' ? layerRows.values() : [], ...textures];
      // Different texture aliases and fallbacks can select the same cooked file.
      const hashes = new Map<string, string>();
      return selected.filter(({url, hash}) => {
        const previous = hashes.get(url);
        if (previous !== undefined && previous !== hash) throw new Error(`Cook selected different bytes at ${url}: ${previous} and ${hash}`);
        if (previous !== undefined) return false;
        hashes.set(url, hash);
        return true;
      });
    }};
}

/** SF16: each PNG or JPEG product blob, with how the page samples it (`blobTextureUses`); SF17: a blob no rule names (a posed
 *  atlas, say) is a colour texture, the hand-made bake's own default. */
function textureBlobs(shard: OpenShardfile, prefix: string): readonly TextureBlob[] {
  const byHash = new Map(shard.index.files.filter(row => row.kind === 'json').map(row => [row.hash, row.path]));
  const uses = blobTextureUses(shard.source.look, shard.source.props, skinLookTextureRefs(shard.source), hash => {
    const path = byHash.get(hash);
    return path === undefined ? undefined : shard.read(path);
  });
  const journal = compendiumImageRefs(shard.sections.get('ui/compendium'));
  return shard.index.files.flatMap(row => {
    const use = uses.get(row.hash) ?? {role: 'srgb', layer: false};
    // SF28: UI art no rule names is read by an `<img>` (C3), never through the table: it gets no KTX2; ZL25: so is journal art
    const pageArt = (row.name?.startsWith('ui/') === true || journal.has(row.hash)) && !uses.has(row.hash);
    return row.kind !== 'image' || row.commons === true || pageArt ? [] : [{hash: row.hash, url: `${prefix}${row.path}`, bytes: shard.read(row.path), use}];
  });
}

/** S12f2b1: the splat ground's phone colour and normal layers (`splat.phone`), as product blobs; a file the desktop set names
 *  too (one zone's phone masters are its desktop layers) is one a phone reads cooked and a desktop reads as it is. Its ARM
 *  layers stay as they are, as the hand-made 6×6 set had them. */
function splatPhoneLayers(shard: OpenShardfile, prefix: string): readonly SplatPhoneLayer[] {
  const splat = shard.source.props === null ? undefined : splatTerrainOf(shard.source.props);
  if (splat?.phone === undefined) return [];
  const byHash = new Map(shard.index.files.map(row => [row.hash, row]));
  return (['colour', 'normal'] as const).flatMap(role => [...new Set(splat.phone?.[role])].flatMap(hash => {
    const row = byHash.get(hash);
    return row === undefined || !row.path.endsWith('.ktx2') ? [] : [{hash, url: `${prefix}${row.path}`, bytes: shard.read(row.path), role}];
  }));
}

/** Cook the parts of a set of manifests and say where each packable URL landed, for the app build's own parts table. */
export async function cookParts(out: string, half: ShardHalf, tables: readonly {readonly tier: CookTier; readonly rows: readonly SpawnFile[]}[], encoder: PartEncoder): Promise<ReadonlyMap<string, CookedMember>> {
  const parts = await writeSpawnParts(out, tables.map(row => ({rows: row.rows, public: row.tier === 'phone', desktop: row.tier === 'desktop'})), half.read, half.stableKey, encoder);
  const placed = new Map<string, CookedMember>();
  parts.forEach((table, at) => {
    const rows = tables[at]?.rows ?? [];
    for (const part of table) for (const [member, offset] of part.members) {
      const row = rows[member]; if (row !== undefined) placed.set(row.url, {url: part.url, bytes: part.bytes, hash: part.hash, offset, wireBytes: part.wireBytes ?? 0});
    }
  });
  return placed;
}

interface ServerRow {readonly path: string; readonly hash: string; readonly bytes: number; readonly name?: string | undefined}
/** C2: a part of what the page can also read stays this small, so one file a page can't lend costs a few files, not a level. */
export const SERVER_PART_BYTES = 2_000_000;

/** What a server reads of a shard, in a product's own layout: everything but what only a page draws. */
export function serverRows(shard: OpenShardfile): readonly ServerRow[] {
  const {index, source} = shard, rows = new Map<string, ServerRow>();
  const add = (row: ServerRow): void => { if (!rows.has(row.path)) rows.set(row.path, row); };
  add({path: 'shard.json', hash: sha256(shard.header), bytes: shard.header.length});
  for (const row of [...index.sections, ...index.schemas ?? [], ...index.admission.server ?? []]) add({path: row.path, hash: row.hash, bytes: row.bytes});
  const rigs = serverHashReads(source, shard.sections); // AP36c: a spawned creature's skin rig, for its hit volumes and height; HA20: a senses field
  for (const row of index.files) if (serverReadsFile(row, source.terrain?.collider) || rigs.has(row.commons === true ? `commons:${row.hash}` : row.hash)) add({path: row.path, hash: row.hash, bytes: row.compressed, name: row.name});
  return [...rows.values()];
}

/** Cut rows into parts in name order, so files a system reads together tend to land together. */
function serverParts(rows: readonly ServerRow[]): readonly (readonly ServerRow[])[] {
  const parts: ServerRow[][] = [];
  let bytes = 0;
  for (const row of [...rows].sort((left, right) => (left.name ?? left.path) < (right.name ?? right.path) ? -1 : 1)) {
    const open = parts.at(-1);
    if (open === undefined || bytes + row.bytes > SERVER_PART_BYTES) { parts.push([row]); bytes = row.bytes; }
    else { open.push(row); bytes += row.bytes; }
  }
  return parts;
}

/** C2: all a shard's server reads, so a host needs nothing else. The class leads, as no page holds it; the rest are files
 *  a page mostly holds too, which the worker asks it for first. */
export async function cookServerRows(rows: readonly ServerRow[], serverClass: ReadonlySet<string>, read: (path: string) => Uint8Array, out: string, encoder: PartEncoder): Promise<ServerPack> {
  const groups = [rows.filter(row => serverClass.has(row.path)), ...serverParts(rows.filter(row => !serverClass.has(row.path)))];
  const cooked: ServerPackPart[] = [];
  for (const group of groups) { const part = await cookServerPack(group, read, out, encoder); if (part !== undefined) cooked.push(part); }
  const [first, ...more] = cooked;
  if (first === undefined) throw new Error('A server pack needs a file');
  return more.length === 0 ? first : {...first, more};
}
export const cookShardServerPack = (shard: OpenShardfile, out: string, encoder: PartEncoder): Promise<ServerPack> =>
  cookServerRows(serverRows(shard), new Set((shard.index.admission.server ?? []).map(row => row.path)), shard.read, out, encoder);

/** C2: one part of a server pack, in its own folder: the download gates tell a server's reads from a page's by path. No
 *  rows, no part. */
export async function cookServerPack(rows: readonly {readonly path: string; readonly hash: string; readonly bytes: number}[], read: (path: string) => Uint8Array, out: string, encoder: PartEncoder): Promise<ServerPackPart | undefined> {
  if (rows.length === 0) return undefined;
  const align = (at: number): number => Math.ceil(at / SPAWN_PART_ALIGN) * SPAWN_PART_ALIGN;
  const sorted = [...rows].sort((left, right) => left.path < right.path ? -1 : 1);
  const length = sorted.reduce((at, row) => align(at) + row.bytes, 0), body = new Uint8Array(length), files: [string, number, number][] = [];
  let cursor = 0;
  for (const row of sorted) {
    const bytes = read(row.path);
    if (bytes.length !== row.bytes || sha256(bytes) !== row.hash) throw new Error('Server file differs from its index');
    cursor = align(cursor); body.set(bytes, cursor); files.push([row.path, cursor, bytes.length]); cursor += bytes.length;
  }
  const hash = sha256(body), wire = await encoder.encode(body, hash), url = `/assets/spawn/server/${hash.slice(0, 16)}.pack.br`;
  mkdirSync(join(out, 'assets/spawn/server'), {recursive: true}); writeFileSync(join(out, url.slice(1)), wire);
  return {url, bytes: body.length, hash, wireBytes: wire.length, files};
}

export interface CookReport {
  readonly slug: string;
  /** J262: which author preparation this cook went by. */
  readonly preparation: PreparationState;
  readonly seconds: number;
  readonly manifests: readonly {readonly url: string; readonly tier: CookTier; readonly set: CookSet; readonly files: number; readonly totalBytes: number; readonly wireBytes: number}[];
  readonly loose: readonly string[];
  readonly parts: {readonly count: number; readonly rawBytes: number; readonly wireBytes: number};
  readonly server: {readonly url: string; readonly index: string; readonly wireBytes: number; readonly files: number};
  /** SF15: the KTX2 table this cook serves, for the cooked index (`cookedKtx2Table.ts`). */
  readonly ktx2: CookedKtx2Table;
  /** J450: the top-down map the cook drew (`cookedMap.ts`), at `cookedMapPath`. */
  readonly map: {readonly full: number; readonly cell: number; readonly drawn: MapDrawn} & CookedMapStats;
}

export type CookShardPhase = 'textures' | 'client-packs' | 'server-packs';

export interface CookShardOptions {
  readonly wireBytes: WireBytes;
  readonly now: () => number;
  readonly encoder?: PartEncoder;
  readonly warn?: (line: string) => void;
  readonly onPhase?: (phase: CookShardPhase) => void;
  readonly versionedOutput?: boolean;
  readonly shardVersion?: string;
  /** The renderer fingerprint to cook for; this engine's own unless a build names it. */
  readonly renderer?: string;
  /** S12b: per-tier texture files; `defaultCookTiers()` (the phone tier, 6×6) unless a cook names its own. `{}` turns them off. */
  readonly tiers?: CookTiers;
  /** SP1b2: a cook preparation recorded on this renderer, taken in place of a stale author preparation. */
  readonly sidecar?: CookSidecar;
}

/** J544: every zone's download fits 100 MB on every tier: the large budget tier's bandwidth (`@wildshard/format/budget-tiers`). */
export const ZONE_DOWNLOAD_CAP: number = budgetTierLimits({tier: 'large'}).bandwidthBytes;

/** Meta ZONE-SIZE-LIMITS ZL7: the line a cook refuses with when a set of the zone is over `cap` on the wire, naming the zone,
 *  the tier and set, its bytes and its five largest files; undefined when every set fits. */
export function overCapLine(slug: string, table: readonly {readonly tier: CookTier; readonly set: CookSet; readonly rows: readonly SpawnFile[]}[],
  cap: number = ZONE_DOWNLOAD_CAP): string | undefined {
  const lines = table.flatMap(({tier, set, rows}) => {
    const wire = rows.reduce((sum, file) => sum + (file.wireBytes ?? 0), 0);
    if (wire <= cap) return [];
    const largest = [...rows].sort((left, right) => (right.wireBytes ?? 0) - (left.wireBytes ?? 0)).slice(0, 5)
      .map(file => `${file.url.split('?')[0] ?? file.url} ${(file.wireBytes ?? 0).toLocaleString('en')} B`);
    return [`${tier} ${set} set ${wire.toLocaleString('en')} B; largest: ${largest.join(', ')}`];
  });
  return lines.length === 0 ? undefined : `Zone ${slug} is over the ${cap.toLocaleString('en')} B download cap (J544): ${lines.join('; ')}`;
}

/** `cook <shardfile> → <packs>`: the shard's half of every manifest, its parts, and its loose mounts at their URLs. */
export async function cookShard(tarball: Uint8Array, out: string, options: CookShardOptions): Promise<CookReport> {
  if (options.encoder !== undefined) return cookWith(tarball, out, options, options.encoder);
  // An encoder this cook made is this cook's to close: a cache miss starts its workers, and an idle worker keeps the process alive.
  const encoder = createPartEncoder();
  try { return await cookWith(tarball, out, options, encoder); } finally { await encoder.close(); }
}

async function cookWith(tarball: Uint8Array, out: string, options: CookShardOptions, encoder: PartEncoder): Promise<CookReport> {
  options.onPhase?.('textures');
  const opened = {...(options.renderer === undefined ? {} : {renderer: options.renderer}), ...(options.shardVersion === undefined ? {} : {shardVersion: options.shardVersion}), ...(options.sidecar === undefined ? {} : {sidecar: options.sidecar}), ...(options.warn === undefined ? {} : {warn: options.warn})};
  const started = options.now(), shard = openShardfile(tarball, opened);
  if (shard.preparation === 'stale') options.warn?.(stalePreparationLine(shard.slug));
  if (shard.preparation === 'cook') options.warn?.(cookPreparedLine(shard.slug));
  const half = await preparedShardHalf(shard, options.wireBytes, shard.slug, options.tiers ?? await defaultCookTiers());
  options.onPhase?.('client-packs');
  const before = encoder.stats();
  const table = COOK_TIERS.flatMap(tier => COOK_SETS.map(set => ({tier, set, rows: [...half.folderRows(tier, set), ...half.mountRows(tier, set)]})));
  const whole = table.filter(row => row.set === 'whole');
  // Meta ZONE-SIZE-LIMITS ZL7 (J544, J547 (4): refuse, never warn): no set of a zone publishes over the 100 MB cap
  const over = overCapLine(half.shard.slug, table);
  if (over !== undefined) throw new Error(over);
  // The title needs the UI images' URLs before it has a fetch layer.
  const ui = new Set(options.versionedOutput === true
    ? half.shard.index.files.filter(row => row.name?.startsWith('ui/images/') === true).map(row => row.hash)
    : []);
  const parts = await writeSpawnParts(out, whole.map(row => ({rows: row.rows, public: row.tier === 'phone', looseHashes: ui})), half.read, half.stableKey, encoder);
  const after = encoder.stats(), manifests: CookReport['manifests'][number][] = [];
  mkdirSync(join(out, 'assets/spawn'), {recursive: true});
  for (const row of table) {
    const at = whole.indexOf(row), partRows: readonly SpawnPart[] | undefined = at === -1 ? undefined : parts[at];
    const totalBytes = row.rows.reduce((sum, file) => sum + file.bytes, 0), wire = row.rows.reduce((sum, file) => sum + (file.wireBytes ?? 0), 0);
    const base: Omit<SpawnManifest, 'parts'> = {version: 1, shard: half.shard.slug, tier: row.tier, flow: 'client', files: row.rows, totalBytes, wireBytes: wire};
    const manifest = readSpawnManifest(partRows === undefined ? base : {...base, parts: partRows}), text = JSON.stringify(manifest);
    const name = `assets/spawn/${half.shard.slug}-${row.set}-${row.tier}-${sha256(new TextEncoder().encode(text)).slice(0, 16)}.json`;
    writeFileSync(join(out, name), text);
    manifests.push({url: `/${name}`, tier: row.tier, set: row.set, files: row.rows.length, totalBytes, wireBytes: wire});
  }
  options.onPhase?.('server-packs');
  const server = await cookShardServerPack(half.shard, out, encoder);
  // Content-named, so two revisions of a shard never share a name in the store (J29, J83).
  const serverText = JSON.stringify(server), serverIndex = `assets/spawn/server-${half.shard.slug}-${sha256(new TextEncoder().encode(serverText)).slice(0, 16)}.json`;
  writeFileSync(join(out, serverIndex), serverText);
  // What no part may hold still serves at its URL (DL14: `<img>` and module loads pass any fetch layer).
  const loose = (half.shard.cook?.mounts ?? []).filter(row => !packable(row.url) || !row.url.startsWith('/assets/'));
  for (const row of loose) {
    const file = join(out, row.url.slice(1));
    mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, half.mountBytes(row));
  }
  // C3: a title or menu `<img>` reads a shard's images by the URLs its level manifest names, before any fetch layer exists.
  const images = half.shard.index.files.flatMap(row => row.name?.startsWith('ui/images/') === true ? [row.path] : []);
  // SHARD-SOURCE SA48: a file no whole set holds (a lazy GLB the entry read set never reaches) is still read at its
  // product URL, as an app build serves its whole shard file folder; without it a placed slug's page waits on a 404.
  // Per tier: a file one tier's whole set lacks (a phone fence) is that tier's 404 too, so it goes loose.
  const packed = whole.map(row => new Set(row.rows.map(file => file.hash)));
  const unpacked = half.shard.index.files.flatMap(row => packed.every(set => set.has(row.hash)) || row.name?.startsWith('ui/images/') === true ? [] : [row.path]);
  for (const path of [...images, ...unpacked]) {
    const file = join(out, 'shardfiles', half.shard.slug, path);
    mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, half.shard.read(path));
  }
  // J450: write both maps before the worker can publish the checked upload.
  const map = await writeCookedMap(half.shard, out, options.warn === undefined ? {} : {warn: options.warn});
  return {slug: half.shard.slug, preparation: half.shard.preparation, seconds: (options.now() - started) / 1000, manifests, loose: loose.map(row => row.url), map, ktx2: half.ktx2Table, server: {url: server.url, index: `/${serverIndex}`, wireBytes: [server, ...server.more ?? []].reduce((sum, part) => sum + part.wireBytes, 0), files: [server, ...server.more ?? []].reduce((sum, part) => sum + part.files.length, 0)},
    parts: {count: after.parts - before.parts, rawBytes: after.rawBytes - before.rawBytes, wireBytes: after.wireBytes - before.wireBytes}};
}

/** J450: draw the shard's map from its own world and write both sizes beside its header.
 * The worker publishes them under the upload's loose folder. A failed write leaves the cook unqualified. MAP-NEXT MN5: a render
 * never does; `cookedMapPngs` falls back to the terrain map, then to the plain map with the zone's name (`options` are its seams). */
export async function writeCookedMap(shard: Pick<OpenShardfile, 'slug' | 'index' | 'sections' | 'read'>, out: string, options: Omit<CookedMapOptions, 'name'> = {}): Promise<CookReport['map']> {
  const named: unknown = Reflect.get(shard.index.identity, 'name');
  const name = typeof named === 'string' && named.trim() !== '' ? named : shard.slug.replace(/^_/u, '').replaceAll('-', ' ');
  const {full, cell, stats} = await cookedMapPngs({files: shard.index.files, sections: shard.sections, read: shard.read}, undefined, {...options, name});
  for (const [path, bytes] of [[cookedMapPath(shard.slug, 'full'), full], [cookedMapPath(shard.slug, 'cell'), cell]] as const) {
    const file = join(out, path);
    mkdirSync(dirname(file), {recursive: true});
    writeFileSync(file, bytes);
  }
  return {full: full.length, cell: cell.length, ...stats};
}
