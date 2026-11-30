// oxlint-disable-next-line import/no-nodejs-modules -- A room keeps the pack parts it has read on its own disk (E7.3).
import { createHash, randomUUID } from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- A room keeps the pack parts it has read on its own disk (E7.3).
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
// oxlint-disable-next-line import/no-nodejs-modules -- A room keeps the pack parts it has read on its own disk (E7.3).
import { join } from 'node:path';
// oxlint-disable-next-line import/no-nodejs-modules -- `fetch` undoes `br` only where the origin says it is `br`, and a stored `.pack.br` may not.
import { brotliDecompressSync } from 'node:zlib';
import type { Rapier } from '@wildshard/engine/physics/rapier';
import type { HeadlessRuntimeInput } from '../headlessRuntime';
import type { GridCollisionStrip } from '@wildshard/engine/game/grid/gridCollision';
import { readGridCollisionPack, readServerFolder, readServerHeader, type CookedServerSource, type ServerRead } from '../standalone/serverFolder';
import * as v from 'valibot';
import { cookedIndexKey } from '@wildshard/engine/game/shardfile/cookedPackPaths';
import type { ReleaseFile } from '../../../shared/host/releaseRows';
import { readPlatformItemCatalogue, type PlatformItemCatalogue } from '@wildshard/engine/game/loot/platformCatalogue';
import { admitLedgerRewards, type LedgerCatalogueItem } from '@wildshard/engine/game/ledger';

/** What a reader counts, so a boot can say where its bytes came from. */
export interface PackReads { fetched: number; fetchedBytes: number; cached: number; refused: number }
/** How a reader is built. */
export interface PackReaderOptions {
  /** Where the bytes are: `https://…`, or a `file:` folder laid out the same. */
  readonly origin: string;
  readonly cooked?: CookedServerSource;
  /** Where parts are kept, one folder per part's SHA-256. */
  readonly cache: string;
}
/** RETIRE-PACKS-BUCKET RP5 (J555): a room reads only the cooked store (`PACK_ORIGIN`), each shard at its signed cook address. */
export interface RoomPackOptions extends PackReaderOptions { readonly cooked: CookedServerSource }
interface ReleaseCook {
  readonly cook?: {readonly version: string; readonly hash: string};
  readonly shards: readonly {readonly slug: string; readonly shardVersion?: string; readonly hash?: string}[];
}

/** The signed placement can advance a slug after the signed release named its initial upload. RP5: a release that names no cook names
 *  nothing a room can read, and `origin` is the cooked store's address (`PACK_ORIGIN`). */
export function releaseCookedPack(release: ReleaseCook, slug: string, placed?: {readonly hash?: string; readonly shardVersion?: string}, origin?: string): CookedServerSource {
  if (release.cook === undefined) throw new Error(`The release names no cook, and a room reads only the cooked store (${slug})`);
  const {version: cookVersion, hash: cookHash} = release.cook;
  const slugOf = (name: string): string => name.replace(/^_/u, '');
  const current = release.shards.find(row => slugOf(row.slug) === slugOf(slug) && (placed?.hash === undefined || row.hash === placed.hash));
  const hash = placed?.hash ?? current?.hash, shardVersion = placed?.shardVersion ?? current?.shardVersion;
  if (shardVersion === undefined) {
    throw new Error(`Signed cook address is incomplete for ${slug}`);
  }
  const ref = {slug: slugOf(slug), shardVersion, cookVersion, cookHash};
  cookedIndexKey(ref);
  return {ref, ...(hash === undefined ? {} : {hash}), ...(origin === undefined ? {} : {origin})};
}
const RawVersions = v.object({shardfiles: v.array(v.object({hash: v.string(), shard: v.optional(v.string()), shardVersion: v.optional(v.string())}))});

/** A catalogue cell's activation can precede a placement row. Read its exact raw identity from the API. */
export async function readRawShardVersion(api: URL, slug: string, hash: string): Promise<string> {
  const url = new URL('/api/shardfiles', api);
  const response = await fetch(url, {redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000)});
  if (!response.ok) { await response.body?.cancel(); throw new Error(`Shardfile versions answered ${response.status}`); }
  const {shardfiles} = v.parse(RawVersions, await response.json());
  const version = shardfiles.find(row => row.hash === hash && row.shard === slug.replace(/^_/u, ''))?.shardVersion;
  if (version === undefined) throw new Error(`Missing raw shardVersion for ${slug}`);
  return version;
}
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const originBytes = async (url: URL, path: string, origin: string): Promise<Uint8Array> => {
  // A book's paths start at its origin, and a `file:` URL's root is the disk's.
  if (url.protocol === 'file:') return new Uint8Array(await readFile(new URL(path.replace(/^\//u, ''), origin.endsWith('/') ? origin : `${origin}/`)));
  // PACKS-CDN PC3: ask for `br` only. The CDN's cache key ignores Accept-Encoding, so a request without `br` (Node's
  // default over plain HTTP is `gzip, deflate`) would park a decoded copy at the edge that browsers then get
  // re-compressed. Pinned here, not left to Node's default. `fetch` undoes `br` itself.
  const response = await fetch(url, { headers: { 'accept-encoding': 'br' } });
  if (!response.ok) throw new Error(`Missing server input ${path}`);
  return new Uint8Array(await response.arrayBuffer());
};
/** What is left of a part once `br` is undone, if `br` is still on it. */
function undone(bytes: Uint8Array, hash: string): Uint8Array {
  if (sha256(bytes) === hash) return bytes;
  try { const open = new Uint8Array(brotliDecompressSync(bytes)); return sha256(open) === hash ? open : bytes; } catch { return bytes; }
}

/** E7.3: `ServerRead` for a Node room: the book from the origin each boot, and each part from `cache` if it still hashes true. No `location`, no `caches`. */
export function packRead(options: PackReaderOptions, reads: PackReads): ServerRead {
  return async (url, path, hash) => {
    if (hash === undefined) return originBytes(url, path, options.cooked?.origin ?? options.origin);
    const folder = join(options.cache, hash), file = join(folder, 'body');
    const kept = await readFile(file).catch(() => null);
    if (kept !== null) {
      if (sha256(kept) === hash) { reads.cached++; return new Uint8Array(kept); }
      reads.refused++; // a cached byte went bad: this copy is refused, and the network's stands in
      await rm(file, { force: true });
    }
    const body = undone(await originBytes(url, path, options.cooked?.origin ?? options.origin), hash);
    if (sha256(body) !== hash) throw new Error(`Server input hash mismatch: ${path}`);
    reads.fetched++; reads.fetchedBytes += body.byteLength;
    await mkdir(folder, { recursive: true });
    const parked = `${file}.${randomUUID()}.tmp`;
    try { await writeFile(parked, body, { flag: 'wx' }); await rename(parked, file); }
    finally { await rm(parked, { force: true }); }
    return body;
  };
}
/** GC15: the road's strips, from its build's grid pack. PV25, RP5: its book (`assets/spawn/server-<build>.json`) is in the cooked store. */
export function readPackGrid(build: string, options: PackReaderOptions, reads: PackReads): Promise<readonly GridCollisionStrip[]> {
  return readGridCollisionPack(new URL('shards/', options.origin.endsWith('/') ? options.origin : `${options.origin}/`).href, build, packRead(options, reads));
}
/** ONE-FORMAT OF31h2: one shard's header through its build's book, read before any worker boots for what it declares about its worker. */
export function readPackHeader(slug: string, build: string, options: RoomPackOptions, reads: PackReads): Promise<unknown> {
  return readServerHeader(new URL(`shards/${slug}/`, options.origin.endsWith('/') ? options.origin : `${options.origin}/`).href, build, packRead(options, reads), options.cooked);
}
/** One shard's server inputs, through its cook index in the cooked store (RP5), `hash` the upload a placement names (SA47). */
export async function readPackFolder(slug: string, build: string, rapier: Rapier, options: RoomPackOptions, reads: PackReads, hash?: string, catalogue: readonly LedgerCatalogueItem[] = [], exactHash?: boolean): Promise<HeadlessRuntimeInput> {
  const input = await readServerFolder(new URL(`shards/${slug}/`, options.origin.endsWith('/') ? options.origin : `${options.origin}/`).href, () => build, packRead(options, reads), rapier, undefined, hash, undefined, false, exactHash, options.cooked);
  admitLedgerRewards(input.shard.ledger, catalogue);
  return { ...input, catalogue };
}
/** Q37: the signed release selects these bytes; an old release has no catalogue grants. */
export async function readReleaseItems(reference: ReleaseFile['items'], options: PackReaderOptions, reads: PackReads): Promise<PlatformItemCatalogue['items']> {
  if (reference === undefined) return [];
  const root = options.origin.endsWith('/') ? options.origin : `${options.origin}/`;
  const body = await packRead(options, reads)(new URL(reference.path, root), reference.path, reference.sha256);
  if (body.byteLength !== reference.bytes) throw new Error('Item catalogue byte count mismatch');
  return readPlatformItemCatalogue(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))).items;
}
