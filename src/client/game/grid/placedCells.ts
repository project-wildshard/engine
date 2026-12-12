// SHARD-AUTHORING SA33 to SA35, the page half (meta SHARD-AUTHORING-PLAN): a released page (staging, production) learns the cells the API
// placed after its build, at runtime, from the same signed placement file the MMO reads (`<channel>-placements.json`, SA33a).
// Its build bakes the pinned grid (`catalogue.json`, C3); the MMO's grid is that plus this file, so without it a placed shard had no
// Shard Select card and its zone landed on the deck. The file is believed only under the API's placement key, as the box and
// SA35's preview bake believe it. A missing, late, unreadable or refused file keeps the build's grid: boot never waits past
// `PLACED_DEADLINE_MS` and never fails here. The bucket sends it `no-store`, the read asks `no-store`, and the service worker passes
// release-origin requests to the network.
// OFFLINE OF20: the device keeps the last file it believed (its text, in OF0's `gridRoute` slot, beside the world's kept word), and
// the next page installs it at once, its signature checked again: offline, or on a link that hangs past the deadline, Shard Select
// still has the cells this device last saw. A fresh file read in time replaces it, from the build's own catalogue; a 404 drops it.
// PAGE-SIZE (time to the title): the device keep imports the saves slots (about 1.2 MB of chunks) only when it is read or written,
// never on the title's path: online it is read only once the fresh read is slow (`KEPT_AFTER_MS`) or fails, and written a while after.
import * as v from 'valibot';
import { Scope } from '@wildshard/engine/app/scope';
import type { Json, jsonSlot } from '@wildshard/engine/saves/slots';
import { GRID_RADIUS } from '@wildshard/format/contentBounds';
import { adoptSlugAliases } from '../../../shared/game/slugNames';
import { PLACEMENT_PUBLIC_KEY, PlacementSchema, SignedPlacementSchema, placementsURL, type PlacementFile } from '../../../shared/game/grid/placementRows';
import { bareSlug, installCatalogue, installedCatalogue, type CatalogueDocument } from '../../../shared/game/grid/catalogueSlot';
import { clearBehindRooms, markBehindRooms } from '../boot/placedSpawn';
import { noteFollowed, sessionHints, type RoomsHints } from './roomsRevision';
import { findTitleManifest, installTitleManifests, titleManifests, type TitleManifest } from '../shard/titleList';
import { catalogueCards, catalogueShardVersion } from './placedCards';
import { bakedZoneTable, cookedZone } from './cookedZones';
import { installPlacedContent, type PlacedContent } from './placedContent';
import { zoneRef } from '../../../shared/game/grid/zoneTable';
import { cookedIndexKey } from '../../../shared/game/shardfile/cookedPackPaths';
import { parseGridCatalogue } from '../../../shared/game/grid/catalogue';

/** How long a page's boot waits for the file: GO4's 3 s, the world word's own deadline. A slower answer leaves the build's grid. */
export const PLACED_DEADLINE_MS = 3000;
/** OF20 with the title's time: an online page reads its kept file only once the fresh read has taken this long (or failed). */
export const KEPT_AFTER_MS = 600;
/** QA 11-25 row 35: each of the updating card's checks of the cook's index has its own deadline. */
const RECHECK_DEADLINE_MS = 15_000;
/** How long after the fresh file is believed the device keep writes it (its slots chunks load then, off the title's path). */
export const KEEP_WRITE_AFTER_MS = 5000;

type Cell = PlacementFile['cells'][number];
const hexBytes = (hex: string): Uint8Array<ArrayBuffer> => Uint8Array.from(hex.match(/../gu) ?? [], pair => Number.parseInt(pair, 16));

/** The file's text as what it says: WebCrypto's Ed25519 under `publicKey` (SPKI DER in hex), then the box's own schema. It throws on a
 *  bad signature, before a byte of the body is believed, and where a browser has no Ed25519. */
export async function readSignedPlacement(text: string, publicKey: string = PLACEMENT_PUBLIC_KEY): Promise<PlacementFile> {
  const signed = v.parse(SignedPlacementSchema, JSON.parse(text));
  const key = await crypto.subtle.importKey('spki', hexBytes(publicKey), { name: 'Ed25519' }, false, ['verify']);
  if (!await crypto.subtle.verify({ name: 'Ed25519' }, key, hexBytes(signed.signature), new TextEncoder().encode(signed.body))) throw new Error('A placement file has a bad signature');
  return v.parse(PlacementSchema, JSON.parse(signed.body));
}

/** Where this page reads its placed cells: its world's channel's placement file, or null for a page with no world (preview bakes
 *  staging's cells at deploy, SA35; a solo build has none). `__WS_PLACEMENTS__`, a proof's own address, wins when set. */
export function placementsOf(scope: { readonly __WS_WORLD__?: unknown; readonly __WS_PLACEMENTS__?: unknown }): string | null {
  if (typeof scope.__WS_PLACEMENTS__ === 'string') return scope.__WS_PLACEMENTS__;
  const world = scope.__WS_WORLD__;
  const release = typeof world === 'object' && world !== null && 'release' in world && typeof world.release === 'string' ? world.release : null;
  return release === null ? null : placementsURL(release);
}

/** What adding a file's cells to a catalogue gave: the catalogue to install, the cells it took, and why any was left out. */
export interface Placed { readonly document: CatalogueDocument; readonly added: readonly Cell[]; readonly left: readonly string[] }
/**
 * The catalogue with the file's cells after the build's own. A cell is left out as the MMO's `placeCell` (`gridCells.ts`) refuses it, rule
 * for rule: an instance placed elsewhere, off the 7 × 7, a slug that already has a cell (or names a cell), an instance that is a placed
 * shard's slug, a taken spot. A cell the build already places the same way is kept once. A slug this build has no card or product for
 * (`known` false: an upload after the build the API's catalogue does not card, SA46) is left out too. `placed` names the slugs the file
 * added, which the title deck checks against its card policy.
 */
export function addPlacedCells(document: CatalogueDocument, file: PlacementFile, known: (slug: string) => boolean = () => true): Placed {
  const added: Cell[] = [], left: string[] = [];
  const shards = new Map<string, string>(), cells = new Map<string, string>(), spots = new Map<string, string>();
  for (const row of document.grid.cells as readonly Cell[]) { shards.set(row.instance, row.slug); cells.set(row.slug, row.instance); spots.set(row.cell.join(','), row.instance); }
  for (const row of file.cells) {
    const [x, z] = row.cell, spot = `${String(x)},${String(z)}`;
    if (shards.has(row.instance) && cells.get(row.slug) === row.instance && spots.get(spot) === row.instance) continue;
    const refused = shards.has(row.instance) ? `${row.instance} is already placed elsewhere`
      : Math.abs(x) > GRID_RADIUS || Math.abs(z) > GRID_RADIUS ? 'off the 7 × 7'
      : cells.has(row.slug) || shards.has(row.slug) ? `${row.slug} already has a cell`
      : cells.has(row.instance) ? `${row.instance} is a placed shard's name`
      : spots.has(spot) ? `${spot} is ${spots.get(spot) ?? ''}'s`
      : known(row.slug) ? '' : `${row.slug} is not in this build`;
    if (refused !== '') { left.push(`${row.instance} (${row.slug}) at (${spot}): ${refused}`); continue; }
    shards.set(row.instance, row.slug); cells.set(row.slug, row.instance); spots.set(spot, row.instance);
    added.push({ instance: row.instance, slug: row.slug, cell: [x, z] });
  }
  if (added.length === 0) return { document, added, left };
  const grid = { ...document.grid, cells: [...document.grid.cells, ...added] };
  // the grid's own admission (radius, unique spots and instances): a grid it refuses is never installed
  parseGridCatalogue(grid);
  return { document: { ...document, grid, placed: [...document.placed ?? [], ...added.map(row => row.slug)] }, added, left };
}

/** SHARD-COMPAT NB2 (J494, Jake 2026-11-22: "the page should always run the server revision"): the build's own slugs whose cell in
 *  the signed file names other bytes than this build baked (`catalogue.shards`), with the hash the rooms run. P1: staging's rooms ran
 *  one zone r9 (an upload moves its catalogue cell's hash, `uploadActivation.ts`) while the page drew its baked r8. */
export function roomsRevisions(document: CatalogueDocument, file: PlacementFile, heard: Readonly<Record<string, string>> = {}): ReadonlyMap<string, string> {
  const baked = new Map((document.shards ?? []).map(row => [bareSlug(row.slug), row.hash]));
  // the door's own word this tab heard for this build (`roomsRevision.ts`), then the signed file, which wins for a slug it names
  const named = new Map<string, string>(Object.entries(heard).map(([slug, hash]) => [bareSlug(slug), hash]));
  for (const row of file.cells) if (row.hash !== undefined) named.set(bareSlug(row.slug), row.hash);
  const out = new Map<string, string>();
  for (const [slug, hash] of named) { const own = baked.get(slug); if (own !== undefined && own !== hash) out.set(slug, hash); }
  return out;
}

/** What a page's read of its placement file did, for the console and the tests: `carded` names the added slugs whose card came
 *  from the API's catalogue (SA46). */
export type PlacedRead = { readonly added: readonly Cell[]; readonly left: readonly string[]; readonly serial: number; readonly carded: readonly string[];
  /** OF20: the device's kept file, because the fresh one did not come (why) */ readonly cached?: string;
  /** NB2: the build's own slugs now drawn from the upload their rooms run, and those it could not load (they refuse with Reload) */
  readonly followed?: readonly string[]; readonly behind?: readonly string[] } | { readonly kept: string };
/** OF20: the last placement file this device believed, by its address. */
export interface PlacedKeep {
  readonly read: (url: string) => string | null | Promise<string | null>;
  readonly write: (url: string, text: string | null) => void | Promise<void>;
}
/** OF20: in OF0's device slot `gridRoute` (oneWayIn.ts `deviceRouteMemory`), as `placed: { url, text }`: one store for the world's
 *  last word and its last layout. The slots module is imported on the first read or write, never with this file (PAGE-SIZE: it is
 *  about 1.2 MB of chunks the title would wait for). */
export function devicePlacedKeep(): PlacedKeep {
  const slot = async (): Promise<ReturnType<typeof jsonSlot>> =>
    (await import('@wildshard/engine/saves/slots')).jsonSlot('gridRoute', 'device');
  const row = async (): Promise<Record<string, Json>> => { const value = (await slot()).read(); return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}; };
  return {
    read: async url => {
      try {
        const placed = (await row())['placed'];
        return typeof placed === 'object' && placed !== null && !Array.isArray(placed) && placed['url'] === url && typeof placed['text'] === 'string' ? placed['text'] : null;
      } catch { return null; }
    },
    write: async (url, text) => {
      try { const { placed: _old, ...rest } = await row(); (await slot()).write(text === null ? rest : { ...rest, placed: { url, text } }); }
      catch { /* a device that keeps nothing reads the network only, as before */ }
    },
  };
}
export interface PlacedPorts {
  readonly fetch?: typeof fetch;
  readonly publicKey?: string;
  readonly deadlineMs?: number;
  /** The page's own deadline: once it fires the boot has gone on, so a late answer installs nothing (the deck and the one way in read
   *  the grid once). */
  readonly signal?: AbortSignal;
  /** Whether this build cards a slug (default: it has a title row, `titleList.ts`). A slug it lacks may be carded from the API's
   *  catalogue (SA46); whether its product loads is the product's own question. */
  readonly known?: (slug: string) => boolean;
  /** The API origin a slug the build lacks is carded from (SA46, `placedCards.ts`; default `VITE_API_ORIGIN`). */
  readonly api?: string;
  /** The catalogue lookups' own deadline (`placedCards.ts` `CARD_DEADLINE_MS`). */
  readonly cardDeadlineMs?: number;
  /** SA48: a carded slug's content from the cook, by the hash and shard version its cell names; default: its index in
   *  wildshard-cooked under the page's zone table's cook (`cookedZones.ts`, RP4). A slug with none stays out. */
  readonly content?: (slug: string, hash: string | undefined, signal: AbortSignal) => Promise<PlacedContent | undefined>;
  /** Let the baked zone objects install before a newer signed placement replaces one. */
  readonly cookedReady?: Promise<void>;
  /** NB2: the door's world word this tab heard for this build (default: the tab's session storage, `roomsRevision.ts`) */
  readonly hints?: RoomsHints;
  /** OF20: where the last believed file is kept (default: the device, `devicePlacedKeep`) */
  readonly keep?: PlacedKeep;
  /** An online page reads its kept file once the fresh read has taken this long (default `KEPT_AFTER_MS`); offline at once. */
  readonly keptAfterMs?: number;
  /** The fresh file is kept this long after it is believed (default `KEEP_WRITE_AFTER_MS`; the default keep only). */
  readonly keepWriteAfterMs?: number;
}
/** The same cook as the baked zones, by the version and raw hash from the signed placement. */
function cookContent(read: typeof fetch, file: PlacementFile, cookedReady: Promise<void> | undefined, api: string | undefined): NonNullable<PlacedPorts['content']> {
  const table = typeof document === 'undefined' ? undefined : bakedZoneTable();
  const revision: unknown = Reflect.get(globalThis, '__WS_SHARDFILE_VALIDATOR__'), validator = typeof revision === 'string' ? revision : null;
  return async (slug, hash, signal) => {
    if (hash === undefined) return undefined;
    // RETIRE-PACKS-BUCKET RP4 (D1): a placed slug enters from wildshard-cooked only, keyed by the page's zone table's cook. A page
    // with no table (the dev server, a test build) has no cook to key it by, and enters none: the packs bucket's
    // `index/<build>/<hash>.json` it once read is retiring.
    if (table === undefined) return undefined;
    const name = bareSlug(slug);
    const placed = file.cells.find(row => bareSlug(row.slug) === name && row.hash === hash);
    // incident 2026-12-10: a baked slug's upload after the cut has no row (the file names only the cells the baked grid lacks), so
    // the API names its version by the hash, whatever upload a channel pointer names (`catalogueShardVersion`)
    const shardVersion = placed?.shardVersion ?? await catalogueShardVersion(name, hash, {fetch:read, signal, ...(api === undefined ? {} : {api})});
    if (shardVersion === undefined) return undefined;
    const identity = {slug:name,shardVersion};
    const index = cookedIndexKey(zoneRef(table, identity));
    const zone = await cookedZone(table, {...identity,index}, {fetch:read, signal, validator, rawHash:hash});
    if (zone === undefined) return undefined;
    await cookedReady;
    return signal.aborted ? undefined : {...zone.content,cooked:zone};
  };
}
/** HERO-GATE HG4: a carded slug wears the hero its upload carried (`placedContent.ts`); one with none keeps its cell and its
 *  way in (a harness's), but its plain card is Developer only (`hidden`): a player never sees a zone without its picture. */
const heroed = (row: TitleManifest, content: PlacedContent | undefined): TitleManifest =>
  content?.card === undefined ? { ...row, status: 'hidden' } : { ...row, card: content.card };
/** After every row's `order`, so a carded shard is last in the deck. */
const nextOrder = (rows: readonly { readonly order?: number }[]): number => rows.reduce((top, row) => Math.max(top, row.order ?? 0), rows.length) + 1;
/** Read the file at `url` and install the build's catalogue with its cells. Never throws: anything but a believed file keeps the build's
 *  grid and says why (a 404 is a channel the API has placed nothing on). */
export async function learnPlacedCells(url: string, ports: PlacedPorts = {}): Promise<PlacedRead> {
  const scope = new Scope('grid.placed-cells');
  try {
    const document = installedCatalogue();
    if (document === undefined) return { kept: 'no installed catalogue' };
    // one signal for both deadlines, without `AbortSignal.any` (Safari 17.4): Safari 17's Ed25519 reads this file too
    const abort = new AbortController(), stop = (): void => { abort.abort(); };
    scope.timeout(ports.deadlineMs ?? PLACED_DEADLINE_MS, stop);
    if (ports.signal?.aborted === true) stop(); else if (ports.signal !== undefined) scope.listen(ports.signal, 'abort', stop);
    const channel = /^(?:.*\/releases)?\/(staging|production)-placements\.json$/u.exec(new URL(url).pathname)?.[1];
    const believe = async (text: string): Promise<PlacementFile> => {
      const read = await readSignedPlacement(text, ports.publicKey);
      if (channel !== undefined && read.channel !== channel) throw new Error(`a ${read.channel} placement file at the ${channel} address`);
      return read;
    };
    const known = ports.known ?? (slug => findTitleManifest(slug) !== undefined);
    // the page's own deadline, read afresh after each wait: once it fires the boot has gone on
    const wentOn = (): boolean => ports.signal?.aborted === true;
    // OF20: the kept file, so a page whose read never comes still has the layout this device last saw. Offline it is read at once;
    // online only once the fresh read is slow or fails, so the title never waits for the keep's chunks (PAGE-SIZE). A fresh file
    // installed first wins: the kept one never replaces it.
    const keep = ports.keep ?? devicePlacedKeep();
    let cached: { readonly added: readonly Cell[]; readonly left: readonly string[]; readonly serial: number } | undefined, fresh = false;
    let keptRead: Promise<void> | undefined;
    const readKept = (): Promise<void> => (keptRead ??= (async () => {
      const held = await keep.read(url);
      if (held === null || fresh) return;
      try {
        const file = await believe(held), kept = addPlacedCells(document, file, known);
        if (!fresh && !wentOn()) adoptSlugAliases(file.aliases);
        if (!fresh && !wentOn() && kept.added.length > 0) { installCatalogue(kept.document); cached = { added: kept.added, left: kept.left, serial: file.serial }; }
      } catch { await keep.write(url, null); } // a kept file this build no longer believes is dropped
    })().catch(() => undefined));
    if (typeof navigator !== 'undefined' && !navigator.onLine) void readKept();
    else scope.timeout(ports.keptAfterMs ?? KEPT_AFTER_MS, () => { void readKept(); });
    const fallBack = async (why: string): Promise<PlacedRead> => {
      await readKept();
      return cached === undefined ? { kept: why } : { ...cached, carded: [], cached: why };
    };
    let response: Response;
    try { response = await (ports.fetch ?? fetch)(url, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: abort.signal }); }
    catch (error) { return await fallBack(error instanceof Error ? error.message : String(error)); }
    if (response.status === 404) {
      // nothing placed on this channel now: the kept cells leave too
      fresh = true;
      await keep.write(url, null);
      if (cached !== undefined && !wentOn()) installCatalogue(document);
      return { kept: 'no placement file (404): nothing placed on this channel' };
    }
    if (!response.ok) return await fallBack(`placement file ${String(response.status)}`);
    let text: string, file: PlacementFile;
    try { text = await response.text(); file = await believe(text); }
    catch (error) { return await fallBack(error instanceof Error ? error.message : String(error)); }
    const placed = addPlacedCells(document, file, known);
    // only a file that places cleanly is kept; the device keep writes it a while later, off the title's path
    if (ports.keep === undefined) {
      const believed = text, later = new Scope('grid.placed-keep');
      later.timeout(ports.keepWriteAfterMs ?? KEEP_WRITE_AFTER_MS, () => { void keep.write(url, believed); later.dispose(); });
    }
    else await keep.write(url, text);
    if (wentOn()) return await fallBack('the page went on before the placement file was read');
    fresh = true;
    adoptSlugAliases(file.aliases); // OF31i: the file's retired slugs (world data, OF31i4)
    // from the build's own catalogue, so the fresh file replaces the kept one's cells
    if (placed.added.length > 0 || cached !== undefined) installCatalogue(placed.document);
    // SA46: a cell the box would open whose slug this build has no card for (an upload after the build) is carded from its catalogue
    // entry, after the build's own cells are in, so a slow or absent API costs them nothing; a slug it does not card stays out
    const unknown = addPlacedCells(placed.document, file).added.map(cell => cell.slug);
    const content = ports.content ?? cookContent(ports.fetch ?? fetch, file, ports.cookedReady, ports.api);
    // NB2 (J494): a slug the build baked whose rooms run another upload: until that upload's own copy is in, entering it refuses
    // with Reload (`spawnDownload.ts`). The cook's index for this build and those bytes is what the rooms preloaded (activation).
    const follow = roomsRevisions(document, file, (ports.hints ?? sessionHints()).read().revisions), followed: string[] = [], behind: string[] = [];
    // QA 11-25 row 35: the updating card asks the cook again by the same read, each with its own deadline (this read's signal ends
    // with it); a yes only says the next page will follow, the reload does the rest
    const recheck = (slug: string, hash: string) => async (): Promise<boolean> =>
      (await content(slug, hash, AbortSignal.timeout(RECHECK_DEADLINE_MS)).catch(() => undefined)) !== undefined;
    for (const [slug, hash] of follow) markBehindRooms(slug, hash, recheck(slug, hash));
    const following = Promise.all([...follow].map(async ([slug, hash]) => {
      const found = await content(slug, hash, abort.signal).catch(() => undefined);
      if (found === undefined) { behind.push(slug); return; }
      installPlacedContent(found, true); clearBehindRooms(slug); noteFollowed(slug, hash); followed.push(slug);
    }));
    const outcome = (): { readonly followed?: readonly string[]; readonly behind?: readonly string[] } =>
      follow.size === 0 ? {} : { followed: [...followed].sort(), behind: [...behind].sort() };
    const built = { added: placed.added, left: placed.left, serial: file.serial, carded: [] };
    if (unknown.length === 0) { await following; return { ...built, ...outcome() }; }
    // SA48: its content from the cook beside its card, so ENTER WORLD loads it; a card with no content would only fail at the door
    const hashes = new Map(file.cells.map(cell => [cell.slug, cell.hash]));
    const [cards, contents] = await Promise.all([
      catalogueCards(unknown, { fetch: ports.fetch ?? fetch, signal: abort.signal, order: nextOrder(titleManifests()), ...(ports.api === undefined ? {} : { api: ports.api }),
        ...(ports.cardDeadlineMs === undefined ? {} : { deadlineMs: ports.cardDeadlineMs }) }),
      Promise.all(unknown.map(slug => content(slug, hashes.get(slug), abort.signal).catch(() => undefined))),
    ]);
    const cooked = new Map<string, PlacedContent>();
    unknown.forEach((slug, n) => { const found = contents[n]; if (found !== undefined) cooked.set(slug, found); });
    await following;
    if (cards.length === 0 || wentOn()) return { ...built, ...outcome() };
    // QA 11-23-b row 26: the carded cells go in at their place in the file, as the box numbers them (`placementSlots`), never after
    // the build's own: a frame is a cell's index here, so staging's Pastel Plain (carded, before one zone in the file) appended last
    // put every later cell one frame off, and entering one zone asked the door for Pastel Plain's frame, in a loop
    const carded = new Set(cards.filter(row => cooked.has(row.slug)).map(row => row.slug));
    const more = addPlacedCells(document, file, slug => carded.has(slug) || known(slug)), before = new Set(placed.added.map(cell => cell.slug));
    const opened = new Set(more.added.map(cell => cell.slug).filter(slug => !before.has(slug)));
    const rows = cards.filter(row => opened.has(row.slug)).map(row => heroed(row, cooked.get(row.slug)));
    for (const slug of opened) { const found = cooked.get(slug); if (found !== undefined) installPlacedContent(found); }
    if (opened.size > 0) installCatalogue(more.document);
    if (rows.length > 0) installTitleManifests([...titleManifests(), ...rows]);
    return { added: opened.size > 0 ? more.added : placed.added, left: opened.size > 0 ? more.left : placed.left, serial: file.serial, carded: rows.map(row => row.slug), ...outcome() };
  } catch (error) { return { kept: error instanceof Error ? error.message : String(error) }; } finally { scope.dispose(); }
}
