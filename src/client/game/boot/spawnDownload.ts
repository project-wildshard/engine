import type {CookedPartMember} from '@wildshard/engine/boot/tables';
import {checkedCookedMember} from '../../../shared/game/shardfile/cookedPackPaths';
import {joinSpawnManifest, packsBookPath, readSpawnCodeList, spawnCode, readSpawnManifest, readSpawnManifestAddress, type SpawnManifest, type SpawnManifestAddress, type SpawnPart} from '../../../shared/game/shardfile/spawnManifest';
import {assetCacheName} from '@wildshard/engine/pwa/cacheNames';
import {jsonSlot} from '@wildshard/engine/saves/slots';
import { bootMark,bootProgress,bootTiming,downloadShown } from '@wildshard/engine/boot/timing';
import { beginLoadingWait, finishLoadingWait } from '@wildshard/engine/boot/loadingWaits';
import { diagnosticNow } from '@wildshard/engine/core/clock';
import { Scope } from '@wildshard/engine/app/scope';
import { clearFailure, showFailure } from '@wildshard/engine/telemetry/runtime';
import {bootBankText, contentURL, cookedMember, cookedObjectURL, isContentOrigin, pageURL} from '@wildshard/engine/boot/contentBase';
import { clearDownloadGiveUp, noteDownloadGiveUp } from '@wildshard/engine/boot/downloadGiveUp';
import { readByDefault, scratchReader } from '@wildshard/engine/boot/scratchReader';
import { lentResponse, loadGc } from '@wildshard/engine/boot/lentBody';
import { adoptBuffer } from '@wildshard/engine/core/ownedBuffer';
import { CACHE_BYTE_LIMITS, ResidentByteCache } from '@wildshard/engine/core/memoryBudget';
import { memoryAttribution } from '@wildshard/engine/core/memoryAttribution';
import {bareSlug} from '../../../shared/game/grid/catalogueSlot';
import {behindRooms, looseSlug, placedLoose, placedSpawn} from './placedSpawn';
import {leaveForRoomsRevision} from './roomsAhead';
import {useZoneDownloadListing, useZoneScoreSetAdoption} from '@wildshard/engine/boot/zoneAssets';
import {blobKtx2Hash} from '../../../shared/game/shardfile/tableTextureRefs';

/** This leaf statically imports no engine, renderer or worker. The title can start it on
 * the tap; Loading later adopts the same progress rather than recounting IO. */
export interface SpawnDownloadSnapshot {
  /** False while native cache presence is unresolved; zero is not yet an observed transfer fact. */
  readonly progressKnown?: boolean;
  /** Compressed representation facts for text only; decoded reads keep their original bounds/progress. */
  readonly wire?: {readonly totalBytes: number; readonly completedBytes: number; readonly cachedBytes: number;
    /** DL21: wire bytes of files still arriving (pro rata to their chunks), so the card's MB moves as bytes stream */
    readonly arrivingBytes?: number};
  readonly totalBytes: number; readonly completedBytes: number; readonly cachedBytes: number;
  readonly filesTotal: number; readonly filesDone: number; readonly complete: boolean; readonly error: string | null;
  /** Bytes streamed so far, verified or not: progress for the stuck-boot watch, never shown as downloaded. */
  readonly streamedBytes?: number;
  /** DL20: on the packs path, parts read and failed reads of a part; from the manifest on, so a fully cached packed boot
   *  reports zeros, not nothing. A part has no loose copy to fall back on, so `fallbackFiles` and `fetched` stay 0: they
   *  are the telemetry record's fields, kept while stored outcomes replay. */
  readonly parts?: {readonly parts: number; readonly failed: number; readonly fallbackFiles: number; readonly fetched: number};
}
/** DL20: one foreground boot's download, once settled: the telemetry denominator (every boot, cached or downloaded,
 *  failed or cancelled), its part counts when packed. */
export interface SpawnOutcome {
  /** this outcome's own id: delivery is at least once (a stored outcome replays until a session confirms it), so telemetry
   *  counts each id once */
  readonly id: string;
  readonly level: string; readonly outcome: 'complete' | 'failed' | 'cancelled'; readonly packs: boolean;
  readonly parts: number; readonly failed: number; readonly fallbackFiles: number; readonly fetched: number;
}
export interface SpawnDownloadPorts {
  readonly fetch: (url: string, signal: AbortSignal, init?: RequestInit) => Promise<Response>;
  readonly cached: (url: string) => Promise<Response | undefined>;
  /** Native bulk metadata only: returned URLs must have complete 200 bodies. */
  readonly present?: (urls: readonly string[]) => Promise<ReadonlySet<string>>;
  /** First install has no controller. Publish into the same worker cache. */
  readonly store?: (url: string, response: Response) => Promise<void>;
  /** DL5 (Debug 'Loading: runtime packs', default off): read the manifest's parts instead of their loose files. */
  readonly packs?: boolean;
  /** Publish one part member under its own URL, whatever controls the page: members never pass the worker. */
  readonly keep?: (url: string, response: Response) => Promise<void>;
  /** PLAY-IN-30S TP18: check a part member against its listed sha256 and, when `keep`, publish it as `keep` would, off the
   *  page thread (`memberLanding.worker.ts`). Undefined: no worker here, so the page checks and keeps it itself. */
  readonly land?: (row: MemberRow, member: Uint8Array<ArrayBuffer>) => Promise<MemberLanding | undefined>;
  /** Runtime packs: the manifest must be a whole-level one, which always carries its part table (sp-x9). */
  readonly whole?: boolean;
  /** A non-authoritative packed-member hint. Every member still passes its own native response/length check. */
  readonly held?: {readonly read: () => Promise<HeldParts>; readonly write: (index: HeldParts) => Promise<void>};
  /** SF29: on a page no worker controls, a code file the page's own module loader reads: one it already read, or optional
   *  code it imports on demand. A fetch of it does not hit the loader's HTTP cache entry in WebKit, nor the loader a
   *  fetch's (each request is keyed apart), so the download leaves it to the loader; the worker precaches it once it
   *  controls a page (DL1). */
  readonly loaded?: (url: string) => boolean;
}
export type HeldParts = Readonly<Record<string, readonly string[]>>;
/** A part member handed to `SpawnDownloadPorts.land`: its URL, listed sha256 and content type, and whether to keep it. */
export interface MemberRow {readonly url: string; readonly hash: string; readonly type: string; readonly keep: boolean}
/** What `land` did: whether the bytes matched, whether they were kept, and why a keep threw (`quota`: a full disk). */
export interface MemberLanding {readonly match: boolean; readonly kept: boolean; readonly failure?: string; readonly quota?: boolean}

/** DL5: part members by their exact URL until control, so this page's own reads of them (product reads, engine
 * fetches) are answered from the part instead of the network. A member that failed is null and reads fall through. */
const members = new Map<string, Promise<Uint8Array<ArrayBuffer> | null>>();
/** DL13's default-path slice (DL22): before the worker controls the page, its reads of a file the spawn download stored go
 * to the network again (the page's HTTP cache evicted them: one zone re-fetched 25.4 MB before control). Until control, a GET
 * of a stored URL is answered from that same store. */
const storedUrls = new Map<string, {readonly bytes: number; readonly hash: string}>();
let storeRead: ((url: string) => Promise<Response | undefined>) | null = null;
/** mini QA 2026-11-17 row 19 (Jake's iPhone 17 Pro killed one zone's page right after the shaders step, staging v0.1.36): a member
 *  the store also holds, by URL. Its bytes leave `members` on its first read, and every one before the shaders step
 *  (dropStoredSpawnMembers), so its part can go: kept until control, one zone's 48 parts held 106.5 MB through compile and the
 *  first frames. A later read is the store's copy, checked against the manifest (storedUrls). */
const keptSpawnMembers = new Map<string, {readonly bytes: number; readonly hash: string}>();
/** The member's bytes leave the page; its reads go to the store. False when the store does not hold it. */
function dropKeptMember(url: string): boolean {
  const kept = keptSpawnMembers.get(url);
  if (kept === undefined || storeRead === null) return false;
  keptSpawnMembers.delete(url); members.delete(url); storedUrls.set(url, kept);
  return true;
}
/** QA 19: before the shaders step, every member the store holds leaves memory (its part with it). The count dropped. */
export function dropStoredSpawnMembers(): number {
  let dropped = 0;
  for (const url of keptSpawnMembers.keys()) if (members.has(url) && dropKeptMember(url)) dropped++;
  return dropped;
}
/** Members whose bytes this page still holds (tests, diagnostics). */
export function heldSpawnMembers(): number { return members.size; }
let layer: typeof fetch | null = null;
/** The network beneath the first layer. The download reads only through it, never through `window.fetch`: a layer
 *  installed later (the byte counter's texture-pack reads) can wrap this one, and a request of the download's that
 *  entered such a reader would come back here under the reader's own signal and wait for itself (sp-x2's review). */
let beneath: typeof fetch | null = null;
const downloadFetch = (): typeof fetch => beneath ?? fetch;
/** DL11: loading overlaps the download. The running job's file waits (each listed file's download, true once it is
 *  stored), so a page read of a listed file waits for that file, not the whole set. One map per job, current only from its
 *  listing until it fails, is cancelled or control releases it: a cancelled job's waits never answer for the next job
 *  (wildshard-new, after sp-x2's re-review). The download's own requests (by their abort signal) pass straight through. */
let jobWaits: ReadonlyMap<string, Promise<boolean>> | null = null;
/** DL11: the running job's demand: a page read waiting on a listed file the job has not started moves it to the front of
 *  the job's queue, so a loader never waits behind the rest of the set (one zone's boot tables were 649th of 651: setup waited
 *  86 s for them on the phone link). Set and cleared with `jobWaits`. */
let jobDemand: ((url: string) => void) | null = null;
/** DL11: the current job's listed URL for each of its files by origin and path (`/assets/card-C8hPt5PZ.jpg` →
 *  `…?v=bf08299f`). A page read of the bare path is that file: keyed by the listed URL only, one zone's card art read as
 *  unlisted and held the sky step until the whole set landed (89 s). Owned by its job (sp-x2's review of c7e739c346):
 *  current from the job's listing, replaced by the next job's, dropped when its job fails or is cancelled, kept after a
 *  completed job until control. */
let jobPaths: ReadonlyMap<string, string> | null = null;
/** DL25: every file a download of this page has listed, by origin and path, and past control: the server worker's reads carry
 *  no `?v=`, and may come after control has released the members. A row only says where to look; each read checks the bytes. */
const pageFiles = new Map<string, HeldFile>();
interface HeldFile {readonly url: string; readonly bytes: number; readonly hash: string; readonly read: (url: string) => Promise<Response | undefined>}
const ownSignals = new WeakSet<AbortSignal>();
/** DL11 slice 4: parts read at once in the queue's order. PLAY-IN-30S TP11: two left a 20 MB/s link half idle (each lane
 *  stopped reading while it hashed and kept a member); four keep it full, largest first. */
const PART_LANES = 4;
/** TP11: a part a page read waits on starts at once on a lane of its own, at most this many beside the queue's lanes. */
const DEMAND_LANES = 2;
/** DL20: reads of one part before the download fails: the first, then two past the HTTP cache. */
const PART_READS = 3;
const PART_PAUSE_MS = 1000;
/** The wait before a part's last read. A cancelled job's next read refuses at once, and its `ready` never waited for this. */
const partPause = (): Promise<void> => new Promise(resolve => { AbortSignal.timeout(PART_PAUSE_MS).onabort = () => { resolve(); }; });
/** SB28: the device says it has no network (a page with no `navigator` is never offline). */
const deviceOffline = (): boolean => typeof navigator !== 'undefined' && !navigator.onLine;
/** SB28: the longest one offline wait holds a part's read before the read counts after all. */
const OFFLINE_WAIT_MS = 120_000;
/** SB28: true when the device is back online or the job is cancelled; false when OFFLINE_WAIT_MS passed still offline. */
const backOnline = (signal: AbortSignal): Promise<boolean> => new Promise(resolve => {
  if (!deviceOffline() || signal.aborted || typeof window === 'undefined') { resolve(true); return; }
  const scope = new Scope('spawn-part-offline'), done = (back: boolean): void => { scope.dispose(); resolve(back); };
  scope.listen(window, 'online', () => { done(true); }); scope.listen(signal, 'abort', () => { done(true); });
  scope.timeout(OFFLINE_WAIT_MS, () => { done(false); });
});
/** While the entry's download runs, a level read it does not list (a loader reading a file its set lacks) waits for the
 *  whole set, as every read did before DL11. Level reads: `/shardfiles/` and `/assets/` content, not spawn files, boot
 *  tables or code. The shell's art loads through `<img>`, which no fetch layer sees. */
let unlistedWait: Promise<void> | null = null;
/** TP14: the zone the held download is for. */
let unlistedSlug: string | null = null, unlistedKnown = false;
/** TP14: a zone's file (its `shardfiles/` folder, or an `/assets/` folder named for a zone), which the download might yet
 *  serve from a part; any other unlisted page read is the engine's own (one zone's 9 grid strip meshes, a pickup's baked bin),
 *  which no part holds, so holding it for the whole set only stalled its step until the last byte (4.7 s at phone speed). */
function zoneFile(path: string): boolean {
  if (path.startsWith('/shardfiles/')) return true;
  const folders = path.split('/').slice(2, -1);
  return folders.some(folder => (unlistedSlug !== null && bareSlug(folder) === unlistedSlug) || cookedZoneSlug(folder));
}
/** PLAY-IN-30S TP3: the entry's download is listed (its manifest read), or settled. A level read that comes before the listing
 *  waits for it, then for its own file: one zone's selected discovery read came 0.6 s into the boot, before the manifest, and sat
 *  behind the whole set (33.2 s of Jake's 34.3 s Start; 7.6 s of a local 8.2 s). Only a file the listing lacks waits for the set. */
let unlistedListing: Promise<void> | null = null;
/** LD2: warm checks still running (a listed read waits on its own lookup while one is). */
let checksOpen = 0;
/** DL21 (sp-o1): a read held for the whole set is what its step truly waits on, so the card names it ('Spawn download ·
 *  n of m MB', not the first file of the step). This leaf imports no engine: the composition root lends the wait registry. */
let holdObserver: ((held: Promise<void>, path: string) => Promise<void>) | null = null;
export function observeSpawnHolds(observe: (held: Promise<void>, path: string) => Promise<void>): void { holdObserver = observe; }
const levelRead = (path: string): boolean => /^\/(?:shardfiles\/|assets\/(?!spawn\/|boot-tables-))/u.test(path) && !/\.(?:js|mjs|css|map)$/u.test(path);
const TYPES: Readonly<Record<string, string>> = {json: 'application/json', glb: 'model/gltf-binary', wasm: 'application/wasm',
  ktx2: 'image/ktx2', bin: 'application/octet-stream', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  gif: 'image/gif', avif: 'image/avif', svg: 'image/svg+xml'};
const typeOf = (url: string): string => TYPES[/\.([a-z0-9]+)(?:\?|$)/u.exec(url)?.[1] ?? ''] ?? 'application/octet-stream';
/** PZ3: a GET of page content, sent to the content base (as is with no base, or for anything else). */
function toContent(input: RequestInfo | URL): RequestInfo | URL {
  const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : input, url = contentURL(new URL(raw, location.href).href);
  if (url === new URL(raw, location.href).href) return input;
  return input instanceof Request ? new Request(url, input) : url;
}
/** A GET of a member URL waits for its bytes, of a listed file for its download, and of a stored URL reads the store;
 *  anything else, a retry, a failed member or a store miss goes to the network. */
function installMemberLayer(): boolean {
  // Installed once per page, and again only if something replaced it (tests do); a page without fetch gets none.
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return false;
  if (layer !== null && window.fetch === layer) return true;
  const native = window.fetch.bind(window);
  // PZ3: a content read the store does not answer goes to the content base; a page URL is the store's key (J138)
  const network: typeof fetch = (input, init) => native(toContent(input), init);
  beneath ??= native;
  layer = async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase(), cache = init?.cache ?? request?.cache;
    const signal = init?.signal ?? request?.signal, own = signal !== undefined && signal !== null && ownSignals.has(signal);
    if ((members.size > 0 || storedUrls.size > 0 || jobWaits !== null || unlistedWait !== null) && !own && method === 'GET' && cache !== 'reload' && cache !== 'no-store') {
      const address = new URL(pageURL(new URL(input instanceof Request ? input.url : input instanceof URL ? input.href : input, location.href).href), location.href);
      const listedAs = (): string => (address.search === '' ? jobPaths?.get(address.origin + address.pathname) : undefined) ?? address.href;
      let url = listedAs();
      // the file's download first: a packed member's bytes are keyed only once its part starts (sp-x2's review)
      let pending = jobWaits?.get(url);
      // TP3: before the entry's listing, a level read waits for the listing, then for its own file
      const listing = unlistedListing;
      if (pending === undefined && listing !== null && unlistedWait !== null && address.origin === new URL(document.baseURI).origin && levelRead(address.pathname)) {
        await (holdObserver?.(listing, `listing:${address.pathname}`) ?? listing); url = listedAs(); pending = jobWaits?.get(url);
      }
      if (pending !== undefined) jobDemand?.(url);
      // LD2: a listed read held while this device's copies are still being checked is named on the card and timeline
      if (pending !== undefined) await (checksOpen > 0 && holdObserver !== null ? holdObserver(pending.then(() => undefined), address.pathname) : pending);
      // TP14: once the listing is known, only a zone's own file waits for the set; an engine file goes to the network now
      else if (unlistedWait !== null && address.origin === new URL(document.baseURI).origin && levelRead(address.pathname)
        && (!unlistedKnown || zoneFile(address.pathname))) {
        // held for the whole set: named on the page's timeline, so a step it stalls shows which file its spawn list is
        // missing (one zone's sky step, DL11)
        const held = performance.mark('wildshard.prepare:unlisted');
        await (holdObserver?.(unlistedWait, address.pathname) ?? unlistedWait);
        performance.measure(`wildshard.prepare:unlisted:${address.pathname}`, {start: held.startTime});
        performance.clearMarks(held.name);
      }
      const bytes = await members.get(url);
      if (bytes !== null && bytes !== undefined) {
        // the Response holds its own copy: a stored member's view into its part goes now (QA 19)
        // IP31: lent, the one copy is the reader's own (the part's view still goes now)
        const answer = loadGc() ? lentResponse(bytes.slice(), typeOf(url)) : new Response(bytes, {status: 200, headers: {'content-type': typeOf(url), 'content-length': String(bytes.length)}});
        dropKeptMember(url);
        return answer;
      }
      const expected = storedUrls.get(url);
      if (expected !== undefined && storeRead !== null) {
        const body = await exactCopy({...expected, url, read: storeRead});
        if (body !== null) return loadGc() ? lentResponse(body, typeOf(url)) : new Response(body, {status: 200, headers: {'content-type': typeOf(url), 'content-length': String(body.byteLength)}});
      }
    }
    if (method !== 'GET' || own) return network(input, init);
    // PZ13: a read of the content base's copy stands for its page URL, whatever folder the base has
    const url = new URL(pageURL(new URL(input instanceof Request ? input.url : input instanceof URL ? input.href : input, location.href).href), location.href);
    if (!isContentOrigin(url.origin)) return network(input, init);
    const member = cookedMember(url.pathname);
    if (member !== undefined) {
      // A retry reaches the origin for its own copy of the part, as before.
      if (cache === 'reload' || cache === 'no-store') {
        return readCookedResponse(url, member, native(member.part, {credentials: 'omit', cache, ...(signal === undefined || signal === null ? {} : {signal})}));
      }
      // QA 11-28 row 2: a cold boot fetched one 2.87 MB desktop part 33 times, once per member read (121 MB of
      // repeats). A member comes from this tier's own part first (read once, its members kept), else from the index's
      // part, which every reader of its members shares.
      // PV22 (11-29): only a part, never the manifest's loose copy: a loose row resolves at the page origin until its zone's
      // cooked objects install, and preview's neighbour headers 404ed there (up to 24 a boot) before the member answered.
      const packed = await partMember(url, false);
      if (packed !== null) return packed;
      return sharedCookedMember(url, member, () => native(member.part, {credentials: 'omit'}), signal ?? undefined);
    }
    // SF11: a cooked zone's file past this page's download (its music, a file past its fence) is read from its part
    if (url.pathname.startsWith('/assets/') && cookedZoneSlug(url.pathname.split('/')[2] ?? '')) return await partMember(url) ?? network(input, init);
    if (!url.pathname.startsWith('/shardfiles/')) return network(input, init);
    const held = await heldPartMember(url);
    if (held !== null) return held;
    // SA48: a slug placed after the build keeps its loose files (its header, DL18) in the cook's store, under its upload
    const loose = storedLoose(url.pathname, url.search);
    // Placed sections live in their whole-level parts, not their loose folder.
    // Ask that verified inventory before an absent loose probe emits a404.
    if (loose !== undefined) { const packed = await partMember(url); if (packed !== null) return packed; }
    const response = loose === undefined ? await network(input, init) : await native(loose, {...(request === undefined ? {} : {signal: request.signal}), ...init});
    if (response.status !== 404 && !/\btext\/html\b/iu.test(response.headers.get('content-type') ?? '')) return response;
    return await partMember(url) ?? response;
  };
  window.fetch = layer;
  return true;
}
/** DL20: a level file whose loose copy left the deploy. Files a home reads in play or past a road crossing are in the home's
 *  whole-level parts and nowhere else, so a page read of one that answers 404 finds its part in the shard's whole manifest,
 *  reads the part once, and keeps its members in the asset cache; the rest of the shard's reads of that part answer there. */
interface PartMembers {readonly base: string; readonly store: Promise<Cache>; readonly files: ReadonlyMap<string, {readonly file: SpawnManifest['files'][number]; readonly part?: SpawnPart; readonly offset: number}>}
type PartFallback = ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
const partTables = new ResidentByteCache<string, PartMembers>(CACHE_BYTE_LIMITS.packedIndexes);
const partTableReads = new Map<string, Promise<PartMembers | null>>(), partReads = new Map<string, Promise<PartFallback>>();
/** Members a part read kept, by path: these never ask the network first. */
const keptMembers = new Set<string>();
/** Verified play-time members whose optional disk publication exhausted quota. */
const memoryPartMembers = new ResidentByteCache<string, Uint8Array<ArrayBuffer>>(CACHE_BYTE_LIMITS.packedFallback);
let partTier: 'phone' | 'desktop' = 'phone';
/** TP11: the whole manifests this page's downloads read, by URL (the last few): a part table reads its manifest from here, not the
 *  network a second time (a phone fetched one zone's 190 KB whole manifest twice a boot). */
const readManifests = new Map<string, SpawnManifest>();
function noteManifest(url: string, manifest: SpawnManifest): void {
  readManifests.delete(url); readManifests.set(url, manifest);
  for (const old of readManifests.keys()) { if (readManifests.size <= 4) break; readManifests.delete(old); }
}
async function partTable(slug: string, tier: 'phone' | 'desktop'): Promise<PartMembers | null> {
  const selected = spawnSelection(slug, 'client', tier, '000');
  if (selected === null || typeof selected.cacheName !== 'string' || typeof caches === 'undefined') return null;
  const address = await packsSelection(slug, 'client', tier, '000');
  if (address === null) return null;
  const manifest = readManifests.get(onPacks(address.url, selected.base)) ?? await (async () => {
    const [response, code] = await Promise.all([downloadFetch()(onPacks(address.url, selected.base)),
      address.code === undefined ? undefined : downloadFetch()(contentURL(new URL(address.code.url, document.baseURI).href))]);
    if (!response.ok || code?.ok === false) { void response.body?.cancel().catch(() => undefined); void code?.body?.cancel().catch(() => undefined); return null; }
    return joinSpawnManifest(readSpawnManifest(await response.json()), code === undefined ? undefined : readSpawnCodeList(await code.json()));
  })();
  if (manifest === null) return null;
  const files = new Map<string, {file: SpawnManifest['files'][number]; part?: SpawnPart; offset: number}>();
  // a file no part holds (a fence file the entry reads loose: one zone's sky, a second zone's cover textures) sits beside the parts
  for (const file of manifest.files) files.set(new URL(file.url, document.baseURI).pathname, {file, offset: 0});
  for (const part of manifest.parts ?? []) for (const [index, offset] of part.members) {
    const file = manifest.files[index]; if (file !== undefined) files.set(new URL(file.url, document.baseURI).pathname, {file, part, offset});
  }
  const cacheName = selected.cacheName, table = { base: selected.base, store: nativeCacheCall(() => caches.open(cacheName)), files };
  // Charge parsed objects, strings and Map entries conservatively from the bounded manifest.
  const bytes = (address.bytes + (address.code?.bytes ?? 0)) * 4 + files.size * 96;
  if (partTables.set(`${tier}/${slug}`, table, bytes)) {
    memoryAttribution.label(table, { owner: partTables.limit.owner, asset: address.url });
    memoryAttribution.allocation(table, 'ram', 'cache-document', bytes, 'estimate');
  }
  return table;
}
function lookupPartTable(slug: string, tier: 'phone' | 'desktop' = partTier): Promise<PartMembers | null> {
  const key = `${tier}/${slug}`, ready = partTables.get(key);
  if (ready !== undefined) return Promise.resolve(ready);
  const pending = partTableReads.get(key);
  if (pending !== undefined) return pending;
  const read = partTable(slug, tier).finally(() => { partTableReads.delete(key); });
  partTableReads.set(key, read);
  return read;
}
/** SF11: the part that holds a zone's file. A page reads a zone's file past its download from that tier's whole level, else
 *  from the other tier's: every mount is in one of them (a phone-only mount in the phone's, cook 1.19.0; any other in the
 *  desktop's), and no pin copies a zone's mounts under public/ any more. A phone Explorer (one zone's sky) or a phone read past a
 *  fence (a second zone's lab textures) reads the desktop part that holds it, as a zone-table page reads its cooked member (PV4). */
async function partRow(slug: string, path: string): Promise<{table: PartMembers; row: NonNullable<ReturnType<PartMembers['files']['get']>>} | null> {
  for (const tier of [partTier, partTier === 'phone' ? 'desktop' : 'phone'] as const) {
    const table = await lookupPartTable(slug, tier), row = table?.files.get(path);
    // TP11: a read the page's own tier does not list is named on the boot timeline (a phone reading a desktop part)
    if (table !== null && row !== undefined) { if (tier !== partTier) bootMark('download:other-tier', {path, tier, part: row.part?.url ?? null}); return {table, row}; }
  }
  return null;
}
function readMembersOf(part: SpawnPart, table: PartMembers): Promise<PartFallback> {
  const held = partReads.get(part.url);
  if (held !== undefined) return held;
  const read = (async () => {
    const response = await downloadFetch()(onPacks(part.url, table.base));
    if (!response.ok) throw new Error(`Spawn part unavailable: ${part.url}`);
    const body = new Uint8Array(await response.arrayBuffer()), store = await table.store;
    if (body.length !== part.bytes) throw new Error(`Spawn part size differs: ${part.url}`);
    let quotaDenied = false;
    const fallback = new Map<string, Uint8Array<ArrayBuffer>>();
    await Promise.all([...table.files].filter(([, row]) => row.part?.url === part.url).map(async ([path, {file, offset}]) => {
      const member = body.slice(offset, offset + file.bytes);
      if (await sha256(member) !== file.hash) throw new Error(`Spawn part member differs: ${part.url}`);
      if (!quotaDenied) {
        try {
          await nativeCacheCall(() => store.put(new URL(path, document.baseURI).href, new Response(member, {headers: {'content-type': typeOf(path), 'content-length': String(member.length)}})));
          keptMembers.add(path); return;
        } catch (failure) {
          if (!isQuota(failure)) throw failure;
          quotaDenied = true; bootMark('download:part-cache-quota');
        }
      }
      fallback.set(path, member);
      if (memoryPartMembers.set(path, member, member.byteLength)) {
        adoptBuffer(member, { owner: memoryPartMembers.limit.owner, asset: path, kind: 'wire' });
      }
    }));
    return fallback;
  })();
  partReads.set(part.url, read);
  const settled = (): void => { partReads.delete(part.url); };
  void read.then(settled, settled);
  return read;
}
function memberResponse(url: URL, bytes: Uint8Array<ArrayBuffer>): Response {
  if (loadGc()) return lentResponse(bytes.slice(), typeOf(url.pathname)); // IP31: one copy, the reader's
  return new Response(bytes, { headers: { 'content-type': typeOf(url.pathname), 'content-length': String(bytes.byteLength) } });
}
/** QA 11-28 row 2: one read of a cooked part at a time, and the last few parts kept, so the readers of its members share it. */
const cookedPartReads = new Map<string, Promise<ArrayBuffer | number>>();
let heldCookedParts = new ResidentByteCache<string, ArrayBuffer>(CACHE_BYTE_LIMITS.cookedParts);
function cookedPartBytes(part: string, read: () => Promise<Response>): Promise<ArrayBuffer | number> {
  const held = heldCookedParts.get(part);
  if (held !== undefined) return Promise.resolve(held);
  const pending = cookedPartReads.get(part);
  if (pending !== undefined) return pending;
  const reading = (async (): Promise<ArrayBuffer | number> => {
    const response = await read();
    if (!response.ok) { void response.body?.cancel().catch(() => undefined); return response.status; }
    const bytes = adoptBuffer(await response.arrayBuffer(), {owner: heldCookedParts.limit.owner, asset: part, kind: 'wire'});
    heldCookedParts.set(part, bytes, bytes.byteLength);
    return bytes;
  })();
  cookedPartReads.set(part, reading);
  const settled = (): void => { if (cookedPartReads.get(part) === reading) cookedPartReads.delete(part); };
  void reading.then(settled, settled);
  return reading;
}
/** A reader's abort ends its own wait, never the shared read. */
async function untilAborted<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return work;
  signal.throwIfAborted();
  const scope = new Scope('cooked-part-reader');
  const aborted = new Promise<never>((_resolve, reject) => {
    scope.listen(signal, 'abort', () => { reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError')); });
  });
  try { return await Promise.race([work, aborted]); } finally { scope.dispose(); }
}
async function sharedCookedMember(url: URL, member: CookedPartMember, read: () => Promise<Response>, signal: AbortSignal | undefined): Promise<Response> {
  const part = await untilAborted(cookedPartBytes(member.part, read), signal);
  if (typeof part === 'number') return new Response(null, {status: part});
  return memberResponse(url, await checkedCookedMember(new Uint8Array(part, 0, part.byteLength), member));
}
/** Test seam: forget the shared cooked parts (a page has one set for its life). */
export function forgetCookedParts(): void { cookedPartReads.clear(); heldCookedParts = new ResidentByteCache<string, ArrayBuffer>(CACHE_BYTE_LIMITS.cookedParts); }
async function readCookedResponse(url: URL, member: CookedPartMember, pending: Promise<Response>): Promise<Response> {
  const response = await pending;
  if (!response.ok) return response;
  const part = adoptBuffer(await response.arrayBuffer(), {owner: 'cooked-member', asset: member.part, kind: 'wire'});
  return memberResponse(url, await checkedCookedMember(new Uint8Array(part, 0, part.byteLength), member));
}
async function heldPartMember(url: URL): Promise<Response | null> {
  const memory = memoryPartMembers.get(url.pathname);
  if (memory !== undefined) return memberResponse(url, memory);
  if (!keptMembers.has(url.pathname)) return null;
  const slug = url.pathname.split('/')[2] ?? '';
  const table = partTables.get(`${partTier}/${slug}`), cacheName = spawnSelection(slug, 'client', partTier, '000')?.cacheName;
  const store = table?.store ?? (typeof cacheName === 'string' ? nativeCacheCall(() => caches.open(cacheName)) : undefined);
  return await nativeCacheCall(async () => (await store)?.match(new URL(url.pathname, document.baseURI).href)) ?? null;
}
/** The file's bytes from its part, or null when no part holds it (the read keeps its 404). `loose` false: a row with no part
 *  is null too, for a caller that has its own copy (a cooked member). */
async function partMember(url: URL, loose = true): Promise<Response | null> {
  try {
    const slug = url.pathname.split('/')[2] ?? '';
    const held = await partRow(slug, url.pathname);
    if (held === null) return null;
    if (held.row.part === undefined) return loose ? await looseMember(url, held.row.file, held.table, slug) : null;
    // QA 11-28 row 2: a member the store already keeps is read from it, not by fetching its whole part again
    const kept = await heldPartMember(url);
    if (kept !== null) return kept;
    // PLAY-IN-30S TP11: a member the spawn download kept (a return visit: this page has read no part yet) is the store's copy
    const stored = await keptCopy(held.table, held.row.file, url.pathname);
    if (stored !== null) return memberResponse(url, stored);
    const fallback = (await readMembersOf(held.row.part, held.table)).get(url.pathname);
    return fallback === undefined ? await heldPartMember(url) : memberResponse(url, fallback);
  } catch { return null; }
}
/** PLAY-IN-30S TP11: a member this device already keeps, as its manifest's exact bytes: the spawn download's `keep` stores it under
 *  its listed URL (`?v=`), a page's part read under its bare path. A return visit's model and texture reads fetched 23 whole
 *  parts (54 MB of one zone's 128 MB) that the store held, because only this page's own part reads were looked up. */
async function keptCopy(table: PartMembers, file: SpawnManifest['files'][number], path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const store = await table.store;
  for (const key of new Set([new URL(file.url, document.baseURI).href, new URL(path, document.baseURI).href])) {
    const body = await exactCopy({url: key, bytes: file.bytes, hash: file.hash, read: address => nativeCacheCall(() => store.match(address, {ignoreVary: true}))});
    if (body !== null) return body;
  }
  return null;
}
/** A manifest file no part holds: read where its download reads it (beside the parts, PV4's object or the zone's upload),
 *  served only as the manifest's exact bytes. */
async function looseMember(url: URL, file: SpawnManifest['files'][number], table: PartMembers, slug: string): Promise<Response | null> {
  const listed = new URL(file.url, document.baseURI), base = new URL(table.base, document.baseURI).href;
  const target = cookedObjectURL(listed.pathname, listed.search) ?? manifestLoose(listed.pathname, listed.search, slug)
    ?? new URL(listed.pathname + listed.search, base).href;
  const body = await exactCopy({url: target, bytes: file.bytes, hash: file.hash, read: address => downloadFetch()(address)});
  return body === null ? null : memberResponse(url, body);
}
async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
}
/** Served only as the manifest's exact file (sp-x2's review): a 200, not a page, its length and sha256; a short, replaced or
 *  corrupt copy is null, and its reader goes to the network instead. */
async function exactCopy(file: HeldFile): Promise<Uint8Array<ArrayBuffer> | null> {
  const hit = await file.read(file.url).catch(() => undefined);
  if (hit?.status !== 200 || /\btext\/html\b/iu.test(hit.headers.get('content-type') ?? '')) return null;
  const body = new Uint8Array(await hit.arrayBuffer().catch(() => new ArrayBuffer(0)));
  return body.byteLength === file.bytes && await sha256(body) === file.hash ? body : null;
}
/** DL25: the server worker's ask. A file this page's download lists: its bytes once they land, moved to the front of the job
 *  as any page read is, whether they sit in the part or the page's store. Null is 'not here': the worker reads the network.
 *  AUDIO AU2: LOAD's audio reads pass `demand` false, so they wait in the manifest's order (after the world's files, as the
 *  prefetch queue's barrier kept them) instead of moving ~90 recordings ahead of the steps that need the link first. */
export async function spawnHeldBytes(url: string, demand = true): Promise<ArrayBuffer | null> {
  const address = new URL(pageURL(new URL(url, location.href).href), location.href), file = pageFiles.get(address.origin + address.pathname);
  if (file === undefined) return null;
  const pending = jobWaits?.get(file.url);
  if (pending !== undefined) { if (demand) jobDemand?.(file.url); await pending; }
  const member = await members.get(file.url);
  if (member !== null && member !== undefined) { const own = member.slice().buffer; dropKeptMember(file.url); return own; } // a view into its part: only its own bytes cross
  const memory = memoryPartMembers.get(address.pathname);
  if (memory !== undefined) return memory.slice().buffer;
  return (await exactCopy(file))?.buffer ?? null;
}
/** AUDIO AU2: this page's download lists `url` (bare or versioned), so LOAD reads its bytes with `spawnHeldBytes`, never
 *  with `fetch` (QA 11-12 row 36: on bad LTE each LOAD audio read went back to the network and the card sat on it). */
function spawnListedBytes(url: string): number | undefined {
  const address = new URL(pageURL(new URL(url, location.href).href), location.href);
  return pageFiles.get(address.origin + address.pathname)?.bytes;
}
export const spawnListed = (url: string): boolean => spawnListedBytes(url) !== undefined;
/** SF28: the sha256 this page's download lists for `url` (its manifest row, or the cooked index's member row), the check a
 *  stand-in KTX2 is read on (`standInRead.ts`); undefined when neither lists it. */
export function spawnListedHash(url: string): string | undefined {
  const address = new URL(pageURL(new URL(url, location.href).href), location.href);
  return pageFiles.get(address.origin + address.pathname)?.hash ?? cookedMember(address.pathname)?.hash;
}
/** SF28: the listed blob KTX2s by the image blob each stands in for (`blobKtx2Hash`), rebuilt when a listing adds files. */
let listedBlobKtx2s: {readonly generation: number; readonly urls: ReadonlyMap<string, string>} | null = null;
let pageFilesGeneration = 0;
/** SF28: the cook's KTX2 of image blob `hash` that this page's download lists, by its listed URL; undefined when none is
 *  listed (the admission's stand-in rule, `standInRead.ts`). Read from the listing itself, so it answers before the shard's
 *  KTX2 table is registered or its texture mode is known. */
export function spawnListedBlobKtx2(hash: string): string | undefined {
  if (listedBlobKtx2s?.generation !== pageFilesGeneration) {
    const urls = new Map<string, string>();
    for (const [key, file] of pageFiles) { const blob = blobKtx2Hash(new URL(key).pathname); if (blob !== undefined) urls.set(blob, file.url); }
    listedBlobKtx2s = {generation: pageFilesGeneration, urls};
  }
  return listedBlobKtx2s.urls.get(hash);
}
/** A cooked mount can first be needed on play, outside the selected entry's fence. */
export async function spawnMountSize(url: string): Promise<number | undefined> {
  const listed = spawnListedBytes(url);
  if (listed !== undefined) return listed;
  const path = new URL(url, location.href).pathname, owner = path.split('/')[2];
  return owner === undefined ? undefined : (await partRow(owner, path))?.row.file.bytes;
}
// SF4: a cooked zone's own mounts are read where its download lists them, not from the page's engine-wide copies
useZoneDownloadListing(spawnListed);
// SF23: a cooked zone's own slot set (`/assets/<slug>/music/<slug>-piano/`) joins the music tables from its verified parts
useZoneScoreSetAdoption(async set => {
  const {adoptCookedMusic} = await import('../shardfile/audioCatalogue');
  await adoptCookedMusic(set.dir.split('/')[2] ?? '', set);
});
/** Control: the level is complete and its reads are done, so the member bytes go. */
export function releaseSpawnMembers(): void { members.clear(); keptSpawnMembers.clear(); storedUrls.clear(); jobPaths = null; jobWaits = null; jobDemand = null; storeRead = null; }
/** Debug 'Loading: runtime packs / shardfile' (DL16, default shardfile): set by the composition root before a spawn
 * download starts; this leaf reads no engine setting itself. */
let packsOn = false;
export function setSpawnPacks(on: boolean): void { packsOn = on; }
export interface SpawnDownload {
  readonly ready: Promise<void>; readonly snapshot: () => SpawnDownloadSnapshot;
  /** DL11: the file list is known and each file's read waits for its own download, so setup may start; fails as `ready`. */
  readonly listed?: Promise<void>;
  readonly subscribe: (listener: (snapshot: SpawnDownloadSnapshot) => void) => () => void;
  readonly resolve: (url: string) => string; readonly cancel: () => void;
}
async function readSpawnFile(url: string, maximum: number, ports: SpawnDownloadPorts, signal: AbortSignal,
  read?: (bytes: number) => void, held?: Response): Promise<{bytes: Uint8Array; copy: Response | undefined}> {
  // Keep title composition lazy; share the real loading-card retry only once
  // the selected entry starts reading its declared content.
  const {readContent} = await import('@wildshard/engine/boot/contentRead');
  let cached = held, copy: Response | undefined;
  try {
    const bytes = await readContent(url, maximum, {signal, ...(read === undefined ? {} : {read}),
      fetch: (address, init) => {
        if (cached !== undefined) {const response = cached; cached = undefined; return Promise.resolve(response);}
        return ports.fetch(address, signal, init);
      }, response: response => {
        void copy?.body?.cancel().catch(() => undefined);
        copy = ports.store === undefined || response === held ? undefined : response.clone();
        if (copy !== undefined) readByDefault(response); // the read continues on one tee branch
      }});
    return {bytes, copy};
  } catch (error) {
    void copy?.body?.cancel().catch(() => undefined);
    if (error instanceof Error && error.message === 'Content wire size exceeds cap') throw new Error(`Spawn file size differs: ${new URL(url).pathname}`, {cause: error});
    throw error;
  }
}
/** How many times a warm visit's check tells the card what it has counted. */
const CHECK_STEPS = 50;
/** LD4: warm-check lookups in flight at once. A page read's file goes next, so it never queues behind the whole list. */
const CHECK_LANES = 8;
function isQuota(failure: unknown): boolean { return typeof failure === 'object' && failure !== null && 'name' in failure && failure.name === 'QuotaExceededError'; }
/** Exactly one list, one denominator and one completion per file. A complete
 * worker-cache response credits immediately without reading/checksumming it. */
/** QA-FEEDBACK-2026-11-23-b row 23 (J501): the shard folder a loose file under `/shardfiles/<folder>/` sits in, when it is not `zone`'s */
export function neighbourOf(url: string, zone: string | undefined): string | undefined {
  if (zone === undefined || zone === '') return undefined;
  const folder = /\/shardfiles\/([^/]+)\//u.exec(new URL(url, 'https://x.invalid').pathname)?.[1];
  if (folder === undefined) return undefined;
  return bareSlug(folder) === bareSlug(zone) ? undefined : folder;
}
/** row 23: a neighbour's bad file never blocks this zone's boot: it is skipped (its page read falls through to the network) and
 *  reported to Sentry with its code, NEIGHBOUR-FILE (staging stuck at `finish` on a neighbour's discovery.json). */
function reportNeighbourFile(zone: string, neighbour: string, url: string, failure: unknown): void {
  console.warn(`[spawn] skipped ${neighbour}'s ${new URL(url, 'https://x.invalid').pathname} for ${zone}:`, failure);
  const build: unknown = Reflect.get(globalThis, '__WS_BUILD_ID__');
  void import('@wildshard/engine/telemetry/browserErrors').then(({ captureBrowserError }) => {
    captureBrowserError(failure, { system: 'neighbour-file', build: typeof build === 'string' ? build : '', shard: zone, bootStage: 'download', fatal: false,
      exit: { code: 'NEIGHBOUR-FILE', zone: neighbour, revision: '', room: '', step: 'download' } });
    return undefined;
  }).catch(() => undefined);
}
export function downloadSpawnManifest(address: SpawnManifestAddress, ports: SpawnDownloadPorts, base: string, packs: string = base, zone?: string): SpawnDownload {
  const controller = new AbortController(), listeners = new Set<(snapshot: SpawnDownloadSnapshot) => void>(), aliases = new Map<string, string>();
  let cacheWriteDenied = false, storageFull: number | null = null;
  const endStorageFull = (): void => { if (storageFull !== null) finishLoadingWait(storageFull); storageFull = null; };
  // Verified bytes remain usable when optional disk publication exhausts quota.
  // Do not retry the part, claim cached credit, or publish an index for unkept bytes.
  const quotaDenied = (): void => {
    cacheWriteDenied = true; bootMark('download:cache-write-quota');
    // FM6 mode 43: the card says so while this download runs; the world plays on from the bytes in memory
    storageFull ??= beginLoadingWait('Storage is full', { kind: 'work', failmode: 'storage-full', line: 'Storage is full · the world will load more slowly' });
  };
  const keepCopy = async (write: SpawnDownloadPorts['store'], url: string, response: Response): Promise<boolean> => {
    let retained = false;
    try {
      controller.signal.throwIfAborted();
      if (write === undefined || cacheWriteDenied) return false;
      await write(url, response); retained = true; return true;
    } catch (failure) {
      if (!isQuota(failure)) throw failure;
      quotaDenied();
      return false;
    } finally { if (!retained) void response.body?.cancel().catch(() => undefined); }
  };
  let completedBytes = 0, cachedBytes = 0, filesDone = 0, complete = false, progressKnown = false, error: string | null = null;
  let wireCompleted = 0, wireCached = 0, wireTotal = address.wireBytes;
  // DL21: a part's chunks as they arrive, before its members verify (the stuck-boot watch's progress, never shown as read)
  let streamedBytes = 0;
  // DL21 (Jake's 69fa647 phone shot: 'Spawn view · 0.00 MB' at 16 s): the wire figure credits a file only when it lands,
  // so a link busy with big files read 0.00 MB. A file still arriving shows its received share of its wire size until it
  // lands (then its whole size moves to completed) or fails (then it drops out).
  const arriving = new Map<string, number>();
  let wireArriving = 0;
  const arrive = (file: {readonly url: string; readonly bytes: number; readonly wireBytes: number}, received: number): void => {
    const next = file.bytes > 0 ? Math.floor(Math.min(1, received / file.bytes) * file.wireBytes) : 0, was = arriving.get(file.url) ?? 0;
    // never lower: a retried part re-reads from its start, and the head and its percent (one ratio) must not step back
    if (next > was) { arriving.set(file.url, next); wireArriving += next - was; }
  };
  const landed = (url: string): void => { wireArriving -= arriving.get(url) ?? 0; arriving.delete(url); };
  let partCounts: {parts: number; failed: number; fallbackFiles: number; fetched: number} | undefined;
  const snapshot = (): SpawnDownloadSnapshot => ({...(partCounts === undefined ? {} : {parts: {...partCounts}}),...(wireTotal === undefined ? {} : {wire: {totalBytes: wireTotal, completedBytes: wireCompleted, cachedBytes: wireCached, arrivingBytes: wireArriving}}), progressKnown, totalBytes: address.totalBytes, completedBytes, cachedBytes,
    filesTotal: address.files, filesDone, complete, error, streamedBytes: streamedBytes + completedBytes});
  const publish = (): void => { if (!controller.signal.aborted) for (const listener of listeners) listener(snapshot()); };
  ownSignals.add(controller.signal);
  // Every page read this download holds: a listed file's wait and a part member's bytes, settled when the file lands or
  // at once when the download fails or is cancelled (a cancel never waits for a storage call to return, sp-x2's review).
  const settles = new Map<string, (stored: boolean) => void>(), memberSettles = new Set<(bytes: null) => void>();
  const waits = new Map<string, Promise<boolean>>(), paths = new Map<string, string>();
  // DL11: files page reads are waiting on, in the order asked; the loose lanes take them before the manifest order.
  const demanded: string[] = [], taken = new Set<string>();
  // Lanes waiting for a demand or a free slot (below); a demand, a finished file, a failure or a cancel wakes them (a woken
  // lane of an aborted job throws, sp-x9's review).
  const sleepers: (() => void)[] = [];
  const nudge = (): void => { for (const wake of sleepers.splice(0)) wake(); };
  // Loose lanes in flight, and those carrying a file a page read waits on (taken as a demand, or promoted when the page
  // asks for a file a lane already took in manifest order).
  let active = 0, demandsActive = 0;
  const inFlight = new Set<string>(), demandedFlight = new Set<string>();
  // DL11 slice 4: set while this job reads parts; a demand for a member moves its part ahead of the manifest order.
  let partDemand: ((url: string) => void) | null = null;
  const demand = (url: string): void => {
    partDemand?.(url);
    if (inFlight.has(url)) { if (!demandedFlight.has(url)) { demandedFlight.add(url); demandsActive++; } return; }
    if (!taken.has(url) && !demanded.includes(url)) { demanded.push(url); nudge(); }
  };
  const settleFile = (url: string, stored: boolean): void => { settles.get(url)?.(stored); settles.delete(url); };
  // A failed or cancelled job: its waits fall through to the network and its map leaves the page whole.
  const releaseWaits = (): void => {
    for (const resolve of settles.values()) resolve(false);
    for (const resolve of memberSettles) resolve(null);
    settles.clear(); memberSettles.clear();
    if (jobWaits === waits) { jobWaits = null; jobDemand = null; }
    if (jobPaths === paths) jobPaths = null;
  };
  let markListed = (): void => undefined, markStopped = (_reason: unknown): void => undefined;
  const listedOnly = new Promise<void>(resolve => { markListed = resolve; });
  const stopped = new Promise<never>((_resolve, reject) => { markStopped = reject; });
  // FM6 mode 36: a part that ran out of reads, and the last status a part answered (no HTTP response: null)
  const exhausted: { fact: { readonly status: number | null; readonly detail: string } | null } = { fact: null };
  clearDownloadGiveUp();
  const work = (async () => {
    try {
      // OVERNIGHT 6e: the manifest and its code list, read together. The list is the build's own, read from the content base
      // (PZ3) or else the document's origin; the content may live on the packs home.
      const manifestURL = onPacks(address.url, packs), codeURL = address.code === undefined ? undefined : contentURL(new URL(address.code.url, base).href);
      const readOne = async (url: string, expected: number): Promise<{bytes: Uint8Array; copy: Response | undefined}> => {
        const held = await ports.cached(url);
        controller.signal.throwIfAborted();
        const file = await readSpawnFile(url, expected, ports, controller.signal, undefined, held);
        if (file.bytes.length !== expected) {void file.copy?.body?.cancel().catch(() => undefined); throw new Error('Spawn manifest size differs');}
        return file;
      };
      // The first failure fails the job at once (its catch aborts the sibling read); a copy either read holds and no store
      // took is cancelled (J206 review).
      const reads = [readOne(manifestURL, address.bytes), codeURL === undefined || address.code === undefined ? Promise.resolve(undefined) : readOne(codeURL, address.code.bytes)] as const;
      const drop = (): void => { for (const read of reads) void read.then(file => file?.copy?.body?.cancel(), () => undefined).catch(() => undefined); };
      let manifest: SpawnManifest;
      try {
        const [own, code] = await Promise.all(reads), decode = (input: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(input));
        manifest = joinSpawnManifest(readSpawnManifest(decode(own.bytes)), code === undefined ? undefined : readSpawnCodeList(decode(code.bytes)));
        if (manifest.totalBytes !== address.totalBytes || manifest.wireBytes !== address.wireBytes || manifest.files.length !== address.files) throw new Error('Spawn address differs from manifest');
        // A default manifest never carries a part table, so it cannot pass as the whole level.
        if (ports.whole === true && manifest.parts === undefined) throw new Error('Packs manifest has no part table');
        if (ports.whole === true) noteManifest(manifestURL, manifest);
        // keepCopy cancels the copy it is given whenever it keeps nothing; one it has not been given yet is drop()'s
        const ownCopy = own.copy; own.copy = undefined;
        if (ownCopy !== undefined) await keepCopy(ports.store, manifestURL, ownCopy);
        const codeCopy = code?.copy; if (code !== undefined) code.copy = undefined;
        if (codeCopy !== undefined && codeURL !== undefined) await keepCopy(ports.store, codeURL, codeCopy);
      } catch (failure) { drop(); throw failure; }
      const files = manifest.files.map(file => {
        const url = new URL(file.url, base); aliases.set(url.pathname, url.href); return {bytes: file.bytes, hash: file.hash, wireBytes: file.wireBytes ?? 0, url: url.href};
      });
      // DL11: from here a page read of a listed file waits for that file (a cached one settles at once below). A download
      // cancelled during the manifest's unabortable store publishes nothing (sp-x2's re-review).
      controller.signal.throwIfAborted();
      if (installMemberLayer()) {
        for (const file of files) waits.set(file.url, new Promise<boolean>(resolve => { settles.set(file.url, resolve); }));
        jobWaits = waits; jobDemand = demand;
        // every listed file, bare or versioned: a bare entry of this job replaces an older job's versioned route
        for (const file of files) {
          const listed = new URL(file.url); paths.set(listed.origin + listed.pathname, file.url);
          pageFiles.set(listed.origin + listed.pathname, {url: file.url, bytes: file.bytes, hash: file.hash, read: ports.cached});
        }
        pageFilesGeneration++;
        jobPaths = paths;
      }
      markListed();
      // The index only selects the exact per-member checks below. Enumerating
      // every native cache key is redundant and can outlive title navigation.
      const parts = ports.packs === true ? manifest.parts : undefined, heldFiles = new Set<string>();
      // DL20 (sp-x1's coverage matrix): the counts exist from the manifest on, before the all-cached return below
      if (parts !== undefined && parts.length > 0) partCounts = {parts: 0, failed: 0, fallbackFiles: 0, fetched: 0};
      // DL15 (sp-x9): on the packs path the wire is each part's q11 body, not its members' loose q3 sizes. A member's
      // wire is its share of its part's body by decoded bytes, so a part's members sum to exactly that body.
      if (wireTotal !== undefined && parts !== undefined && parts.length > 0 && parts.every(part => part.wireBytes !== undefined)) {
        for (const part of parts) {
          const listed = part.members.reduce((sum, [at]) => sum + (files[at]?.bytes ?? 0), 0), body = part.wireBytes ?? 0;
          let left = body;
          part.members.forEach(([at], row) => {
            const file = files[at]; if (file === undefined) return;
            file.wireBytes = row === part.members.length - 1 ? left : Math.floor(body * file.bytes / Math.max(1, listed)); left -= file.wireBytes;
          });
        }
        wireTotal = files.reduce((sum, file) => sum + file.wireBytes, 0);
      }
      let heldIndex: HeldParts = {};
      if (parts !== undefined && ports.held !== undefined) {
        heldIndex = await ports.held.read().catch(() => ({}));
        controller.signal.throwIfAborted();
        for (const part of parts) {
          const stored = new Set(heldIndex[part.hash]), urls = part.members.map(([at]) => files[at]?.url ?? '');
          if (urls.every(url => stored.has(url))) for (const url of urls) heldFiles.add(url);
        }
      }
      // A key only proves an entry exists. Each held member is credited only when its entry is a 200, not a page, and
      // exactly its listed length (the header `keep` wrote, else the body); any other entry is fetched again with its
      // part (sp-x9's review of 77f9b5489f).
      const unfit = new Set<string>();
      // An uncontrolled page (the `store` port exists only then) reads these from the store until control (read once).
      // The layer is checked on every serve, so a fetch replaced mid-page is wrapped again (sp-x2's review).
      const serve = (file: {readonly url: string; readonly bytes: number; readonly hash: string}): void => {
        if (ports.store === undefined || !installMemberLayer()) return;
        storeRead ??= ports.cached;
        storedUrls.set(file.url, {bytes: file.bytes, hash: file.hash});
      };
      // DL21: a warm visit's check is one cache lookup a file (1.2-1.7 s on the Simulator for one zone, 1.5 s for another). Each file counts,
      // and its page read goes on, as its own lookup lands: the card read '0.00 MB of 42.1 MB' and setup sat behind the
      // slowest lookup until the whole list had answered.
      const counted = new Set<string>();
      let toldBytes = 0;
      const credit = (file: (typeof files)[number]): void => {
        if (controller.signal.aborted) return;
        counted.add(file.url); completedBytes += file.bytes; cachedBytes += file.bytes; wireCompleted += file.wireBytes; wireCached += file.wireBytes; filesDone++;
        serve(file); settleFile(file.url, true);
      };
      /** A lookup landed: the card hears each fiftieth of the list, which moves it with no render per file. */
      const looked = (file: (typeof files)[number]): void => {
        credit(file);
        if (controller.signal.aborted || completedBytes - toldBytes < address.totalBytes / CHECK_STEPS) return;
        toldBytes = completedBytes; progressKnown = true; publish();
      };
      // LD2 (J208): the warm check is a named span, so a paste says what a Start that sits on it waits on (v0.1.2's
      // whole-cache census held Jake's cached reload 32.8 s with no request and no name). Open checks name listed reads.
      const checkTiming = bootTiming(), checkId = checkTiming?.begin('download:cache-check', {files: files.length});
      let checkResult = 'failed', checkOpen = true; checksOpen++;
      // A cancel ends the span at once: a native call that never returns must not hold it open (Codex review of ca3c1d8)
      const closeCheck = (): void => { if (!checkOpen) return; checkOpen = false; checksOpen--; if (checkId !== undefined) checkTiming?.end(checkId, checkResult); };
      const cancelCheck = (): void => { if (checkOpen) checkResult = 'cancelled'; closeCheck(); };
      void stopped.catch(cancelCheck); // `cancel` settles this at once
      try {
        await Promise.all(files.map(async file => {
          if (!heldFiles.has(file.url)) return;
          if (await heldMember(await ports.cached(file.url), file.bytes)) { looked(file); return; }
          heldFiles.delete(file.url); unfit.add(file.url);
        }));
        controller.signal.throwIfAborted();
        const rest = files.filter(file => !heldFiles.has(file.url) && !unfit.has(file.url));
        const present = heldFiles.size > 0 && rest.length <= 64 ? undefined : await ports.present?.(rest.map(file => file.url)).catch(() => undefined);
        // Optional portable metadata adapters may answer known hits. The native
        // adapter deliberately uses exact per-file checks instead of a census.
        for (const file of rest) if (present?.has(file.url) === true) credit(file);
        // LD4 (J208): a few lookups at a time, and a page read's own file next. Jake's phone took all 480 at once into one
        // native queue, so the read selected discovery waited on sat behind every other lookup; it now waits for one lane.
        const unchecked = rest.filter(file => present?.has(file.url) !== true), byUrl = new Map(unchecked.map(file => [file.url, file]));
        const checked = new Set<string>();
        let checkCursor = 0;
        const nextCheck = (): (typeof files)[number] | undefined => {
          for (const url of demanded) { const file = byUrl.get(url); if (file !== undefined && !checked.has(url)) { checked.add(url); return file; } }
          while (checkCursor < unchecked.length) { const file = unchecked[checkCursor++]; if (file !== undefined && !checked.has(file.url)) { checked.add(file.url); return file; } }
          return undefined;
        };
        await Promise.all(Array.from({length: Math.min(CHECK_LANES, unchecked.length)}, async () => {
          for (let file = nextCheck(); file !== undefined; file = nextCheck()) {
            controller.signal.throwIfAborted();
            const hit = await ports.cached(file.url);
            if (hit?.status === 200 && !/\btext\/html\b/iu.test(hit.headers.get('content-type') ?? '')) looked(file);
          }
        }));
        controller.signal.throwIfAborted();
        checkResult = 'complete';
      } finally { closeCheck(); }
      const missing = files.filter(file => !counted.has(file.url));
      progressKnown = true;
      if (missing.length === 0) { complete = true; if (jobWaits === waits) { jobWaits = null; jobDemand = null; } publish(); return; }
      publish(); let cursor = 0;
      // DL11 slice 4: the loose files (code, the product header, the transcoder) are read on their own lanes from the
      // start. While parts run those lanes take only files a page read waits on; manifest order follows the parts.
      // Read only after the parts, one zone's packs setup waited 31 s for its 67 kB shard.json.
      const packedFiles = new Set(parts?.flatMap(part => part.members.flatMap(([index]) => files[index] ?? [])));
      const loose = missing.filter(file => !packedFiles.has(file)), looseByUrl = new Map(loose.map(file => [file.url, file]));
      let partsRunning = parts !== undefined && parts.length > 0;
      // DL11: a demanded file gets the link, not only the next free lane. While one is in flight, manifest-order files run
      // on at most MANIFEST_FLOOR lanes (the pipe stays full), so a page read is not split eight ways (one zone's sky models
      // crawled at an eighth of the link: control 126-132 s against 121 s).
      const MANIFEST_FLOOR = 2;
      const nextLoose = async (): Promise<{readonly file: (typeof loose)[number]; readonly demanded: boolean} | undefined> => {
        for (;;) {
          controller.signal.throwIfAborted();
          for (let url = demanded.shift(); url !== undefined; url = demanded.shift()) {
            const file = looseByUrl.get(url);
            // counted as it is taken: lanes a nudge wakes together each see the others' choices
            if (file !== undefined && !taken.has(url)) { taken.add(url); inFlight.add(url); demandedFlight.add(url); active++; demandsActive++; return {file, demanded: true}; }
          }
          while (cursor < loose.length && taken.has(loose[cursor]?.url ?? '')) cursor++;
          const file = loose[cursor];
          if (file === undefined && !partsRunning) return undefined;
          if (file !== undefined && !partsRunning && (demandsActive === 0 || active - demandsActive < MANIFEST_FLOOR)) { cursor++; taken.add(file.url); inFlight.add(file.url); active++; return {file, demanded: false}; }
          await new Promise<void>(resolve => { sleepers.push(resolve); });
        }
      };
      const looseLanes = Promise.all(Array.from({length: Math.min(8, loose.length)}, async () => {
        for (let next = await nextLoose(); next !== undefined; next = await nextLoose()) {
          const {file} = next;
          if (ports.loaded?.(file.url) === true) {
            completedBytes += file.bytes; cachedBytes += file.bytes; wireCompleted += file.wireBytes; wireCached += file.wireBytes; filesDone++;
            settleFile(file.url, false); landed(file.url); inFlight.delete(file.url); active--; if (demandedFlight.delete(file.url)) demandsActive--; publish(); nudge();
            continue;
          }
          try {
          try {
            let received = 0, credited = 0;
            const {bytes: body, copy: cachedCopy} = await readSpawnFile(file.url, file.bytes, {
              ...ports, fetch: (url, signal, init) => {
                received = 0;
                // The page/cache identity stays local. Every loose member of
                // this manifest lives beside its parts, including authored mounts.
                const source = new URL(url), page = new URL(base);
                const member = source.origin === page.origin ? cookedMember(source.pathname) : undefined;
                // page-entry (staging 2026-12-11): every member row shares its part's one read, as the page's reads do (QA 11-28
                // row 2); Pine's grid download read one 9.2 MB part about 40 times, 409 MB over the network for a 95 MB zone. The
                // shared read is no one reader's: a cancelled job ends its own waits, never a page read's of the same part
                if (member !== undefined) return sharedCookedMember(source, member, () => ports.fetch(member.part, new AbortController().signal), signal);
                // SA48: a slug placed after the build reads its loose files from its upload's own folder in the store
                const target = source.origin !== page.origin ? url : cookedObjectURL(source.pathname, source.search) ?? manifestLoose(source.pathname, source.search, manifest.shard)
                  ?? new URL(source.pathname + source.search, packs).href;
                return ports.fetch(target, signal, init);
              },
            }, controller.signal, size => {
              received += size;
              if (received > credited) {completedBytes += received - credited; credited = received; arrive(file, received); publish();}
            });
            if (body.length !== file.bytes) { void cachedCopy?.body?.cancel().catch(() => undefined); throw new Error(`Spawn file size differs: ${new URL(file.url).pathname}`); }
            // a job cancelled during the unabortable store publishes nothing to the page (sp-x2: after control it would)
            const stored = cachedCopy !== undefined && await keepCopy(ports.store, file.url, cachedCopy);
            controller.signal.throwIfAborted();
            if (stored) serve(file); else if (cacheWriteDenied) members.set(file.url, Promise.resolve(Uint8Array.from(body)));
            settleFile(file.url, stored); landed(file.url); wireCompleted += file.wireBytes; filesDone++; publish();
          } catch (failure) {
            // row 23 (J501): a neighbour's file that fails (a size or hash that differs, a 404) is skipped, never this zone's boot
            const neighbour = neighbourOf(file.url, zone);
            if (neighbour === undefined || zone === undefined || controller.signal.aborted) throw failure;
            reportNeighbourFile(zone, neighbour, file.url, failure);
            settleFile(file.url, false); landed(file.url); wireCompleted += file.wireBytes; filesDone++; publish();
          }
          } finally { landed(file.url); inFlight.delete(file.url); active--; if (demandedFlight.delete(file.url)) demandsActive--; nudge(); }
        }
      }));
      // DL5: parts holding missing members, members cut out as their bytes land. A part is its members' only copy (DL20):
      // a read that fails is read again, and a part that keeps failing fails the job with its name, as a loose file's
      // refusal does. DL11 slice 4: parts run on PART_LANES lanes in manifest order, and a page read waiting on a member moves its part to the front (all at once, one zone's dozen parts
      // each got a twelfth of the link: Props waited 25.5 s on 'Read audio 1/10' in Chromium).
      const partsWork = (async () => {
        if (parts === undefined || parts.length === 0) return;
        try {
        installMemberLayer();
        const counts = partCounts ??= {parts: 0, failed: 0, fallbackFiles: 0, fetched: 0};
        const wanted = new Set(missing), stored = new Map<string, readonly string[]>();
        const readPart = async (part: (typeof parts)[number]): Promise<void> => {
          const order = part.members.filter(([index]) => {const file = files[index]; return file !== undefined && wanted.has(file);});
          if (order.length === 0) return;
          const settle = new Map<number, (bytes: Uint8Array<ArrayBuffer> | null) => void>(), done = new Set<number>();
          for (const [index] of order) {
            const file = files[index]; if (file === undefined) continue;
            members.set(file.url, new Promise(resolve => {settle.set(index, resolve); memberSettles.add(resolve);}));
          }
          // FM6 mode 36: this part's last failed HTTP status (null: no response, or a body that broke)
          let status: number | null = null;
          // SB28: the last read failed in transport (the fetch or its body stream threw), not an HTTP answer or a bad byte
          let transport = false;
          // One read of the part. A read after a failure starts over and skips what landed, so no member counts twice.
          // TP11: a member lands (hash, keep, settle) beside the read, never in its way: the next chunk is read while the last
          // member is checked, so a lane's stream never stops for the store. Members land in order, one at a time.
          const land = async (index: number, file: (typeof files)[number], member: Uint8Array<ArrayBuffer>): Promise<void> => {
            if (done.has(index)) return;
            // The part's bytes are only accepted per member: each must match its manifest row before it is kept or read.
            // TP18: the check and the keep run off the page thread where a worker can take them (`ports.land`).
            controller.signal.throwIfAborted();
            const offloaded = ports.land === undefined ? undefined
              : await ports.land({url: file.url, hash: file.hash, type: typeOf(file.url), keep: ports.keep !== undefined && !cacheWriteDenied}, member);
            let memberStored: boolean;
            if (offloaded === undefined) {
              if (await sha256(member) !== file.hash) throw new Error(`Spawn part member differs: ${part.url}`);
              // a cancelled job keeps nothing more: neither before a member's store nor after an unabortable one (sp-x1)
              controller.signal.throwIfAborted();
              memberStored = await keepCopy(ports.keep, file.url, new Response(member, {headers: {'content-type': typeOf(file.url), 'content-length': String(member.length)}}));
            } else {
              if (!offloaded.match) throw new Error(`Spawn part member differs: ${part.url}`);
              if (offloaded.failure !== undefined) { if (offloaded.quota !== true) throw new Error(offloaded.failure); quotaDenied(); }
              memberStored = offloaded.kept;
            }
            controller.signal.throwIfAborted();
            // QA 19: the store holds it, so its bytes may leave memory (keep and cached are the same store)
            if (memberStored) { storeRead ??= ports.cached; keptSpawnMembers.set(file.url, {bytes: file.bytes, hash: file.hash}); }
            settle.get(index)?.(member); done.add(index); settleFile(file.url, memberStored);
            landed(file.url); completedBytes += file.bytes; wireCompleted += file.wireBytes; filesDone++; publish();
          };
          const read = async (init: RequestInit | undefined): Promise<void> => {
            status = null; transport = false;
            let landing = Promise.resolve();
            const failedLanding: {error: Error | null} = {error: null};
            try {
            const response = await ports.fetch(onPacks(part.url, packs), controller.signal, init).catch((failure: unknown) => { transport = true; throw failure; });
            if (!response.ok) status = response.status;
            if (!response.ok || response.body === null) throw new Error(`Spawn part unavailable: ${part.url}`);
            const body = new Uint8Array(part.bytes), reader = scratchReader(response.body); // MG10: no buffer per network chunk
            let at = 0, next = 0;
            for (;;) {
              const chunk = await reader.read().catch((failure: unknown) => { transport = true; throw failure; }); if (chunk.done) break;
              if (at + chunk.value.byteLength > part.bytes) {void reader.cancel(); throw new Error(`Spawn part longer than listed: ${part.url}`);}
              body.set(chunk.value, at); at += chunk.value.byteLength;
              // a slow part still shows it moves: every chunk publishes, as a loose file's read does (verified bytes
              // still credit only per member)
              streamedBytes += chunk.value.byteLength;
              bootProgress(`download:${part.url}`, chunk.value.byteLength, part.bytes, 'decoded-body-bytes');
              for (let row = next; row < order.length; row++) {
                const [index, offset] = order[row] ?? [-1, Infinity], file = files[index]; if (file === undefined || offset >= at) break;
                if (!done.has(index)) arrive(file, at - offset);
              }
              publish();
              for (let row = order[next]; row !== undefined; row = order[next]) {
                const [index, offset] = row, file = files[index]; if (file === undefined || offset + file.bytes > at) break;
                next++;
                if (done.has(index)) continue;
                // DL13: a member is a view into its part (no copy): page reads and the keep share the part's bytes
                const member = body.subarray(offset, offset + file.bytes);
                landing = landing.then(() => land(index, file, member)); void landing.catch((failure: unknown) => { failedLanding.error ??= failure instanceof Error ? failure : new Error(String(failure)); });
              }
              // a member that failed its check fails the read now, not after the rest of the part arrives
              if (failedLanding.error !== null) { void reader.cancel().catch(() => undefined); throw failedLanding.error; }
            }
            if (at !== part.bytes) throw new Error(`Spawn part size differs: ${part.url}`);
            await landing;
            } catch (failure) {
              // a read that fails waits for the members it already handed on, so a retry never lands one twice
              await landing.catch(() => undefined);
              throw failure;
            }
          };
          for (let attempt = 1; ; attempt++) {
            try { await read(attempt === 1 ? undefined : {cache: 'reload'}); break; } catch (failure) {
              counts.failed++;
              // STAGING-BUGBASH SB28: a read that fails while the device is offline spends none of DL20's reads; the part waits
              // for the network and reads again. Only a transport failure, and only up to OFFLINE_WAIT_MS: a device that says it is
              // offline while its server answers (a webview, a LAN host) still spends its reads and reaches the give-up page
              if (transport && deviceOffline() && !controller.signal.aborted && await backOnline(controller.signal)) { controller.signal.throwIfAborted(); attempt--; continue; }
              // a retry keeps its members' arriving share (arrive never lowers it); only the last failure drops it
              const last = attempt >= PART_READS || controller.signal.aborted;
              if (last) for (const [index] of order) { const file = files[index]; if (file !== undefined) landed(file.url); }
              controller.signal.throwIfAborted();
              if (attempt >= PART_READS) { exhausted.fact ??= { status, detail: failure instanceof Error ? failure.message : String(failure) }; throw failure; } // the job's failure answers every read still waiting
              if (attempt > 1) { await partPause(); controller.signal.throwIfAborted(); }
            }
          }
          counts.parts++;
          // Every member of the part is now stored (kept here, or already credited): the index may name it.
          // A part shared by another entry keeps that entry's members too, while they are still keyed.
          if (ports.keep !== undefined && !cacheWriteDenied) stored.set(part.hash, [...new Set([...(heldIndex[part.hash] ?? []),
            ...part.members.map(([member]) => files[member]?.url ?? '')])]);
        };
        const partOf = new Map<string, number>(), demandedParts: number[] = [], takenParts = new Set<number>();
        parts.forEach((part, at) => { for (const [index] of part.members) { const file = files[index]; if (file !== undefined) partOf.set(file.url, at); } });
        // TP11: the queue runs largest first, so the download never ends on one big part alone; a demanded part goes first
        const queue = parts.map((_part, at) => at).sort((a, b) => (parts[b]?.wireBytes ?? parts[b]?.bytes ?? 0) - (parts[a]?.wireBytes ?? parts[a]?.bytes ?? 0) || a - b);
        let partCursor = 0, demandLanes = 0, failLanes = (_failure: unknown): void => undefined;
        const laneFailed = new Promise<never>((_resolve, reject) => { failLanes = reject; }); void laneFailed.catch(() => undefined);
        const extra: Promise<void>[] = [];
        const nextDemanded = (): (typeof parts)[number] | undefined => {
          for (let at = demandedParts.shift(); at !== undefined; at = demandedParts.shift()) if (!takenParts.has(at)) { takenParts.add(at); return parts[at]; }
          return undefined;
        };
        const nextPart = (): (typeof parts)[number] | undefined => {
          const asked = nextDemanded(); if (asked !== undefined) return asked;
          while (partCursor < queue.length) { const at = queue[partCursor++] ?? -1; if (at >= 0 && !takenParts.has(at)) { takenParts.add(at); return parts[at]; } }
          return undefined;
        };
        partDemand = url => {
          const at = partOf.get(url); if (at === undefined || takenParts.has(at) || demandedParts.includes(at)) return;
          demandedParts.push(at);
          // a page read waits on it: it starts now on a lane of its own rather than behind the queue's parts in flight
          if (demandLanes >= DEMAND_LANES) return;
          demandLanes++;
          const lane = (async () => { for (let part = nextDemanded(); part !== undefined; part = nextDemanded()) await readPart(part); })().finally(() => { demandLanes--; });
          void lane.catch(failLanes); extra.push(lane);
        };
        await Promise.race([Promise.all(Array.from({length: Math.min(PART_LANES, parts.length)}, async () => {
          for (let part = nextPart(); part !== undefined; part = nextPart()) await readPart(part);
        })), laneFailed]);
        // every part is taken now, so no lane starts after this
        await Promise.race([Promise.all(extra), laneFailed]);
        partDemand = null;
        controller.signal.throwIfAborted();
        // Index entries remain hints; the next boot verifies every native body.
        if (!cacheWriteDenied && stored.size > 0 && ports.held !== undefined) {
          const liveHashes = new Set(parts.map(part => part.hash));
          const kept = Object.entries(heldIndex).filter(([hash]) => liveHashes.has(hash) && !stored.has(hash));
          await ports.held.write(Object.fromEntries([...kept, ...stored])).catch(() => undefined);
        }
        } finally { partsRunning = false; nudge(); }
      })();
      // the first failure of either fails the job (its catch aborts the other)
      await Promise.all([partsWork, looseLanes]);
      // Settled: every wait answered, so the map leaves the page (the stored copies and part members stay until control).
      controller.signal.throwIfAborted(); complete = true; memberSettles.clear(); if (jobWaits === waits) { jobWaits = null; jobDemand = null; } publish();
    } catch (failure) {
      // A read waiting on a file this download will not store falls through to the network.
      releaseWaits();
      // FM6 mode 36: a part out of reads refused the job (a cancel is no refusal); a read that falls through and fails too shows
      // the download-failed page, not RETRY's line alone (contentRead.ts)
      if (!controller.signal.aborted && exhausted.fact !== null) noteDownloadGiveUp({ attempts: PART_READS, ...exhausted.fact });
      error = failure instanceof Error ? failure.message : String(failure); publish(); controller.abort(); nudge(); throw failure;
    }
  })();
  // A cancel settles `ready` (and every wait on it) at once, whatever the work is still awaiting.
  const ready = Promise.race([work, stopped]);
  // The tap starts work before its composition root reaches the await. Keep
  // its original rejection for that await without a premature global report.
  void work.catch(() => undefined); void ready.catch(() => undefined);
  void ready.finally(endStorageFull).catch(() => undefined);
  const listed = Promise.race([listedOnly, ready]);
  void listed.catch(() => undefined);
  return {ready, listed, snapshot, subscribe: listener => {listeners.add(listener); listener(snapshot()); return () => {listeners.delete(listener);};},
    resolve: input => {const url = new URL(input, base); return url.origin === new URL(base).origin ? aliases.get(url.pathname) ?? url.href : url.href;},
    cancel: () => {controller.abort(); endStorageFull(); releaseWaits(); nudge(); markStopped(controller.signal.reason); listeners.clear();}};
}

let current: {key: string; download: SpawnDownload; foreground: boolean; again: () => SpawnDownload | null} | undefined;
const nativeCacheWork = new Set<Promise<unknown>>();
/** DL20: each download's settled outcome and whether it was ever a boot's own (foreground): a boot's download is reported
 *  once, when both hold (a completed title prefetch is adopted after it settled). Queued until a sink is installed. */
const settledAs = new WeakMap<SpawnDownload, SpawnOutcome>(), foregroundDownloads = new WeakSet<SpawnDownload>(), reported = new WeakSet<SpawnDownload>();
/** DL20 (sp-x1's read of 7329ffb0d3, sp-x6's of b28a44a5e6): every outcome is kept in the device save from the moment it
 *  settles, with or without a sink, and leaves it only when a session confirms it (`reportSpawnOutcomes`' confirm, at
 *  'level.loaded'); so a boot that fails before its session, or after the sink but before its events reach telemetry, is
 *  reported by the next boot. A refused save write keeps the outcome in page memory for this page's sink. Delivery is at
 *  least once (ids dedupe); the save holds the last OUTCOMES_KEPT, so more unconfirmed boots than that drop the oldest. */
const OUTCOMES_KEPT = 20, outcomesSlot = jsonSlot('download.outcomes', 'device', () => []);
const outcomeOf = (row: unknown): SpawnOutcome | null => {
  if (typeof row !== 'object' || row === null) return null;
  const read = (key: string): unknown => Reflect.get(row, key), id = read('id'), level = read('level'), outcome = read('outcome'), packs = read('packs');
  const counts = ['parts', 'failed', 'fallbackFiles', 'fetched'].map(read);
  if ((typeof id !== 'string' && id !== undefined) || typeof level !== 'string' || (outcome !== 'complete' && outcome !== 'failed' && outcome !== 'cancelled')
    || typeof packs !== 'boolean' || !counts.every(count => typeof count === 'number' && Number.isInteger(count) && count >= 0)) return null;
  const [parts = 0, failed = 0, fallbackFiles = 0, fetched = 0] = counts.map(Number);
  // sp-x1's review of be2df44ec8: a row b28a44a5e6 saved has no id; it gets one here (storedOutcomes writes it back)
  return {id: id ?? crypto.randomUUID(), level, outcome, packs, parts, failed, fallbackFiles, fetched};
};
const outcomeRow = (kept: SpawnOutcome): Record<string, string | number | boolean> => ({id: kept.id, level: kept.level, outcome: kept.outcome,
  packs: kept.packs, parts: kept.parts, failed: kept.failed, fallbackFiles: kept.fallbackFiles, fetched: kept.fetched});
function storedOutcomes(): SpawnOutcome[] {
  const rows: unknown = outcomesSlot.read();
  if (!Array.isArray(rows)) return [];
  const kept = rows.flatMap(row => outcomeOf(row) ?? []);
  // the earlier format's rows (no id) take theirs now, one each, before any is delivered or replaced
  if (rows.some(row => typeof row === 'object' && row !== null && Reflect.get(row, 'id') === undefined)) outcomesSlot.write(kept.map(outcomeRow));
  return kept;
}
/** outcomes the save refused, this page's fallback */
const pageOutcomes: SpawnOutcome[] = [];
function keepOutcome(outcome: SpawnOutcome): void {
  const rows = [...storedOutcomes().filter(row => row.id !== outcome.id), outcome].slice(-OUTCOMES_KEPT);
  if (!outcomesSlot.write(rows.map(outcomeRow))) pageOutcomes.push(outcome);
}
let outcomeSink: ((outcome: SpawnOutcome) => void) | null = null;
const delivered = new Set<string>();
function deliver(outcome: SpawnOutcome): void {
  if (outcomeSink === null || delivered.has(outcome.id)) return;
  delivered.add(outcome.id); outcomeSink(outcome);
}
function reportOutcome(download: SpawnDownload): void {
  const outcome = settledAs.get(download);
  if (outcome === undefined || !foregroundDownloads.has(download) || reported.has(download)) return;
  reported.add(download);
  keepOutcome(outcome); deliver(outcome);
}
function markForeground(download: SpawnDownload): void { foregroundDownloads.add(download); reportOutcome(download); }
function trackOutcome(download: SpawnDownload, level: string, packs: boolean): void {
  const settle = (outcome: SpawnOutcome['outcome']): void => {
    const parts = download.snapshot().parts;
    settledAs.set(download, {id: crypto.randomUUID(), level, outcome, packs, parts: parts?.parts ?? 0, failed: parts?.failed ?? 0, fallbackFiles: parts?.fallbackFiles ?? 0, fetched: parts?.fetched ?? 0});
    reportOutcome(download);
  };
  void (async (): Promise<void> => {
    try { await download.ready; settle('complete'); }
    catch (error: unknown) { settle(error instanceof DOMException && error.name === 'AbortError' ? 'cancelled' : 'failed'); }
  })();
}
/** DL20: every boot's spawn download outcome (cached, downloaded, failed or cancelled) goes to `sink`, the kept ones at once;
 *  the session installs it when telemetry exists (the download paints before the engine loads). The returned confirm drops
 *  what this page delivered from the save: call it once those events have reached telemetry (the session: 'level.loaded'). */
export function reportSpawnOutcomes(sink: (outcome: SpawnOutcome) => void): () => void {
  outcomeSink = sink;
  for (const outcome of [...storedOutcomes(), ...pageOutcomes]) deliver(outcome);
  return () => {
    const kept = storedOutcomes(), left = kept.filter(row => !delivered.has(row.id));
    if (left.length !== kept.length) outcomesSlot.write(left.map(outcomeRow));
    for (let at = pageOutcomes.length - 1; at >= 0; at--) if (delivered.has(pageOutcomes[at]?.id ?? '')) pageOutcomes.splice(at, 1);
  };
}
const addressKey = (address: SpawnManifestAddress): string =>
  `${address.url}|${address.bytes}|${address.totalBytes}|${address.files}|${address.wireBytes ?? ''}|${address.code?.url ?? ''}`;
/** The selected entry is explicit; no engine import is needed on the title. */
export function startSpawnDownload(slug: string, flow: 'client' | 'grid', tier: 'phone' | 'desktop', mode = '000'): SpawnDownload | null {
  return spawnDownload(slug, flow, tier, mode, true);
}
/** Title read-ahead borrows this same manifest operation. Leaving the title
 * cancels only an unadopted prefetch, never a tap's foreground download. */
export function prefetchSpawnDownload(slug: string, tier: 'phone' | 'desktop', flow: 'client' | 'grid' = 'client', mode = '000'): {download: SpawnDownload; stop: () => void; drain: () => Promise<void>} | null {
  if (current?.foreground === true) return null;
  const download = spawnDownload(slug, flow, tier, mode, false);
  const stop = (): void => {
    if (current?.download === download && !current.foreground) {download.cancel(); current = undefined;}
  };
  return download === null ? null : {download, stop, drain: async () => {
    stop();
    while (nativeCacheWork.size > 0) await Promise.allSettled(nativeCacheWork);
  }};
}
const get = (value: unknown, key: string): unknown => typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
let zoneBank: {readonly text: string; readonly slugs: ReadonlySet<string>} | undefined;
/** Whether `/assets/<slug>/` names a cooked zone this page can download (a placed one or one its bank lists), not an engine
 *  folder (`/assets/tex/`): only a zone's reads look in its parts. The bank is parsed once per text. */
function cookedZoneSlug(slug: string): boolean {
  // `/assets/spawn/` is no zone: no placed row or bank key names it
  if (typeof document === 'undefined') return false;
  if (placedSpawn(slug) !== undefined) return true;
  const text = bootBankText() ?? '';
  if (zoneBank?.text !== text) {
    const client = text === '' ? undefined : get(get(JSON.parse(text) as unknown, 'spawnManifests'), 'client');
    zoneBank = {text, slugs: new Set(typeof client === 'object' && client !== null ? Object.keys(client).map(bareSlug) : [])};
  }
  return zoneBank.slugs.has(bareSlug(slug));
}
function bookSelection(book: unknown, slug: string, flow: 'client' | 'grid', tier: 'phone' | 'desktop', mode: string): SpawnManifestAddress | null {
  // Stored cooks name the product (`proto`); its authored route can be
  // `_proto`. Preserve exact build rows, then use that product's cook row.
  const roots = flow === 'grid' ? get(get(book, flow), mode) : get(book, flow), pair = get(get(roots, slug) ?? get(roots, bareSlug(slug)), tier);
  return pair === undefined ? null : readSpawnManifestAddress(pair);
}
/** The packs book's row, or SA48's whole-level row for a slug placed after the build (`placedSpawn.ts`): the book never has one. */
async function packsSelection(slug: string, flow: 'client' | 'grid', tier: 'phone' | 'desktop', mode: string): Promise<SpawnManifestAddress | null> {
  // NB2 (J494): an installed rooms' copy wins over the build's own row
  return placedSpawn(slug)?.whole[tier] ?? bookSelection(await readPacksBook(), slug, flow, tier, mode);
}
/** A book's page path (`/assets/spawn/…`) on the packs base: a J138 home or the page resolves it as a URL path. */
function onPacks(path: string, packs: string): string {
  // PV4: a cooked zone's manifest or part is read at its object key
  const object = path.startsWith('/') && !path.startsWith('//') ? cookedObjectURL(path) : undefined;
  return object ?? new URL(path, packs).href;
}
/** J138: where a cooked shard's manifests and parts live, when the bake says it isn't this origin. Its files keep their
 * page URLs: a part delivers them, and the product reads them by those. */
function packBase(home: unknown, slug: string): string {
  const shards = get(home, 'shards'), base = get(home, 'base');
  // a bake names a stored cook by its product slug (`proto`); a placement asks by its authored one (`_proto`)
  if (Array.isArray(shards) && shards.some((row: unknown) => typeof row === 'string' && bareSlug(row) === bareSlug(slug)) && typeof base === 'string') return base;
  return document.baseURI;
}
const LOOSE_FOLDER = /^loose\/[a-f0-9]{64}\/$/u;
let bakedHome: {readonly text: string; readonly folders: ReadonlyMap<string, string>} | undefined;
/** SA48 (4de1e703e): a stored cook this build baked keeps its loose files (header, discovery, programs, every `/shardfiles/<slug>/`
 *  file) only under its upload's folder, which the bake names in `spawnManifests.home.loose`, as a placed slug's are under its own.
 *  Its page path read there; undefined for every other path. The bank is parsed once per text, not per read. */
function bakedLoose(pathname: string, search = ''): string | undefined {
  const owner = looseSlug(pathname);
  if (owner === undefined || typeof document === 'undefined') return undefined;
  const text = bootBankText() ?? '';
  if (bakedHome?.text !== text) {
    const folders = new Map<string, string>();
    const home = text === '' ? undefined : get(get(JSON.parse(text) as unknown, 'spawnManifests'), 'home'), loose = get(home, 'loose');
    if (typeof loose === 'object' && loose !== null) for (const [name, folder] of Object.entries(loose)) {
      if (typeof folder === 'string' && LOOSE_FOLDER.test(folder)) folders.set(bareSlug(name), new URL(folder, packBase(home, name)).href);
    }
    bakedHome = {text, folders};
  }
  const folder = bakedHome.folders.get(owner);
  return folder === undefined ? undefined : new URL(`.${pathname}${search}`, folder).href;
}
/** QA 11-23-b row 20 (staging, 16:50 UTC: every fresh boot failed "Download paused · the connection dropped"): a spawn
 *  manifest lists a neighbour's loose files (its discovery) at the bytes this build baked. When the rooms move that neighbour to an
 *  upload (NB2), its upload folder holds other bytes, or none yet, and the size check failed the whole download. A manifest reads
 *  its own slug's files where they are stored; a neighbour's stay the build's own copy, which matches the manifest. */
function manifestLoose(pathname: string, search: string, shard: string): string | undefined {
  const owner = looseSlug(pathname);
  return owner !== undefined && owner !== bareSlug(shard) ? bakedLoose(pathname, search) : storedLoose(pathname, search);
}
/** Where a loose page path is read: a placed slug's upload folder, a baked stored cook's, or undefined (this page or the base). */
function storedLoose(pathname: string, search = ''): string | undefined { return cookedObjectURL(pathname, search) ?? placedLoose(pathname, search) ?? bakedLoose(pathname, search); }
/** Optional recorded programs use the cook's actual inventory. Null means the cook published no such file. */
export function shardPackBase(slug: string): string | null {
  const text = document.getElementById('boot-module-files')?.textContent;
  if (!text) return document.baseURI;
  // SA48: a slug placed after the build has the cook's own inventory
  const placed = placedSpawn(slug);
  if (placed !== undefined) return placed.programs ? placed.loose : null;
  const bank: unknown = JSON.parse(text), recorded = get(bank, 'entryPrograms');
  if (get(recorded, slug) === false || get(recorded, bareSlug(slug)) === false) return null;
  const home = get(get(bank, 'spawnManifests'), 'home'), base = packBase(home, slug);
  const loose = get(get(home, 'loose'), bareSlug(slug));
  return typeof loose === 'string' && /^loose\/[a-f0-9]{64}\/$/u.test(loose) ? new URL(loose, base).href : base;
}
/** DL10: a shard's recorded entry programs, or null when its cook published none. The file carries the product slug: a
 *  placement's authored `_proto` reads `/programs/proto.json` (an authored-name read 404s, TEMPLATE-E2E TE13). */
export function entryProgramsURL(slug: string): string | null {
  // PV5: a cooked zone's programs are wherever its index maps them (`common/` when the shardfile carries them, else its cook)
  const cooked = placedSpawn(slug)?.programs === true ? cookedObjectURL(`/programs/${bareSlug(slug)}.json`) : undefined;
  if (cooked !== undefined) return cooked;
  const base = shardPackBase(slug);
  return base === null ? null : new URL(`programs/${bareSlug(slug)}.json`, base).href;
}
/** OFFLINE OF12: the build bakes production's asset cache name (one bundle serves every channel); a page keeps its spawn
 *  files in its own channel's (`assetCacheName`), as the service worker of that channel does. */
const channelCache = (baked: unknown): unknown => typeof baked === 'string' ? assetCacheName() : baked;
/** `leave`: a foreground download (the page is entering the zone); every other read (the title's read-ahead, a held check, a part
 *  table) only asks, and gets null for a zone the page can't load yet. */
function spawnSelection(slug: string, flow: 'client' | 'grid', tier: 'phone' | 'desktop', mode: string, leave = false): {address: SpawnManifestAddress; cacheName: unknown; base: string} | null {
  const text = document.getElementById('boot-module-files')?.textContent; if (!text) return null;
  // NB2 (J494, Jake 2026-11-22): the page never plays other bytes than the rooms run
  const rooms = behindRooms(slug);
  // QA 11-24 row 20 (J501): no plain error. QA 11-25 row 35: the entering page shows the updating card and waits for the cook; a
  // read that only asks never navigates (the title's read-ahead of the selected zone left the title in a loop, 76 loads in 90 s)
  if (rooms !== undefined) { if (!leave) return null; throw leaveForRoomsRevision(slug, rooms).error; }
  const manifests = get(JSON.parse(text), 'spawnManifests');
  // SA48: a slug placed after the build reads the cook's entry rows from the store, on either flow (no build has its grid manifest;
  // the grid's own code and seams are this page's and load as they always do). NB2: so does a build's own slug whose rooms run
  // another upload, ahead of the build's row.
  const placed = placedSpawn(slug), cooked = placed?.entry[tier];
  if (placed !== undefined && cooked !== undefined) return {address: cooked, cacheName: channelCache(get(manifests, 'cacheName')), base: placed.base};
  const address = bookSelection(manifests, slug, flow, tier, mode);
  return address === null ? null : {address, cacheName: channelCache(get(manifests, 'cacheName')), base: packBase(get(manifests, 'home'), slug)};
}
/** DL16: the packs book (the whole level with its parts) is this build's own file, fetched only with Runtime packs on,
 * so the default page carries nothing for an off row. */
declare const __BUILD_ID__: string;
let packsBook: {readonly url: string; readonly book: Promise<unknown>} | undefined;
const PACKS_BOOK_MS = 20_000;
/** FM6 mode 35 (meta MMO-FAILURE-MODES-PLAN): a server error or busy answer on the book is read again on content's ladder (a
 *  429's Retry-After as told, at least 2 s) for up to BOOK_TRIES reads, the loading card saying `book-5xx` meanwhile, before the
 *  named refusal. FM3's proof found a single 503 refusing the whole start ("Something broke"). A 404 still refuses at once. */
const BOOK_LINE = 'The world\'s book didn\'t arrive';
const BOOK_TRIES = 6, BOOK_LADDER_MS: readonly number[] = [2000, 4000, 8000, 16_000, 30_000];
/** Meta FAST-ENGINE-RELEASE FER29: one book read's limit. The fetch's own abort signal was its only bound, so a read the abort
 *  never settled held the page for good: v0.1.112's staging tour sat 90 s on "Spawn download · 0 / 0 files" (the book not yet
 *  read), with the selected discovery held behind the listing and no card, no refusal and no retry. `expired` rejects at the
 *  limit whatever the fetch does, so the book is a named refusal in 20 s, and the load runs it again (`awaitSpawnListing`). */
interface BookLimit {readonly signal: AbortSignal; readonly expired: Promise<never>; readonly timedOut: () => boolean; readonly stop: () => void}
function bookLimit(): BookLimit {
  const signal = AbortSignal.timeout(PACKS_BOOK_MS), scope = new Scope('packs-book-limit');
  let fired = false;
  const expired = new Promise<never>((_resolve, reject) => {
    const fail = (): void => { fired = true; reject(new Error(`Packs book did not arrive in ${PACKS_BOOK_MS / 1000} s`)); };
    if (signal.aborted) { fail(); return; }
    scope.listen(signal, 'abort', fail, {once: true});
    scope.timeout(PACKS_BOOK_MS, fail);
  });
  void expired.catch(() => undefined);
  return {signal, expired, timedOut: () => fired || signal.aborted, stop: () => { scope.dispose(); }};
}
async function bookResponse(url: string, fresh: () => BookLimit, stalled: (error: unknown) => never): Promise<Response> {
  let wait: number | undefined, shellFoot: HTMLElement | null = null;
  const observation = new Scope('packs-book-observation');
  let recovered = false;
  try {
    for (let attempt = 0; ; attempt++) {
      // each read has its own 20 s limit (DL21), body included; the waits between reads are the ladder's, not a stall
      const limit = fresh();
      const response = await Promise.race([fetch(url, {signal: limit.signal}), limit.expired]).catch(stalled);
      if (response.ok) { recovered = true; return response; }
      const busy = response.status === 429 || response.status >= 500;
      if (!busy || attempt + 1 >= BOOK_TRIES) throw new Error(`Packs book unavailable (${response.status})`);
      void response.body?.cancel().catch(() => undefined);
      const told = Number(response.headers.get('retry-after'));
      const ms = Math.max(2000, response.status === 429 && Number.isFinite(told) && told > 0 ? Math.min(told, 60) * 1000 : BOOK_LADDER_MS[attempt] ?? 30_000);
      // at START, before Loading owns the card, only the shell's foot is on screen: it says so too (Loading repaints it later)
      const foot = document.querySelector?.<HTMLElement>('.ws-load [data-el="foot"]') ?? null;
      if (foot !== null) { foot.textContent = BOOK_LINE; foot.dataset['failmode'] = 'book-5xx'; shellFoot = foot; showFailure(observation, foot, 'book-5xx'); }
      if (wait === undefined) wait = beginLoadingWait('Packs book', {kind: 'file', resource: url, failmode: 'book-5xx', line: BOOK_LINE, dueAt: diagnosticNow() + ms});
      else { finishLoadingWait(wait); wait = beginLoadingWait('Packs book', {kind: 'file', resource: url, failmode: 'book-5xx', line: BOOK_LINE, dueAt: diagnosticNow() + ms}); }
      const pause = new Scope('packs-book-retry');
      try { await new Promise<void>(resolve => { pause.timeout(ms, resolve); }); } finally { pause.dispose(); }
    }
  } finally {
    if (wait !== undefined) finishLoadingWait(wait);
    if (shellFoot !== null) clearFailure(shellFoot, recovered ? 'recovered' : 'replaced', observation);
    observation.dispose();
    if (shellFoot?.dataset['failmode'] === 'book-5xx') { delete shellFoot.dataset['failmode']; shellFoot.textContent = ''; }
  }
}
function readPacksBook(): Promise<unknown> {
  const url = contentURL(new URL(`/${packsBookPath(__BUILD_ID__)}`, document.baseURI).href);
  if (packsBook?.url === url) return packsBook.book;
  const book = (async () => {
    try {
      // DL21 (E526): a stalled book is a named refusal with the loading card's retry, never an endless wait.
      // The limit covers the body too (sp-x9): a stalled body is the same named refusal.
      let limit: BookLimit | undefined;
      const stalled = (error: unknown): never => {
        throw limit?.timedOut() === true ? new Error(`Packs book did not arrive in ${PACKS_BOOK_MS / 1000} s`) : error;
      };
      let value: unknown;
      try {
        const response = await bookResponse(url, () => { limit?.stop(); limit = bookLimit(); return limit; }, stalled);
        const read = limit;
        value = await (read === undefined ? response.json() : Promise.race([response.json(), read.expired])).catch(stalled);
      } finally { limit?.stop(); }
      // Bound to its purpose and this build: a valid default book or another build's book is refused (sp-x9).
      if (get(value, 'book') !== 'packs' || get(value, 'build') !== __BUILD_ID__) throw new Error('Packs book is not this build\'s whole-level book');
      return value;
    } catch (error) {
      if (packsBook?.url === url) packsBook = undefined; // a failed read is not kept: the next attempt fetches again
      throw error;
    }
  })();
  packsBook = {url, book};
  return book;
}
/** ZONE-ENTRY ZE14: whether this device holds a level's whole download: its manifest and every file it lists are in a cache
 *  (the service worker's or this page's own). Offline, a gate to a cell it never downloaded shows "Not downloaded" and never
 *  starts an entry that would stop on its loading card. Reads caches only; a manifest or packs book it can't read is a no. */
export async function spawnHeld(slug: string, flow: 'client' | 'grid', tier: 'phone' | 'desktop', mode = '000'): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  try {
    const selected = spawnSelection(slug, flow, tier, mode); if (selected === null) return false;
    const address = packsOn ? await packsSelection(slug, flow, tier, mode) : selected.address;
    if (address === null) return false;
    const held = await caches.match(onPacks(address.url, selected.base), {ignoreVary: true});
    if (held === undefined || !held.ok) return false;
    const manifest = readSpawnManifest(await held.json());
    // a member is kept under its page URL (`keep`) or, on a content base, the content URL the service worker read it by
    const match = async (url: string): Promise<Response | undefined> => await caches.match(url, {ignoreVary: true}) ?? (contentURL(url) === url ? undefined : caches.match(contentURL(url), {ignoreVary: true}));
    const found = await Promise.all(manifest.files.map(file => match(new URL(file.url, document.baseURI).href)));
    return found.every(response => response !== undefined && response.ok);
  } catch { return false; }
}
/** Adopt only a matching complete live operation. This performs no cache or
 * network IO and never promotes a receipt, saved size or inferred progress. */
export function adoptCompletedSpawnDownload(slug: string, flow: 'client' | 'grid', tier: 'phone' | 'desktop', mode = '000'): SpawnDownload | null {
  const key = packsOn ? `packs:${flow}|${slug}|${tier}|${mode}` : (() => { const selected = spawnSelection(slug, flow, tier, mode); return selected === null ? null : addressKey(selected.address); })();
  const held = current;
  if (key === null || held === undefined || held.key !== key || !held.download.snapshot().complete) return null;
  held.foreground = true; markForeground(held.download);
  return held.download;
}
/** DL18: the held-parts index's own key in the asset cache; no page or worker route serves it. */
const HELD_PARTS = new URL('/__wildshard/spawn-held-parts', typeof location === 'undefined' ? 'http://localhost/' : location.href).href;
/** A held member's cache entry is usable: a 200 that is not a page, exactly `bytes` long. `keep` writes the decoded
 * length as Content-Length; an entry the network wrote may carry its encoded length instead, so its body is measured. */
async function heldMember(response: Response | undefined, bytes: number): Promise<boolean> {
  if (response?.status !== 200 || /\btext\/html\b/iu.test(response.headers.get('content-type') ?? '')) return false;
  const length = response.headers.get('content-length');
  if (length !== null && response.headers.get('content-encoding') === null) { void response.body?.cancel().catch(() => undefined); return Number(length) === bytes; }
  return (await response.arrayBuffer()).byteLength === bytes;
}
async function readHeldParts(response: Response | undefined): Promise<HeldParts> {
  const value: unknown = response === undefined ? {} : await response.json();
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string[]] =>
    /^[a-f0-9]{64}$/u.test(entry[0]) && Array.isArray(entry[1]) && entry[1].every(url => typeof url === 'string')));
}
// Cache API operations have no AbortSignal. A title's navigation explicitly
// stops its producer and drains these calls before destroying their context.
function nativeCacheCall<T>(read: () => Promise<T>): Promise<T> {
  const work = read(); nativeCacheWork.add(work);
  void work.then(() => nativeCacheWork.delete(work), () => nativeCacheWork.delete(work));
  return work;
}
/** SF29: the page's module loader reads this code file itself: it already read it over HTTP (a resource entry for its URL
 *  that no fetch made; a fetch's entry, the download's own or a worker's, is no proof the loader holds it), or it is the
 *  bank's optional code, which the loader imports on demand (one zone's two startup chunks at control). */
export function pageLoadedCode(url: string, entries: readonly Pick<PerformanceResourceTiming, 'name' | 'initiatorType'>[], optional: ReadonlySet<string> = new Set()): boolean {
  if (!spawnCode(url)) return false;
  const page = typeof location === 'undefined' ? undefined : location.href, want = new URL(url, page);
  if (optional.has(want.pathname) && (page === undefined || want.origin === new URL(page).origin)) return true;
  return entries.some(entry => {
    if (entry.initiatorType === 'fetch' || entry.initiatorType === 'xmlhttprequest' || entry.initiatorType === 'beacon') return false;
    const seen = new URL(entry.name, page);
    return seen.origin === want.origin && seen.pathname === want.pathname;
  });
}
/** The boot bank's optional code paths (`optional.files`), empty on a page without a bank. */
export function optionalCodePaths(bank: string | null | undefined): ReadonlySet<string> {
  if (bank === null || bank === undefined || bank === '') return new Set();
  let files: unknown;
  try { files = get(get(JSON.parse(bank), 'optional'), 'files'); } catch { return new Set(); }
  return new Set(Array.isArray(files) ? files.flatMap((row: unknown) => Array.isArray(row) && typeof row[0] === 'string' ? [row[0]] : []) : []);
}
/** PLAY-IN-30S TP18: `SpawnDownloadPorts.land` through one worker (`memberLanding.worker.ts`), which hashes each member and
 *  keeps it in the `cacheName` store. Each member goes over as its own copy, transferred, since a member is a view into its
 *  part. A worker that cannot start or fails answers undefined from then on, and the page lands members itself. */
export function memberLander(cacheName: string, start: () => Worker = () => new Worker(new URL('memberLanding.worker.ts', import.meta.url), {type: 'module', name: 'spawn-member-landing'})): NonNullable<SpawnDownloadPorts['land']> {
  let worker: Worker | null | undefined, next = 0;
  const waiting = new Map<number, (landing: MemberLanding | undefined) => void>();
  const broken = (): void => { worker?.terminate(); worker = null; for (const answer of waiting.values()) answer(undefined); waiting.clear(); };
  const running = (): Worker | null => {
    if (worker !== undefined) return worker;
    try {
      const started = start();
      started.onmessage = (event: MessageEvent<{id: number; match?: boolean; kept?: boolean; failure?: string; quota?: boolean; error?: string}>): void => {
        const {id, match, kept, failure, quota, error} = event.data, answer = waiting.get(id); waiting.delete(id);
        answer?.(error !== undefined || match === undefined ? undefined : {match, kept: kept === true, ...(failure === undefined ? {} : {failure}), ...(quota === true ? {quota} : {})});
      };
      started.onerror = (event: ErrorEvent): void => { event.preventDefault(); broken(); };
      worker = started;
    } catch { worker = null; }
    return worker;
  };
  return (row, member) => {
    const to = running();
    if (to === null) return Promise.resolve(undefined);
    const id = next++, bytes = member.slice();
    return new Promise(resolve => {
      waiting.set(id, resolve);
      try { to.postMessage({id, url: new URL(row.url, document.baseURI).href, hash: row.hash, type: row.type, cache: cacheName, keep: row.keep, bytes}, [bytes.buffer]); }
      catch { waiting.delete(id); resolve(undefined); }
    });
  };
}
function downloadPorts(cacheName: unknown, packs: boolean): SpawnDownloadPorts {
  const store = typeof caches === 'undefined' ? null : typeof cacheName === 'string' ? nativeCacheCall(() => caches.open(cacheName)) : null;
  const controller = navigator.serviceWorker?.controller;
  const optional = optionalCodePaths(typeof document === 'undefined' ? null : document.getElementById('boot-module-files')?.textContent);
  return {
    fetch: (url, signal, init) => downloadFetch()(url, {...init, signal}),
    cached: url => nativeCacheCall(async () => typeof caches === 'undefined' ? undefined : store === null ? caches.match(url, {ignoreVary: true}) : (await store).match(url, {ignoreVary: true})),
    // Native bulk enumeration can outlive a title navigation in WebKit.
    // Each requested member retains its own authoritative cache check.
    ...(store === null || controller !== undefined && controller !== null ? {} : {store: (url: string, response: Response) => nativeCacheCall(async () => {await (await store).put(url, response);})}),
    ...(store === null || !packs ? {} : {packs: true, keep: (url: string, response: Response) => nativeCacheCall(async () => {await (await store).put(url, response);})}),
    ...(store === null || !packs || typeof cacheName !== 'string' || typeof Worker === 'undefined' ? {} : {land: memberLander(cacheName)}),
    ...(packs ? {whole: true} : {}),
    ...(controller !== undefined && controller !== null || typeof performance === 'undefined' ? {} : {loaded: url => pageLoadedCode(url, performance.getEntriesByType('resource') as PerformanceResourceTiming[], optional)}),
    ...(store === null || !packs ? {} : {held: {
      read: () => nativeCacheCall(async () => readHeldParts(await (await store).match(HELD_PARTS))),
      write: (index: HeldParts) => nativeCacheCall(async () => {await (await store).put(HELD_PARTS, Response.json(index));}),
    }}),
  };
}
/** A download whose manifest is known only after the packs book arrives; until then its progress is unknown. */
function lateDownload(start: (signal: AbortSignal) => Promise<SpawnDownload>): SpawnDownload {
  const controller = new AbortController(), inner = start(controller.signal);
  let resolved: SpawnDownload | undefined, failure: string | null = null, cancelled = false;
  const listeners = new Map<(snapshot: SpawnDownloadSnapshot) => void, () => void>();
  let markStopped = (_reason: unknown): void => undefined;
  const stopped = new Promise<never>((_resolve, reject) => { markStopped = reject; });
  const waiting = (): SpawnDownloadSnapshot => ({progressKnown: false, totalBytes: 0, completedBytes: 0, cachedBytes: 0, filesTotal: 0, filesDone: 0, complete: false, error: failure});
  const work = (async () => {
    let download: SpawnDownload;
    try { download = await inner; } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      for (const listener of listeners.keys()) listener(waiting());
      throw error;
    }
    resolved = download;
    if (cancelled) download.cancel();
    for (const listener of listeners.keys()) listeners.set(listener, download.subscribe(listener));
    await download.ready;
  })();
  // a cancel settles at once, even while the packs book is still arriving (sp-x2's review)
  const ready = Promise.race([work, stopped]);
  void work.catch(() => undefined); void ready.catch(() => undefined);
  const listed = Promise.race([ready, (async () => { const download = await inner; await (download.listed ?? download.ready); })()]);
  void listed.catch(() => undefined);
  return {ready, listed, snapshot: () => resolved?.snapshot() ?? waiting(),
    subscribe: listener => {
      listeners.set(listener, resolved?.subscribe(listener) ?? (() => undefined));
      if (resolved === undefined) listener(waiting());
      return () => {listeners.get(listener)?.(); listeners.delete(listener);};
    },
    resolve: url => resolved?.resolve(url) ?? new URL(url, document.baseURI).href,
    cancel: () => {cancelled = true; controller.abort(); resolved?.cancel(); markStopped(new DOMException('Spawn download cancelled', 'AbortError')); for (const off of listeners.values()) off(); listeners.clear();}};
}
function spawnDownload(slug: string, flow: 'client' | 'grid', tier: 'phone' | 'desktop', mode: string, foreground: boolean): SpawnDownload | null {
  partTier = tier; installMemberLayer();
  const selected = spawnSelection(slug, flow, tier, mode, foreground); if (selected === null) return null;
  const key = packsOn ? `packs:${flow}|${slug}|${tier}|${mode}` : addressKey(selected.address);
  if (current !== undefined && current.key === key) {
    if (foreground && !current.foreground) holdUnlisted(current.download.ready, current.download.listed, slug);
    if (foreground) markForeground(current.download);
    current.foreground ||= foreground; return current.download;
  }
  // Runtime packs: this entry's whole-level manifest from the packs book. A missing, unreadable or entry-less book
  // fails the download (admission waits on it and refuses control with the reason); it never runs the default set and
  // reports it complete, which would break the whole-level rule (sp-x9's review of 40bc516d5c).
  const download = !packsOn ? downloadSpawnManifest(selected.address, downloadPorts(selected.cacheName, false), document.baseURI, selected.base, bareSlug(slug))
    : lateDownload(async signal => {
      const address = await packsSelection(slug, flow, tier, mode);
      signal.throwIfAborted();
      if (address === null) throw new Error(`Packs book has no ${flow} entry for ${slug} (${tier}, ${mode})`);
      if (address.url === selected.address.url) throw new Error('Packs book names the default manifest');
      return downloadSpawnManifest(address, downloadPorts(selected.cacheName, true), document.baseURI, selected.base, bareSlug(slug));
    });
  current?.download.cancel(); current = {key, download, foreground, again: () => spawnDownload(slug, flow, tier, mode, foreground)};
  trackOutcome(download, slug, packsOn);
  if (foreground) { markForeground(download); holdUnlisted(download.ready, download.listed, slug); }
  return download;
}
/** The entry's own download only: a title read-ahead never holds the title's reads. */
function holdUnlisted(ready: Promise<void>, listed: Promise<void> | undefined, slug: string): void {
  if (!installMemberLayer()) return;
  unlistedSlug = bareSlug(slug);
  const wait = ready.then(() => undefined, () => undefined), listing = listed === undefined ? null : listed.then(() => undefined, () => undefined);
  unlistedWait = wait; unlistedListing = listing; unlistedKnown = false;
  void wait.then(() => { if (unlistedWait === wait) unlistedWait = null; return undefined; });
  // only a listing that landed says a read is unlisted (a download without one holds every level read, as before)
  void listed?.then(() => { if (unlistedWait === wait) unlistedKnown = true; return undefined; }, () => undefined);
  void listing?.then(() => { if (unlistedListing === listing) unlistedListing = null; return undefined; });
}
export function currentSpawnDownload(): SpawnDownload | undefined { return current?.download; }
let rerunAdopter: ((download: SpawnDownload) => void) | null = null;
/** FM6 modes 36 and 44: the page's download refused (a part out of its reads), so it runs again from its manifest: the same entry,
 *  a new job (parts it stored are cache hits). Undefined when there is none, or the current one has not failed. */
export function retrySpawnDownload(): SpawnDownload | undefined {
  const was = current;
  if (was === undefined || was.download.snapshot().error === null) return undefined;
  current = undefined; was.download.cancel();
  const next = was.again() ?? undefined;
  if (next !== undefined) rerunAdopter?.(next);
  return next;
}
/** Meta FAST-ENGINE-RELEASE FER29: the entry's listing, which admission waits on before it reads the level. A download its book
 *  or a part refused runs again once (FM6, as finish.ts runs the whole set again), so a stalled book costs its 20 s limit, not the
 *  start; refused again, the refusal stands and the boot's fatal card names it. Resolves with the download that listed. */
export async function awaitSpawnListing(download: SpawnDownload): Promise<SpawnDownload> {
  try { await (download.listed ?? download.ready); return download; } catch (failure) {
    if (download.snapshot().error === null || (failure instanceof DOMException && failure.name === 'AbortError')) throw failure;
    const next = current?.download === download ? retrySpawnDownload() : undefined;
    if (next === undefined) throw failure;
    await (next.listed ?? next.ready);
    return next;
  }
}
/** The loading card paints the job that runs again (FM6), as it painted the first (entry.ts). One adopter: the page's card. */
export function adoptSpawnReruns(adopt: ((download: SpawnDownload) => void) | null): void { rerunAdopter = adopt; }

const mb = (bytes: number): string => (bytes / 1_000_000).toFixed(1);
/** Paint only the existing card's numbers/text, before engine imports. The
 * composition root unsubscribes when Loading adopts this same download. */
export function paintSpawnDownload(download: SpawnDownload, root: HTMLElement): () => void {
  const timing=bootTiming();if(timing!==undefined)(timing.work??={}).download=download.snapshot;
  return download.subscribe(row => {
    // Jake (2026-11-12): the percent is the ratio the head prints, never a second measure (engine boot/timing.ts downloadShown)
    const shown = downloadShown(row);
    const percent = row.complete ? 100 : row.progressKnown === false || shown.total === 0 ? null : Math.min(99, Math.floor(shown.done / shown.total * 100));
    root.dataset['download'] = percent === null ? '' : String(percent); root.dataset['entryDownloadBytes'] = String(row.totalBytes);
    root.dataset['declaredBytes'] = String(row.totalBytes); root.dataset['pendingBytes'] = String(row.totalBytes - row.completedBytes);
    root.dataset['cachedBytes'] = String(row.cachedBytes);
    root.dataset['readBytes'] = String(row.completedBytes); root.dataset['readCachedBytes'] = String(row.cachedBytes);
    root.dataset['readUnknownSourceBytes'] = '0'; root.dataset['readsClosed'] = String(row.complete);
    root.dataset['spawnFilesDone'] = String(row.filesDone); root.dataset['spawnFilesTotal'] = String(row.filesTotal);
    root.dataset['streamedBytes'] = String(row.streamedBytes ?? row.completedBytes);
    // LS3: once Loading takes this download (setDownloadSource marks the card) it paints the bar in tenths; painting here
    // too would put a whole percent back between its paints (WebKit, saved Ember: 95 → 95.4 → 95, untraced and backwards)
    if (root.dataset['downloadPainter'] === 'loading') return;
    const fact = root.querySelector('[data-el="dlFact"]'), pct = root.querySelector('[data-el="dlPct"]'), bar = root.querySelector<HTMLElement>('[data-el="dlBar"]');
    const text = row.wire ?? row;
    // LS2: the card's one size number, as Loading's loadingDownloadText writes it once it adopts this download
    if (fact !== null) fact.textContent = row.complete ? `${mb(Math.max(0, text.completedBytes - text.cachedBytes))} MB downloaded, ${mb(text.cachedBytes)} MB from cache`
      : `${mb(shown.done)} of ${mb(shown.total)} MB`;
    if (pct !== null) pct.textContent = percent === null ? '—' : String(percent);
    if (bar !== null) bar.style.width = `${percent ?? 0}%`;
    // DL21c: before Loading adopts the card its foot was empty for the whole download (Nine cold on the Simulator: 3.5 s
    // after the fresh-page swap with no named wait); it names the download as Loading's footer would ('Spawn download')
    const foot = root.querySelector('[data-el="foot"]');
    // FER29: a download whose list is not read yet names the book it waits on, and a refused one says so; '0 / 0 files' read as
    // an empty spawn set on v0.1.112's staging hold (open-plot-4-2's whole level is 292 files)
    if (foot !== null) foot.textContent = row.complete ? '' : row.error !== null ? `Spawn download stopped · ${row.error}`
      : row.progressKnown === false && row.filesTotal === 0 ? 'Now waiting for: Spawn download · the world\'s book'
        : `Now waiting for: Spawn download · ${row.filesDone} / ${row.filesTotal} files`;
  });
}
