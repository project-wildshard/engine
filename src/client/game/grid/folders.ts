/**
 * The grid page's admitted built-in shardfile products (SHARD-PLATFORM SF18a / SF18b): one admission per slug, shared by
 * the live host's regional sims (`liveSession.ts`) and the neighbours' render tiles (`session.ts`). The six template copies
 * share one product's immutable bytes; a failed admission is forgotten so a later request retries.
 */
import { graphFileCandidate } from '../shardfile/graphFileCandidate';
import { findShard } from '../shard/registry';
import { findTitleManifest } from '../shard/titleList';
import { behindRooms } from '../boot/placedSpawn';
import { admitFolder, boundedResponse, checkBuiltIndex, readIndexBytes, readFolderDescriptor, type AdmittedFolder, type FolderOptions } from '../shardfile/folder';
import { browserShardfileOptions, heldAdmissionIndex, manifestAdmittedSource } from '../shardfile/runtimeFolder';
import { SHARDFILE_ADMISSION_LIMITS as limits } from '@wildshard/format/admissionLimits';
import {builtIndexHash} from '@wildshard/format/builtIndexes';
import { FolderLeases } from './folderLeases';
import { CACHE_BYTE_LIMITS, ResidentByteCache } from '@wildshard/engine/core/memoryBudget';
import { adoptBuffer } from '@wildshard/engine/core/ownedBuffer';
import { memoryAttribution } from '@wildshard/engine/core/memoryAttribution';
import { ApproachInputsDeferredError, FolderInputs, type FolderInputLease } from './folderInputs';
import type { ClientAssets } from '../shardfile/clientAssets';
import { GridPostCosts } from '../../../shared/game/grid/postPairs';
import type { ResidencyAllocator } from '../../../shared/game/grid/allocator';
import { neighbourFolderFilesPaced, folderPostCost } from '../shardfile/folderCost';
import { outputBlobPath } from '@wildshard/format/outputAddress';
import type { OutputIndex } from '@wildshard/format/outputIndex';
import { FarSchema, ShardReferenceSchema } from '@wildshard/format/shardSections';
import { LookLevelSchema } from '@wildshard/format/look-level';
import type { LevelLookSource } from '../shardfile/declaredLook';
import type { ShardfileFarRows, ShardfileNearRows } from './shardfileFar';
import { NearPlaceholderSchema } from '@wildshard/format/nearPlaceholder';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { EdgeProfilesSchema } from '@wildshard/format/edgeProfiles';
import { EntrywaysSchema } from '@wildshard/format/entryways';
import { EdgeObservationsSchema } from '@wildshard/format/edgeObservations';
import * as v from 'valibot';
import type { KeptRow } from '../../../shared/game/loot/Owned';

import { GridAdmissionPriority } from './admissionPriority';
import { timeClientPreparation } from '../shardfile/preparationTiming';
import { readCheckedOutputIndex } from '../../../shared/game/shardfile/outputIndexChecks';
import { packOrLoose, packReads, type PackReads } from '../../../shared/game/shardfile/packReads';

// PR6f2: a product may carry its edges' observations beside the rows (format PR6f1); an older one has none
const edgeRows = v.strictObject({ edge: EdgeProfilesSchema, entryways: EntrywaysSchema, edgeObservations: v.exactOptional(EdgeObservationsSchema) });
const farRow = v.looseObject({ far: v.nullable(v.looseObject({ decoded: v.number(), gpu: v.number() })) });
const farRows = { tiles: v.looseObject({ far: FarSchema }), props: v.looseObject({ props: v.nullable(v.looseObject({ far: v.nullable(ShardReferenceSchema) })) }),
  look: v.looseObject({ look: v.looseObject({ keys: v.array(v.looseObject({ fog: v.looseObject({ colour: v.tuple([v.number(), v.number(), v.number()]) }) })) }) }),
  collision: v.looseObject({ meshCollision: v.unknown() }) };
const nearRow = v.looseObject({ near: v.optional(NearPlaceholderSchema) });
/** OF31f2b: the kept rows of a cell's `combat/items` (format 0.67.0 `items.kept`); absent on an older product. */
const keptRow = v.strictObject({ id: v.string(), kind: v.picklist(['upgrade', 'cosmetic', 'charm', 'trophy', 'gear']), label: v.string(),
  gauge: v.exactOptional(v.strictObject({ name: v.picklist(['sharpen', 'hearts', 'charms']), level: v.number() })) });
const keptRows = v.looseObject({ items: v.looseObject({ kept: v.exactOptional(v.array(keptRow)) }) });
type GridEdges = Pick<Shardfile, 'edge' | 'entryways' | 'edgeObservations'>;
const edges = new WeakMap<ResidencyAllocator, {
  ready: ResidentByteCache<string, GridEdges>;
  reads: Map<string, Promise<GridEdges>>;
}>();

/** A product's bounded index, read once for several section or file reads (no runtime or asset is admitted). `admitted`: the
 *  sections a manifest's admission already parsed from this exact index (QA 11-25 row 116), read from nowhere again. */
interface GridFolderIndex { readonly index: OutputIndex; readonly url: string; readonly options: FolderOptions; readonly packed: PackReads; readonly admitted?: ReadonlyMap<string, unknown> }
/** each index's parse by its bytes' hash: a cell's far, near and edge reads each parsed the same index (G639: ~0.9 ms a
 *  frame over a drive at phone 4x). A checked (network) index is still read and its stale-client check still
 *  runs every time; only the parse of the same bytes is kept, under an estimated heap byte limit. A build-owned index is
 *  kept by its versioned address and not read again while kept (QA 11-25 row 116). */
const parsedIndexes = new ResidentByteCache<string, OutputIndex>(CACHE_BYTE_LIMITS.gridIndexes);
function keepGridDocument<T extends object>(cache: ResidentByteCache<string, T>, key: string, document: T, bytes: number): void {
  if (!cache.set(key, document, bytes)) return;
  memoryAttribution.label(document, { owner: cache.limit.owner, asset: key });
  memoryAttribution.allocation(document, 'ram', 'cache-document', bytes, 'estimate');
}
// The input below is parsed privately from these exact wire bytes. Only the
// bundle's own validated index inventory proves its schema output type.
function builtGridIndex(input: unknown, hash: string, options: FolderOptions): input is OutputIndex {
  return typeof input === 'object' && input !== null && (options.buildRead!==undefined||options.built?.indexes.has(hash) === true);
}
/** QA 11-25 row 116: one build-owned index read per address in flight; the far bytes, kept rows, far view and edges of one
 *  cell each asked for it at once (one zone's one-cell boot read its index three times in 300 ms besides its admission's). */
const nativeIndexReads = new Map<string, Promise<OutputIndex>>();
async function readNativeGridIndex(native: NonNullable<FolderOptions['buildRead']>, address: string, declared: string | undefined, options: FolderOptions): Promise<OutputIndex> {
  const bytes = await native(address, undefined, undefined, declared);
  const input = await readIndexBytes(bytes, options);
  const validated = builtGridIndex(input, address, options) ? input : await readCheckedOutputIndex(input);
  const index = parsedIndexes.get(address);
  if (index !== undefined) return index;
  // The validated wire size weights object fields, strings and array entries.
  keepGridDocument(parsedIndexes, address, validated, bytes.byteLength * 4);
  return validated;
}
async function readGridFolderIndex(url: string, identity: string, options: FolderOptions): Promise<GridFolderIndex> {
  const native=options.buildRead,address=new URL(url);
  const declared=options.descriptorHash??builtIndexHash(address.pathname)??undefined;
  if(native!==undefined&&declared!==undefined)address.searchParams.set('v',declared.slice(0,8));
  // QA 11-25 row 116: the build-owned bytes of this exact index were read and verified by a manifest's admission (a grid
  // page's home), or by an earlier helper here (its parse is kept by address, and a build-owned read is never checked
  // again): neither is read a second time
  const admitted = native === undefined || declared === undefined ? undefined : heldAdmissionIndex(declared);
  let index: OutputIndex | undefined = admitted?.index;
  if (index === undefined && native !== undefined) {
    const key = address.href;
    index = parsedIndexes.get(key);
    if (index === undefined) {
      let reading = nativeIndexReads.get(key);
      if (reading === undefined) {
        const read = readNativeGridIndex(native, key, declared, options);
        reading = read; nativeIndexReads.set(key, read);
        const forget = (): void => { if (nativeIndexReads.get(key) === read) nativeIndexReads.delete(key); };
        void read.then(forget, forget);
      }
      index = await reading;
    }
  } else if (index === undefined) {
    const bytes = await boundedResponse(await options.fetch(url), limits.sourceBytes);
    const key = await options.hash(bytes);
    index = parsedIndexes.get(key);
    if (index !== undefined) await checkBuiltIndex(key, options);
    else {
      const input = await readIndexBytes(bytes, options);
      const validated = builtGridIndex(input, key, options) ? input : await readCheckedOutputIndex(input);
      // Far, near and edge readers can validate the same immutable bytes together.
      // Share the first published document so their file readers retain one copy.
      index = parsedIndexes.get(key);
      if (index === undefined) {
        index = validated;
        keepGridDocument(parsedIndexes, key, index, bytes.byteLength * 4);
      }
    }
  }
  const { slug: declaredIdentity } = index.identity;
  if (declaredIdentity !== identity.replace(/^_/u, '')) throw new Error('Grid product index identity differs from its cell');
  const packed = packReads(options.directFiles === true ? undefined : index.packs, new Set([...index.sections, ...index.schemas ?? []].map(row => row.hash)), async (path, maximum) => {

    const response = await options.fetch(new URL(path, url).href);
    if (response.status === 206) { await response.body?.cancel(); throw new Error('Grid pack requires a whole response'); }
    const packBytes = await boundedResponse(response, maximum);
     return packBytes;
  }, options.hash);
  return { index, url, options, packed, ...(admitted === undefined ? {} : { admitted: admitted.sections }) };
}
/** One immutable file the index declares (a section or a blob), from the content cache or the product URL, size and hash
 * checked; a network read is kept in the content cache like an admission's. `address` is the file's URL (a versioned
 * section's carries its `?v=`). */
async function readGridFolderFile(at: GridFolderIndex, path: string, hash: string, size: number, address = new URL(path, at.url).href): Promise<Uint8Array> {
  const { options } = at, base = new URL('.', at.url).href, native = nativeRead(options);
  if(native!==undefined)return native(address,size,undefined,hash);
  const held = await options.cache?.asset(base, hash) ?? await options.cachedResponse?.(address, hash, size);
  if ((held === null || held === undefined) && options.offline) throw new Error(`Missing cached grid product file ${path}`);
  const loose = async (): Promise<Uint8Array> => boundedResponse(await options.fetch(address), size);
  // PZ7: a pack that is not published (or fails) falls back to the file's own URL
  const bytes = held ?? (at.packed.has(hash) ? await packOrLoose(() => at.packed.read(hash), loose) : await loose());
  if (bytes.length !== size || await options.hash(bytes) !== hash) throw new Error(`Grid product file ${path} hash or size mismatch`);
  if (held === null || held === undefined) {
    const cache = options.cache;
    // These verified render bytes publish no visited/offline product. A cache
    // with the explicit background port must not hold ringsReady on disk IO;
    // complete admission still awaits its own durable writes before publishing.
    if (cache?.putAssetBackground !== undefined) void Promise.resolve().then(() => cache.putAssetBackground?.(base, hash, bytes)).catch(() => undefined);
    else await cache?.putAsset(base, hash, bytes);
  }
  return bytes;
}
/** OFFLINE OF8: one read per section URL in a load. The far ring's byte charge, the far proxy and the near proxy each read a
 *  neighbour's world/tiles (and both proxies its look), at once or a few hundred ms apart, and the audit saw one section URL
 *  read up to 5 times in a load. A read in flight is shared; each caller parses its own copy. */
const sectionReads = new Map<string, Promise<Uint8Array>>();
/** A built-in section's verified bytes, kept after the read settles so the next caller in the same load reads none. Its
 *  URL names its hash, so a kept copy is never stale. Least recently used leaves first past its byte limit (one load's
 *  neighbour sections are about 0.3-1 MB; the largest seen is 73 KB). */
const settledSections = new ResidentByteCache<string, Uint8Array>(CACHE_BYTE_LIMITS.gridSections);
function keepSection(key: string, bytes: Uint8Array): void {
  if (settledSections.set(key, bytes, bytes.buffer.byteLength)) adoptBuffer(bytes, { owner: settledSections.limit.owner, asset: key });
}
/** A built-in section's URL carries `?v=` and the first 8 hex of the hash its index declares, as the cook names it in a
 *  spawn manifest (`shardCook.ts` folderFile), so the service worker's `immutable()` keeps it and a spawn download's copy
 *  answers it. A external product's file keeps its bare URL. */
function gridSectionAddress(at: GridFolderIndex, path: string, hash: string): string {
  const address = new URL(path, at.url);
  if (nativeRead(at.options) !== undefined) address.searchParams.set('v', hash.slice(0, 8));
  return address.href;
}
/** The build-owned reader a built-in product reads through (undefined: the checked network and content-cache path). */
function nativeRead(options: FolderOptions): FolderOptions['buildRead'] {
  return options.buildRead;
}
/** One hash-verified section of the index, parsed (null when the index has none). */
async function readGridSection(at: GridFolderIndex, name: string): Promise<unknown> {
  const section = at.index.sections.find(row => row.name === name);
  if (section === undefined) return null;
  // QA 11-25 row 116: the admission parsed this section from the same verified index; each caller still owns its copy
  if (at.admitted?.has(name) === true) return structuredClone(at.admitted.get(name));
  const address = gridSectionAddress(at, section.path, section.hash), versioned = nativeRead(at.options) !== undefined;
  const decode = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  // Only a built-in section is kept once settled: the checked path has its own content cache and revalidation.
  const held = versioned ? settledSections.get(`${address} ${section.hash}`) : undefined;
  if (held !== undefined) return decode(held);
  // an offline caller on the checked path refuses what an online one would fetch, so they never share a read
  const key = `${address} ${section.hash} ${String(at.options.offline)}`;
  let reading = sectionReads.get(key);
  if (reading === undefined) {
    const read = readGridFolderFile(at, section.path, section.hash, section.bytes, address);
    reading = read;
    sectionReads.set(key, read);
    const forget = (): void => { if (sectionReads.get(key) === read) sectionReads.delete(key); };
    void read.then(bytes => { forget(); if (versioned) keepSection(`${address} ${section.hash}`, bytes); return bytes; }, forget);
  }
  return decode(await reading);
}
/** One hash-verified section of a product's bounded index (null when the index has none). No runtime or asset is admitted. */
async function readGridFolderSection(url: string, identity: string, name: string, options: FolderOptions): Promise<unknown> {
  return readGridSection(await readGridFolderIndex(url, identity, options), name);
}
/** Read only the bounded index and its hash-verified world/edge section. This does not admit a runtime or asset. */
export async function readGridFolderEdges(url: string, identity: string, options: FolderOptions): Promise<GridEdges> {
  return (await readGridEdges(url, identity, options)).value;
}
async function readGridEdges(url: string, identity: string, options: FolderOptions): Promise<{ value: GridEdges; bytes: number }> {
  const at = await readGridFolderIndex(url, identity, options), section = at.index.sections.find(row => row.name === 'world/edge');
  if (section === undefined) throw new Error('Grid edge index lacks world/edge');
  const rows = await readGridSection(at, section.name);
  if (rows === null) throw new Error('Grid edge index lacks world/edge');
  return { value: v.parse(edgeRows, rows), bytes: section.bytes * 4 };
}
/** OF31f2b: a cell's kept rows from its bounded index and its hash-verified `combat/items` section, nothing admitted
 *  (null: the product declares none, so its Owned reads the old table). */
export async function readGridFolderKept(url: string, identity: string, options: FolderOptions): Promise<readonly KeptRow[] | null> {
  const rows = await readGridFolderSection(url, identity, 'combat/items', options);
  return rows === null ? null : v.parse(keptRows, rows).items.kept ?? null;
}
/** Fix preview PV33 (J494, "the page should always run the server revision"): a zone whose rooms run an upload this page has not
 *  installed yet (NB2, `behindRooms`) is read from nowhere. Its baked copy is another upload and its spawn rows are withheld, so a
 *  read fell through to the page origin and 404ed: on 11-28 one zone's rooms moved to 0.0.9 under a page that baked 0.0.8, and grid
 *  entry into a second zone stopped at "Cell edges 24/25 · a file isn't there". A neighbour's edges, kept rows, far and near views refuse
 *  instead, so its cell stays closed like any zone the page can't load, and entering it shows the updating card. */
export function behindZoneRead(slug: string): Promise<never> | undefined {
  const hash = behindRooms(slug);
  return hash === undefined ? undefined : Promise.reject(new Error(`${slug}: its rooms run upload ${hash.slice(0, 8)}, which this page has not loaded`));
}
/** OF31f2b: the grid page's kept rows for one cell's shard, read like its edges (null: no shardfile descriptor). */
export function gridShardfileKept(slug: string): Promise<readonly KeptRow[] | null> | null {
  const descriptor = farDescriptor(slug);
  if (descriptor === undefined) return null;
  const behind = behindZoneRead(slug); if (behind !== undefined) return behind;
  const url = new URL(descriptor, location.href);
  return readGridFolderKept(url.href, slug, browserShardfileOptions(new URL('.', url).href, true));
}
/** A head added after this build has title metadata but no prepared native
 * manifest. Its verified product owns the far view just like a built world. */
function farDescriptor(slug: string): string | undefined {
  const row = findShard(slug) ?? findTitleManifest(slug);
  return row?.shardfile;
}

/**
 * The far proxy's declared resident bytes (decoded + GPU, what `loadShardfileFar` charges once it loads) from the index and
 * its world/tiles section: the far ring charges these before the proxy arrives instead of the 1.6 MB cap, so a visible
 * cell is never left out of the ring for placeholder charges (null: no far row). No admission, no claim.
 */
export function gridShardfileFarBytes(slug: string): Promise<number | null> | null {
  const descriptor = farDescriptor(slug);
  if (descriptor === undefined) return null;
  const behind = behindZoneRead(slug); if (behind !== undefined) return behind;
  const url = new URL(descriptor, location.href);
  return readGridFolderSection(url.href, slug, 'world/tiles', browserShardfileOptions(new URL('.', url).href, true))
    .then(rows => { if (rows === null) return null; const { far } = v.parse(farRow, rows); return far === null ? null : far.decoded + far.gpu; });
}

/**
 * O26: a shardfile cell's far proxy straight from its product: the index, its world/tiles (the far row), world/props (the far
 * GLB), look/look (the haze colour) and world/collision sections, and the far files, each hash-verified, without admitting
 * the whole product first (its admission, ~8-20 s a product at 4x CPU, held every shardfile neighbour's far proxy and so the
 * grid reveal's ringsReady). No residency claim: the far ring's own lease charges the proxy. Null when the slug has no
 * shardfile or no mesh-collision world (its far proxy is the baked folder's), unless `anyWorld` (no baked folder): then
 * null only when the product's tiles carry no far row.
 */
export function readGridShardfileFar(slug: string, anyWorld = false): Promise<GridShardfileFar | null> {
  const descriptor = farDescriptor(slug);
  if (descriptor === undefined) return Promise.resolve(null);
  const behind = behindZoneRead(slug); if (behind !== undefined) return behind;
  const url = new URL(descriptor, location.href);
  return readGridFolderFar(url.href, slug, browserShardfileOptions(new URL('.', url).href, true), anyWorld);
}
/**
 * FORMAT-PRUNE FP47b: a grid home's level look straight from its product (the index and `look/look`, hash-verified),
 * without admitting it: the page shell boots before its home admits, and from the next SDK on the discovery document
 * carries no look. Null when the slug has no shardfile, or its look declares no level (an older product: its discovery
 * still carries the look).
 */
export function readGridShardfileLook(slug: string): Promise<LevelLookSource | null> {
  const manifest = findShard(slug), descriptor = manifest?.shardfile;
  if (descriptor === undefined) return Promise.resolve(null);
  const url = new URL(descriptor, location.href);
  return readGridFolderIndex(url.href, slug, browserShardfileOptions(new URL('.', url).href, true))
    .then(async at => gridLookSource(await readGridSection(at, 'look/look')));
}
const lookRow = v.looseObject({ look: v.looseObject({ level: v.optional(LookLevelSchema) }) });
/** A `look/look` section's level look source (`declaredLevel`); null when the section is absent or declares no level. */
export function gridLookSource(section: unknown): LevelLookSource | null {
  if (section === null) return null;
  const level = v.parse(lookRow, section).look.level;
  return level === undefined ? null : { look: { level } };
}
/** A shardfile far proxy's rows and a verified reader for its declared far files. */
export interface GridShardfileFar { readonly rows: ShardfileFarRows; readonly read: (ref: string) => Promise<Uint8Array> }
/** `readGridShardfileFar` for one product URL (null: no mesh-collision world, unless `anyWorld`, so its far proxy is the baked folder's).
 *  `anyWorld`: the build baked no far folder for this slug, so any world's own far row is read (TEMPLATE-E2E: one zone rev 5
 *  has no mesh collision and no repo bake; null then only when its tiles carry no far row). */
export async function readGridFolderFar(url: string, identity: string, options: FolderOptions, anyWorld = false): Promise<GridShardfileFar | null> {
  const at = await readGridFolderIndex(url, identity, options);
  const collision = await readGridSection(at, 'world/collision');
  const mesh = collision !== null && v.parse(farRows.collision, collision).meshCollision !== null;
  if (!mesh && !anyWorld) return null;
  const [tiles, props, look] = await Promise.all([readGridSection(at, 'world/tiles'), readGridSection(at, 'world/props'), readGridSection(at, 'look/look')]);
  const fog = look === null ? null : v.parse(farRows.look, look).look.keys[0]?.fog.colour ?? null;
  const far = tiles === null ? null : v.parse(farRows.tiles, tiles).far;
  const declared = props === null ? null : v.parse(farRows.props, props).props?.far ?? null;
  const isGlb = (ref: string): boolean => {
    const hash = ref.replace(/^commons:/u, ''), commons = ref.startsWith('commons:');
    return at.index.files.some(row => row.hash === hash && (row.commons === true) === commons && row.kind === 'glb');
  };
  // A mesh-collision world keeps its rows as they are. Any other world (a scene upload) has no props row naming its far GLB,
  // so it is the first far file the index lists as a GLB; with none, its far proxy is the baked folder's after all.
  const farRef = declared ?? (mesh || far === null ? null : far.files.find(isGlb) ?? null);
  // An upload with no baked folder may deliberately declare no far view.
  // Keep that declaration distinct from the legacy baked-folder fallback.
  if (!mesh && far !== null && farRef === null) return null;
  const rows: ShardfileFarRows = { far, farRef, fog };
  const read = (ref: string): Promise<Uint8Array> => {
    const hash = ref.replace(/^commons:/u, ''), commons = ref.startsWith('commons:');
    const file = at.index.files.find(row => row.hash === hash && (row.commons === true) === commons);
    if (file === undefined || rows.far?.files.includes(ref) !== true) return Promise.reject(new Error('Undeclared grid far file'));
    return readGridFolderFile(at, outputBlobPath(file), hash, file.compressed);
  };
  return { rows, read };
}

/**
 * G608: a shardfile cell's own near view straight from its product, as O26 reads the far proxy: the index, its world/tiles
 * (the near row) and look/look (the haze colour) sections and the near content files, each hash-verified, without admitting
 * the whole product (the near tier admitted it, and the cell drew nothing until it finished). The near row's cost is checked
 * against the index's files before any content is read. Null when the slug has no shardfile or no near content (its near
 * view is the baked folder's).
 */
export function readGridShardfileNear(slug: string): Promise<GridShardfileNear | null> {
  const manifest = findShard(slug), descriptor = manifest?.shardfile;
  if (descriptor === undefined) return Promise.resolve(null);
  const behind = behindZoneRead(slug); if (behind !== undefined) return behind;
  const url = new URL(descriptor, location.href);
  return readGridFolderNear(url.href, slug, browserShardfileOptions(new URL('.', url).href, true));
}
/** A shardfile near view's rows and a verified reader for its near content files. */
export interface GridShardfileNear { readonly rows: ShardfileNearRows; readonly read: (ref: string) => Promise<Uint8Array> }
/** `readGridShardfileNear` for one product URL (null: no near content). */
export async function readGridFolderNear(url: string, identity: string, options: FolderOptions): Promise<GridShardfileNear | null> {
  const at = await readGridFolderIndex(url, identity, options);
  const tiles = await readGridSection(at, 'world/tiles'), near = tiles === null ? undefined : v.parse(nearRow, tiles).near;
  if (near === undefined || near.content.length === 0) return null;
  const look = await readGridSection(at, 'look/look'), fog = look === null ? null : v.parse(farRows.look, look).look.keys[0]?.fog.colour ?? null;
  // the index's file rows as the shardfile's (outputIndex assembleOutputFields): tile and bin blobs are binary files
  const files = at.index.files.filter(row => row.commons !== true).map(({ path: _path, name: _name, tier: _tier, variantOf: _variant, commons: _commons, jsonSchema: _schema, kind, ...rest }) =>
    Object.assign(rest, { kind: kind === 'tile' || kind === 'bin' ? 'binary' as const : kind }));
  const rows: ShardfileNearRows = { near, fog, inventory: { files, requires: at.index.requires } };
  const read = (ref: string): Promise<Uint8Array> => {
    const file = at.index.files.find(row => row.hash === ref && row.commons !== true);
    if (file === undefined || !near.content.includes(ref)) return Promise.reject(new Error('Undeclared grid near file'));
    return readGridFolderFile(at, outputBlobPath(file), ref, file.compressed);
  };
  return { rows, read };
}

/** Equal catalogue copies share edge metadata; full product admission stays on the ordinary approach path. */
export function gridShardfileEdges(slug: string, owner: GridFolderOwner): Promise<GridEdges> | null {
  const manifest = findShard(slug), descriptor = manifest?.shardfile;
  if (descriptor === undefined) return null;
  if (owner.scope.disposed) return Promise.reject(new Error('Grid edge page disposed'));
  const behind = behindZoneRead(slug); if (behind !== undefined) return behind;
  let cache = edges.get(owner.allocator);
  if (cache === undefined) {
    cache = { ready: new ResidentByteCache(CACHE_BYTE_LIMITS.gridEdges), reads: new Map() };
    edges.set(owner.allocator, cache);
    owner.scope.onDispose(() => { edges.delete(owner.allocator); });
  }
  const { ready, reads } = cache, cached = ready.get(slug);
  if (cached !== undefined) return Promise.resolve(cached);
  const previous = reads.get(slug);
  if (previous !== undefined) return previous;
  const url = new URL(descriptor, location.href);
  const pending = readGridEdges(url.href, slug, browserShardfileOptions(new URL('.', url).href, true)).then(({ value, bytes }) => {
    if (!owner.scope.disposed) keepGridDocument(ready, slug, value, bytes);
    return value;
  }).finally(() => { reads.delete(slug); });
  reads.set(slug, pending);
  return pending;
}

/** Cached source and retained JSON for metadata policy; this lease does not borrow or refill binary inputs. */
export interface GridFolderMetadata {
  readonly admitted: AdmittedFolder; readonly options: FolderOptions; release: () => void;
}
/** One admitted product and the options its assets resolve against (ClientAssets reads further tiles through them). */
export interface GridFolder extends GridFolderMetadata {
  readonly reader: ClientAssets;
  /** Refill the admitted tier's transport under the existing input claim, before construction. */
  readonly prepareInputs: (signal: AbortSignal) => Promise<FolderInputLease>;
  /** End synchronous preparation while retaining the page's source/decoded-view owner. */
  releaseInputs: () => Promise<void>;
}
interface CachedGridFolder { readonly admitted: AdmittedFolder; readonly options: FolderOptions; readonly inputs: FolderInputs }
/** One page allocator owns its product cache; consumers release only after their source/transport references are gone. */
export interface GridFolderOwner { allocator: ResidencyAllocator; scope: { readonly disposed: boolean; onDispose: (dispose: () => void) => void } }

const priorities = new WeakMap<ResidencyAllocator, GridAdmissionPriority>();
function admissionPriority(owner: GridFolderOwner): GridAdmissionPriority {
  let priority = priorities.get(owner.allocator);
  if (priority === undefined) {
    priority = new GridAdmissionPriority(); priorities.set(owner.allocator, priority);
    const held = priority;
    owner.scope.onDispose(() => { held.dispose(); priorities.delete(owner.allocator); });
  }
  return priority;
}
/** Actual region preparation retains read priority over speculative products on the same page. */
export function prioritizeGridFolder(slug: string, owner: GridFolderOwner): () => void {
  if (owner.scope.disposed) throw new Error('Grid product page disposed');
  return admissionPriority(owner).hold(slug);
}

const products = new WeakMap<ResidencyAllocator, FolderLeases<CachedGridFolder>>();
const postCosts = new WeakMap<ResidencyAllocator, GridPostCosts>();

// Track each wire once even when concurrent runtime decoders release the same file later.
export function accountTransportRelease(admitted: AdmittedFolder, releaseBytes: (bytes: number) => void, retained: (ref: string) => boolean = () => false): void {
  const charged = new Map(admitted.source.files.map(file => [file.hash, file.compressed]));
  for (const key of ['releaseTransport', 'releasePreparedTransport'] as const) {
    const release = admitted[key]; if (release === undefined) continue;
    admitted[key] = async (refs, reread) => {
      const released = await release(refs, reread); let bytes = 0;
      for (const ref of released) {
        if (key === 'releaseTransport' && retained(ref)) continue;
        bytes += charged.get(ref) ?? 0; charged.delete(ref);
      }
      releaseBytes(bytes); return released;
    };
  }
}
/** The page's admitted post stack costs (SF59): every product admitted on `allocator` records its own (placement sums them per adjacent pair, `postPairs.ts`). */
export function gridPostCosts(allocator: ResidencyAllocator): GridPostCosts {
  let costs = postCosts.get(allocator);
  if (costs === undefined) { costs = new GridPostCosts(); postCosts.set(allocator, costs); }
  return costs;
}
/** The slug's admitted data or native runtime declaration; runtime entry still requires a separate regional factory. */
export function gridShardfileFolder(slug: string, owner: GridFolderOwner, mode?: { readonly signal?: AbortSignal; readonly files?: readonly string[] }): Promise<GridFolder> | null;
export function gridShardfileFolder(slug: string, owner: GridFolderOwner, mode: 'metadata' | 'optional-metadata'): Promise<GridFolderMetadata> | null;
export function gridShardfileFolder(slug: string, owner: GridFolderOwner, mode?: 'metadata' | 'optional-metadata' | { readonly signal?: AbortSignal; readonly files?: readonly string[] }): Promise<GridFolder | GridFolderMetadata> | null {
  const manifest = findShard(slug), descriptor = manifest?.shardfile;
  if (descriptor === undefined) return null;
  if (owner.scope.disposed) return Promise.reject(new Error('Grid product page disposed'));
  let cache = products.get(owner.allocator);
  // The approach borrows an existing product; first admission remains a real owner.
  if (typeof mode === 'object' && mode.signal !== undefined && (mode.signal.aborted || cache?.has(slug) !== true)) return null;
  if (cache === undefined) {
    cache = new FolderLeases(owner.allocator, 'grid'); products.set(owner.allocator, cache);
    const owned = cache;
    owner.scope.onDispose(() => { owned.dispose(); products.delete(owner.allocator); });
  }
  const heldCache = cache, optional = mode === 'optional-metadata' || typeof mode === 'object' && mode.signal !== undefined;
  const acquire = (): Promise<GridFolder | GridFolderMetadata> => heldCache.acquire(slug, async (reserve, releaseBytes) => {
    const url = new URL(descriptor, location.href), original = browserShardfileOptions(new URL('.', url).href, true);
    const priority = admissionPriority(owner), content = original.cache, present = content?.verifiedPresent, verified = content?.verifiedAsset,native=original.buildRead;
    const options: FolderOptions = { ...original, memory: owner.allocator.memory,
      fetch: address => priority.read(slug, () => original.fetch(address)),
      ...(native===undefined?{}:{buildRead:(address,bytes,read,hash,fetchPriority)=>priority.read(slug,()=>native(address,bytes,read,hash,fetchPriority))}),
      ...(content === undefined ? {} : { cache: { ...content,
        product: base => priority.read(slug, () => content.product(base)),
        asset: (base, hash) => priority.read(slug, () => content.asset(base, hash)),
        ...(verified === undefined ? {} : { verifiedAsset: (hash: string) => priority.read(slug, () => verified(hash)) }),
        ...(present === undefined ? {} : { verifiedPresent: (hash: string, bytes: number) => priority.read(slug, () => present(hash, bytes)) }),
      } }),
    };
    // QA 11-25 row 109: the page's own home was read and parsed under its catalogue manifest before the grid opened (the same
    // descriptor); admit that source rather than read and parse its descriptor and sections a second time
    const installed = options.buildRead===undefined || manifest===undefined ? undefined : manifestAdmittedSource(manifest);
    const input = installed ?? (options.buildRead===undefined
      ? await readIndexBytes(await boundedResponse(await options.fetch(url.href), limits.sourceBytes), options)
      : await readFolderDescriptor(options,url));
    // GC9: the runtime-only wires released below are never read here (one zone's read fetched and hashed ~1,500 files twice)
    const admitted = await timeClientPreparation(slug, 'product.read', () => admitFolder(input, { ...options, reserve, deferred: source => neighbourFolderFilesPaced(source, options.pause) }));
    // GC9: the files admission left unread stay selected inputs (approach and tile admissions read them back by name)
    const selectedInputs = [...admitted.assets.keys(), ...admitted.unread ?? []];
    // admission already refused a stack past the budget on its own; the cost is what placement sums per adjacent pair
    gridPostCosts(owner.allocator).record(slug, folderPostCost(admitted.source, (hash) => admitted.assets.get(hash)));
    const preparation: { inputs?: FolderInputs } = {};
    accountTransportRelease(admitted, releaseBytes, ref => preparation.inputs?.retains(ref) === true);
    // Drop runtime-only wires before neighbours can copy their map. Entered product.file() reads the
    // same immutable bytes from cache or network; host-declared materials/skins/sim inputs stay available.
    const refs = await neighbourFolderFilesPaced(admitted.source, options.pause), unpin = options.cache?.pin?.(refs);
    try { await admitted.releaseTransport?.(refs, 'cache-or-fetch'); }
    finally { unpin?.(); }
    let generation = 0;
    // Lazy graph-file compilation still has a synchronous JSON contract. Its
    // bounded JSON subset remains charged; meshes, textures and Wasm rehydrate.
    const keep = new Set(admitted.source.files.filter(graphFileCandidate).map(file => file.hash));
    const inputs = new FolderInputs(admitted, options, (bytes, speculative) => {
      if (owner.scope.disposed) throw new Error('Grid product page disposed');
      const request = { id: `product-input:grid:${slug}:${++generation}`, category: 'product' as const, owner: 'grid', bytes, distance: 0, needed: true };
      const claim = speculative ? owner.allocator.reserveIfFits(request) : owner.allocator.reserve(request);
      if (claim === null) { if (speculative) throw new ApproachInputsDeferredError(); throw new Error('Product input residency admission deferred'); }
      return claim;
    }, keep, selectedInputs);
    preparation.inputs = inputs;
    return { admitted, options, inputs };
  }, optional).then(async lease => {
    try {
      const { admitted, options, inputs } = lease.value;
      if (mode === 'metadata' || mode === 'optional-metadata') {
        await inputs.releaseUnused();
        if (owner.scope.disposed) throw new Error('Grid product page disposed during metadata');
        return { admitted, options, release: lease.release };
      }
      const input = await (typeof mode === 'object' ? mode.signal === undefined ? mode.files === undefined ? inputs.acquire() : inputs.acquireFiles(mode.files) : inputs.acquireTransport(mode.signal, mode.files) : inputs.acquire());
      if (owner.scope.disposed) { await input.release(); throw new Error('Grid product page disposed during preparation'); }
      let live = true;
      const close = async (): Promise<void> => {
        try { await input.release(); }
        catch (error) { console.warn('[grid] product input release:', error); }
        finally { lease.release(); }
      };
      return { admitted: { ...admitted, assets: input.assets }, options, reader: inputs.reader,
        prepareInputs: signal => inputs.acquireTransport(signal), releaseInputs: input.release, release: () => {
        if (!live) return; live = false;
        void close();
      } };
    } catch (error) { lease.release(); throw error; }
  });
  return optional ? acquire() : retryOptionalAdmission(acquire);
}
/** Required demand can join an optional loader after its reservation declined.
 * Retry that typed deferral once; every other refusal keeps its identity. */
async function retryOptionalAdmission<T>(acquire: () => Promise<T>): Promise<T> {
  try { return await acquire(); }
  catch (error) { if (!(error instanceof ApproachInputsDeferredError)) throw error; return acquire(); }
}
