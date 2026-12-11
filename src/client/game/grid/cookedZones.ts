import type {CookedPartMember} from '@wildshard/engine/boot/tables';
// Fix preview PV4 (meta docs/plans/MULTI-REPO-SAGA/2026-11-26-opus-fix-preview-PLAN.md; Jake, 2026-11-26: "preview should be getting the
// cooked packs from R2"): a page that bakes a zone table (PV2, `zoneTable.ts`) loads every zone from the cook. Each zone's index is read
// at `cooked.wildshard.io/<the table's key>` and checked against the table's row (slug, shard version, cook version, cook hash), never
// the page's own build (today's `placedContent.ts` `index.build` check): preview takes staging's cook. Its `objects` table, page path
// to object key under PV24's `common/` or `cooks/<cookVersion>/`, is installed in the content resolver (`contentBase.ts`), so the
// download, the title and the runtime keep their page paths and read the bytes where the cook stored them. Its manifests become the
// zone's spawn rows, as SA48 does for a placed slug. Anything else (no index, a 404, junk, another zone's index) gives nothing, and the
// zone's entry reports it (`COOKED_ZONE_MISSING`) for PV11's "Wildshard was updated" card instead of a silent 404.
import * as v from 'valibot';
import { Scope } from '@wildshard/engine/app/scope';
import { readSpawnManifest, readSpawnManifestAddress, type SpawnManifestAddress } from '../../../shared/game/shardfile/spawnManifest';
import { admissionRow, COOKED_ORIGIN, cookedIndexKey, cookedMemberAddresses, cookedObjectKey, readCookedIndexAddress, type CookedShardRef } from '../../../shared/game/shardfile/cookedPackPaths';
import { cookedMapPath } from '../../../shared/game/shardfile/cookedMapPath';
import { readZoneTable, ZONE_TABLE_ELEMENT_ID, zoneRef, type ZoneTable, type ZoneTableRow } from '../../../shared/game/grid/zoneTable';
import { installPlacedContent, type PlacedContent, type PlacedHero } from './placedContent';

const INDEX_BYTES = 4 * 1024 * 1024, MANIFEST_BYTES = 2_000_000, DISCOVERY_BYTES = 256 * 1024;
const size = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const ManifestRow = v.object({ url: v.pipe(v.string(), v.regex(/^\/assets\/spawn\/[a-z0-9_-]+-(?:entry|whole)-(?:phone|desktop)-[a-f0-9]{16}\.json$/u)),
  tier: v.picklist(['phone', 'desktop']), set: v.picklist(['entry', 'whole']), files: size, totalBytes: size, wireBytes: size,
  code: v.optional(v.object({ url: v.string(), bytes: size })) });
/** What the page reads of a cooked index beyond its address (`readCookedIndexAddress`): its manifests, header and admission row. */
const IndexRest = v.object({ header: v.string(), manifests: v.pipe(v.array(ManifestRow), v.maxLength(8)),
  verdict: v.optional(v.looseObject({ revision: v.string() })),
  verdicts: v.optional(v.record(v.string(), v.looseObject({ revision: v.string() }))) });
const DiscoveryCard = v.object({ data: v.object({ card: v.object({ thumb: v.string(), portrait: v.string(), landscape: v.string() }) }) });

/** The event a zone's entry dispatches when its cooked content is missing (PV11 owns the card it shows). */
export const COOKED_ZONE_MISSING = 'wildshard:cooked-zone-missing';

export interface CookedZonePorts {
  readonly fetch: typeof fetch;
  readonly signal: AbortSignal;
  /** The cooked bucket's origin (default `COOKED_ORIGIN`); a test serves its own. */
  readonly origin?: string;
  /** This page's validator revision; null admits by no row (as `placedContent.ts`). */
  readonly validator: string | null;
  /** A signed placement pins the raw upload as well as its canonical version. */
  readonly rawHash?: string;
  /** page-entry: the waits before each read again of a zone the network failed (no answer, a 5xx, a 429); default
   *  `RETRY_LADDER_MS`. A bucket that answers no (a 404, another cook's index) is never asked again. */
  readonly retryMs?: readonly number[];
}
/** page-entry (staging 2026-12-11): a zone read the network failed is read again after these waits before it counts as failed. */
export const RETRY_LADDER_MS: readonly number[] = [1000, 3000, 8000];
export interface CookedZone {
  readonly content: PlacedContent;
  /** Page path (leading `/`) to the absolute URL that holds it. */
  readonly objects: ReadonlyMap<string, string>;
  readonly members: readonly (readonly [string, CookedPartMember])[];
}

/** A read the network or the bucket could not answer now (a 5xx, a 429): worth reading again, unlike an answer that says no. */
class TransientReadError extends Error { override readonly name = 'TransientReadError'; }
async function bounded(response: Response, cap: number): Promise<ArrayBuffer> {
  if (!response.ok) {
    await response.body?.cancel();
    const status = `HTTP ${String(response.status)}`;
    throw response.status >= 500 || response.status === 429 ? new TransientReadError(status) : new Error(status);
  }
  const body = await response.arrayBuffer();
  if (body.byteLength > cap) throw new Error('Too large');
  return body;
}
const decode = (bytes: ArrayBuffer): unknown => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
/** One cooked identity is another's when both name the same index key. */
const same = (a: CookedShardRef, b: CookedShardRef): boolean => cookedIndexKey(a) === cookedIndexKey(b);

/** The table a page carries inline (`#ws-zone-table`), or undefined for a page with none. Throws on a broken one. */
export function bakedZoneTable(root: Pick<Document, 'getElementById'> = document): ZoneTable | undefined {
  const text = root.getElementById(ZONE_TABLE_ELEMENT_ID)?.textContent;
  return text === undefined || text === null || text === '' ? undefined : readZoneTable(JSON.parse(text));
}

/** One zone's cooked content, or undefined for anything but the table's own index of it. Never throws. */
export async function cookedZone(table: ZoneTable, row: ZoneTableRow, ports: CookedZonePorts): Promise<CookedZone | undefined> {
  const zone = await readCookedZone(table, row, ports);
  return zone === 'failed' ? undefined : zone;
}
/** Whether a failed read is the network's (fetch rejected, or a 5xx or 429), never the page's own abort. */
const transient = (error: unknown, signal: AbortSignal): boolean => !signal.aborted && (error instanceof TransientReadError || error instanceof TypeError);
/** `cookedZone`, saying `failed` when the network failed the read (worth reading again) rather than the bucket answering no. */
async function readCookedZone(table: ZoneTable, row: ZoneTableRow, ports: CookedZonePorts): Promise<CookedZone | 'failed' | undefined> {
  try {
    const ref = zoneRef(table, row), product = row.slug, at = (key: string): string => new URL(key, ports.origin ?? table.origin ?? COOKED_ORIGIN).href;
    // a detached call: `ports.fetch(…)` would run the browser's fetch with `ports` as its receiver (Illegal invocation)
    const read = ports.fetch, init: RequestInit = { credentials: 'omit', redirect: 'error', signal: ports.signal };
    const index = async (url: string, how: RequestInit) => {
      const body = decode(await bounded(await read(url, how), INDEX_BYTES));
      return { address: readCookedIndexAddress(body), rest: v.parse(IndexRest, body) };
    };
    let { address, rest } = await index(at(row.index), init);
    // FER14: the admission row this page's validator made, whether the index's first or a later one.
    let verdict = ports.validator === null ? rest.verdict : admissionRow(rest, ports.validator);
    if (ports.validator !== null && verdict === undefined) {
      // A re-judge adds its row to an index whose key stays, so a copy a service worker or the HTTP cache kept from before it
      // lacks the row (v0.1.127's held go-live: a v0.1.126 visit's indexes refused 20 zones). Read it once more past every
      // cache: a query no cache holds yet, and no stored answer.
      const fresh = new URL(at(row.index));
      fresh.searchParams.set('admission', ports.validator.slice(0, 16));
      ({ address, rest } = await index(fresh.href, { ...init, cache: 'no-cache' }));
      verdict = admissionRow(rest, ports.validator);
      if (verdict === undefined) return undefined;
    }
    if (!same(address, ref)) return undefined;
    if (ports.rawHash !== undefined && address.hash !== ports.rawHash) return undefined;
    const objects = new Map<string, string>();
    for (const path of Object.keys(address.objects)) {
      const key = cookedObjectKey(ref, address.objects, path);
      if (key !== undefined) objects.set(`/${path}`, at(key));
    }
    const object = (path: string): string => {
      const url = objects.get(path);
      if (url === undefined) throw new Error(`${row.slug}'s index maps no ${path}`);
      return url;
    };
    const addresses = await Promise.all(rest.manifests.map(async manifest => {
      const bytes = await bounded(await read(object(manifest.url), init), MANIFEST_BYTES);
      const parsed = readSpawnManifest(decode(bytes));
      // a row with a code list (OF5) counts the code rows the manifest keeps apart: only the shard and tier must agree then
      const whole = manifest.code === undefined && (parsed.files.length !== manifest.files || parsed.totalBytes !== manifest.totalBytes);
      if (parsed.shard !== product || parsed.tier !== manifest.tier || whole || parsed.files.length > manifest.files) throw new Error(`${manifest.url} is not its row`);
      return { manifest, address: readSpawnManifestAddress({ url: manifest.url, bytes: bytes.byteLength, totalBytes: manifest.totalBytes, files: manifest.files, wireBytes: manifest.wireBytes,
        ...(manifest.code === undefined ? {} : { code: manifest.code }) }) };
    }));
    const pick = (set: 'entry' | 'whole'): Partial<Record<'phone' | 'desktop', SpawnManifestAddress>> =>
      Object.fromEntries(addresses.filter(({ manifest }) => manifest.set === set).map(({ manifest, address: picked }) => [manifest.tier, picked]));
    const members = cookedMemberAddresses(address, at);
    const entry = pick('entry');
    if (entry.phone === undefined || entry.desktop === undefined) return undefined;
    const page = new URL('/', location.href).href;
    const card = await cookedCard(row.slug, objects, async url => bounded(await read(url, init), DISCOVERY_BYTES));
    const content: PlacedContent = { spawn: { slug: row.slug, entry, whole: pick('whole'), base: page, loose: page, listed: new Set([...objects.keys(), ...members.map(([path]) => path)]),
      programs: objects.has(`/programs/${row.slug}.json`),
      maps: objects.has(`/${cookedMapPath(row.slug, 'full')}`) && objects.has(`/${cookedMapPath(row.slug, 'cell')}`) },
    verdict: verdict === undefined ? null : { ...verdict, path: `/${rest.header}` }, ...(card === undefined ? {} : { card }) };
    return { content, objects, members };
  } catch (error) { return transient(error, ports.signal) ? 'failed' : undefined; }
}

/** HG4: the zone's hero, three images its discovery names and its index maps; undefined for anything less. Never throws. */
async function cookedCard(slug: string, objects: ReadonlyMap<string, string>, read: (url: string) => Promise<ArrayBuffer>): Promise<PlacedHero | undefined> {
  try {
    const discovery = objects.get(`/shardfiles/${slug}/discovery.json`);
    if (discovery === undefined) return undefined;
    const { card } = v.parse(DiscoveryCard, decode(await read(discovery))).data;
    const image = new RegExp(`^/shardfiles/${slug}/blobs/image/[a-f0-9]{64}\\.(?:jpe?g|png|webp)$`, 'u');
    const slot = (url: string): string | undefined => image.test(url) ? objects.get(url) : undefined;
    const thumb = slot(card.thumb), portrait = slot(card.portrait), landscape = slot(card.landscape);
    return thumb === undefined || portrait === undefined || landscape === undefined ? undefined : { thumb, portrait, landscape };
  } catch { return undefined; }
}

export interface CookedZonesRead {
  readonly installed: readonly string[];
  /** zones the bucket answered no for (no index, another cook's, junk): the "Wildshard was updated" card's */
  readonly missing: readonly string[];
  /** page-entry: zones the network failed past every read again; no card says the game was updated for these */
  readonly failed: readonly string[];
}
/** One zone, read again on `RETRY_LADDER_MS` while the network fails it. */
async function readWithRetries(table: ZoneTable, row: ZoneTableRow, ports: CookedZonePorts): Promise<CookedZone | 'failed' | undefined> {
  const scope = new Scope('grid.cooked-zone-retry');
  try {
    for (const wait of [...ports.retryMs ?? RETRY_LADDER_MS, undefined]) {
      const zone = await readCookedZone(table, row, ports);
      if (zone !== 'failed' || wait === undefined || ports.signal.aborted) return zone;
      await new Promise<void>(resolve => { scope.timeout(wait, resolve); scope.listen(ports.signal, 'abort', () => { resolve(); }); });
    }
    return 'failed';
  } finally { scope.dispose(); }
}
/** Every zone of the table, read at once; each one found is installed (its objects, then its spawn rows), each one not is named. */
export async function learnCookedZones(table: ZoneTable, ports: CookedZonePorts): Promise<CookedZonesRead> {
  const read = await Promise.all(table.zones.map(async row => ({ row, zone: await readWithRetries(table, row, ports) })));
  const installed: string[] = [], missing: string[] = [], failed: string[] = [];
  for (const { row, zone } of read) {
    if (zone === 'failed') { failed.push(row.slug); continue; }
    if (zone === undefined) { missing.push(row.slug); continue; }
    installPlacedContent({...zone.content,cooked:zone});
    installed.push(row.slug);
  }
  if (missing.length > 0 && typeof dispatchEvent === 'function') dispatchEvent(new CustomEvent(COOKED_ZONE_MISSING, { detail: { slugs: missing, cook: `${table.cookVersion}/${table.cookHash.slice(0, 12)}` } }));
  return { installed, missing, failed };
}

/** page-entry: how long an entering page waits for its zone table's read before it says the world's files did not arrive. The
 *  title waits only `PLACED_DEADLINE_MS` (3 s) and paints; an entry has no build files to go on with (a zoneless page holds no zone
 *  file), so it waits, the card naming the wait. Staging 2026-12-11: API reads up to 9.6 s on one slow network. */
export const ENTRY_ZONES_DEADLINE_MS = 90_000;
/** What an entering page's wait for its zone found: `ready`, or why it cannot enter (the read did not settle in time, the bucket
 *  has no copy of this zone, or the network failed it past every read again). */
export type EntryZones = { readonly ok: true } | { readonly ok: false; readonly why: 'late' | 'missing' | 'failed' };
/** page-entry: the zone table's read for an entering page, until it settles or `deadlineMs` passes; `zone` is the entered zone's
 *  slug. A zone not in the table (none, or one this page builds itself) never waits on it. */
export async function entryZones(read: Promise<CookedZonesRead | undefined>, table: ZoneTable | undefined, zone: string,
  { deadlineMs = ENTRY_ZONES_DEADLINE_MS }: { readonly deadlineMs?: number } = {}): Promise<EntryZones> {
  const slug = zone.replace(/^_/u, '');
  if (table === undefined || !new Set(table.zones.map(row => row.slug)).has(slug)) return { ok: true };
  const scope = new Scope('grid.entry-zones');
  try {
    const late = new Promise<'late'>(resolve => { scope.timeout(deadlineMs, () => { resolve('late'); }); });
    const answer = await Promise.race([read.catch(() => undefined), late]);
    if (answer === 'late') return { ok: false, why: 'late' };
    if (answer?.installed.includes(slug) === true) return { ok: true };
    return { ok: false, why: answer === undefined || answer.failed.includes(slug) ? 'failed' : 'missing' };
  } finally { scope.dispose(); }
}
