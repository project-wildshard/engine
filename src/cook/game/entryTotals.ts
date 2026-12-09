/// <reference types="node" />
import * as v from 'valibot';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {existsSync, readFileSync, mkdirSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {dirname, join, relative, resolve, sep} from 'node:path';
import {PickupCatalogueSchema} from '@wildshard/format/specimenCatalogue';
import {parseOutputIndex} from '@wildshard/format/outputIndex';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {createHash} from 'node:crypto';
import {readSpawnManifest, type SpawnFile, type SpawnManifest, type SpawnManifestAddress} from '../../shared/game/shardfile/spawnManifest';
import {assetIdentities, audioTableRefs, bundlerSources as manifestSources, identityFiles, joinRefs, standInRefs, packMembers, readFenceReads, resolveFenceReads, sectionRefs, type PackPart} from './fenceReads';
import {createPartEncoder, writeSpawnManifestFiles, writeSpawnParts, type CookedMember, type SpawnPartEncoding} from './spawnParts';
import {cookPreparedLine, sidecarIn} from './cookSidecar';
import {cookParts, cookShardServerPack, looseMount, openShardfile, preparedShardHalf, servedAsIs, stalePreparationLine, type CookTiers, type PreparationState, type ShardHalf} from './shardCook';
import type {ServerPack} from '../../shared/game/shardfile/serverPack';
import {contentNamed} from './contentNamed';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {homedir} from 'node:os';
import {folderTarball} from './folderTarball';
import {BrotliSizeCache} from './brotliSizeCache.mjs';
import {defaultBootAudio, ENGINE_MUSIC_STYLE, missingEngineMusic, musicDir} from '@wildshard/engine/audio/bootAudio';
import {withAssetTables, type AssetTables} from '@wildshard/engine/boot/tables';
import {ZONE_DIR, audioManifestRow} from '@wildshard/engine/boot/zoneAssets';
import type {AudioData} from '@wildshard/format/audio';
import {audioReport, audioReportTable, isAudioUrl} from './audioReport';

const size = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const files = v.array(v.tuple([v.string(), size]));
const schema = v.object({common: files, client: files, grid: files,
  optional: v.object({files, groups: v.record(v.string(), v.array(size))}),
  products: v.record(v.string(), v.union([v.strictTuple([size, size, size, size]), v.strictTuple([size, size])])),
  extras: v.record(v.string(), v.tuple([v.string(), size, size, v.string()])),
});
interface Address {readonly url: string; readonly bytes: number}
/** AUDIO AU1 (J299): the recordings a shard's LOAD reads, so DOWNLOAD fetches, counts and caches them: a new player's
 *  boot set (the default music style and sound-effect set, through the client's own selection) and the audio its
 *  recorded fence names. `tables` is the build's common boot table, the one the page installs. */
/** Standalone shardfiles SF11 (J525): no pin publishes a zone's mounts under public/, so a build's tables list engine files only.
 *  A shard's own mounts join them for its own selection, as the client adopts a zone's (client/app/assetTables.ts
 *  adoptInlineMounts): their bytes, and their music and sfx manifests without provenance; the shard's copy wins. */
export function withShardMounts(tables: AssetTables, rows: readonly {readonly url: string; readonly bytes: number}[], read: (url: string) => Uint8Array): AssetTables {
  const bytes: Record<string, number> = {...tables.bytes}, music: Record<string, unknown> = {...tables.music}, sfx: Record<string, unknown> = {...tables.sfx};
  for (const row of rows) {
    const url = row.url.split('?')[0] ?? row.url, audio = audioManifestRow(url);
    bytes[url] = row.bytes;
    if (audio === null) continue;
    const manifest: unknown = JSON.parse(new TextDecoder().decode(read(row.url)));
    if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) throw new Error(`${url} is not a manifest`);
    (audio.kind === 'music' ? music : sfx)[audio.key] = {...Object.fromEntries(Object.entries(manifest).filter(([key]) => key !== 'provenance' && key !== 'synth_keeps')),
      ...(audio.dir === undefined ? {} : {[ZONE_DIR]: audio.dir})};
  }
  return {...tables, bytes, music, sfx};
}
/** SF11: a zone's own mount row for a page URL, or undefined for an engine file. No pin copies a zone's mounts under public/,
 *  so the build lists a zone's boot recordings and inventory rows from its shardfile; every tier's sets, desktop first. */
export function ownMountRows(half: Pick<ShardHalf, 'mountRows' | 'publishedMount'>): (url: string) => SpawnFile | undefined {
  const rows = new Map([...half.mountRows('desktop', 'whole'), ...half.mountRows('phone', 'entry'), ...half.mountRows('phone', 'whole')]
    .map(row => [row.url.split('?')[0] ?? row.url, row] as const));
  // ZL14: a glb mount with a cooked desktop copy is in no whole set, but the zone's boot inventory still names it (one zone's
  // brazier-hd.glb): the cook publishes it, so the build lists it from the shardfile, never from public/
  return url => rows.get(url.split('?')[0] ?? url) ?? half.publishedMount(url.split('?')[0] ?? url);
}
export function shardBootAudio(sections: ReadonlyMap<string, unknown>, tables: AssetTables, fenceMounts: readonly string[], shard = 'shard'): readonly string[] {
  const row = sections.get('audio/audio'), data = typeof row === 'object' && row !== null && 'audio' in row ? row.audio as AudioData : undefined;
  // A level with no music or sample rows boots with no recordings (NO_AUDIO); anything else must select, as on the page.
  let boot: readonly string[] = [];
  // AU18 (J304): the rows name the engine music they play; a name this build's style lacks fails the cook, never drops.
  const music = data?.music, missing = music === undefined ? [] : withAssetTables(tables, () => missingEngineMusic(music));
  if (missing.length > 0) throw new Error(`${shard}: its audio rows name engine music the ${ENGINE_MUSIC_STYLE} style lacks: ${missing.join(', ')}`);
  if (data !== undefined && data.music !== undefined && data.samples !== undefined) {
    try { boot = withAssetTables(tables, () => defaultBootAudio(data)); }
    catch (error) { throw new Error(`${shard}: its boot audio does not select (${error instanceof Error ? error.message : String(error)})`, {cause: error}); }
  }
  const shipped = (url: string): boolean => Object.hasOwn(tables.bytes, url.split('?')[0] ?? url);
  return [...new Set([...boot, ...fenceMounts.filter(url => isAudioUrl(url)).map(url => url.split('?')[0] ?? url)])].filter(shipped);
}
/** AU18: the build log's line for a shard's derived engine music (its boot set's files under the engine style). */
export function engineMusicLine(shard: string, bootAudio: readonly string[], tables: AssetTables): string {
  // SF4: the music folder comes from the tables (a zone style keeps its own), so the lookup reads this build's
  const dir = withAssetTables(tables, () => musicDir(ENGINE_MUSIC_STYLE)), music = bootAudio.filter(url => url.startsWith(dir));
  const bytes = music.reduce((sum, url) => sum + (tables.bytes[url] ?? 0), 0);
  return `${shard}: engine music: ${music.length} files, ${(bytes / 1e6).toFixed(2)} MB${music.length === 0 ? '' : ` (${music.map(url => url.slice(dir.length)).join(', ')})`}`;
}
/** What a build's half of the manifests needs from the app: the page's own tables and names, which no cook owns. */
export interface BuildHalf {
  readonly preparationOnly?: boolean;
  /** AUDIO AU19: write each manifest's file list alone: no part or server pack is cooked, and a row's wire size is its
   *  raw size. The lists are the build's own (the rows don't depend on packing); a test reads them without the
   *  minutes the parts' q11 encode takes over every product. Tests only: a build never sets it. */
  readonly filesOnly?: boolean;
  readonly rendererRevision?: string;
  /** SHARD-COMPAT SP1b4: a host's cook preparation sidecars (`<hash>/<renderer>.tar`), for products installed from a pin. */
  readonly sidecars?: string;
  readonly cacheName: string;
  readonly gpuFiles: Parameters<typeof standInRefs>[0];
  /** S12d: the cook's per-tier textures (`defaultCookTiers`), as the box's cook makes them. None: every tier reads the
   *  product's own table. A preparation-only build never takes them: a fence records the product's own URLs. */
  readonly tiers?: () => Promise<CookTiers>;
  /** The boot tables' common and pack sources, as `assetTables.mjs` bakes them. */
  readonly tables: (root: string) => {readonly common: {readonly source: string}; readonly all: {readonly source: string}; readonly packs: Readonly<Record<string, {readonly source: string}>>};
  readonly tableAddresses: (root: string) => {readonly common: Address; readonly all: Address; readonly packs: Readonly<Record<string, Address>>};
  /** The certified grid seams' address (`gridSeams.mjs`). */
  readonly seams: (root: string) => Address & {readonly plans?: Address | undefined};
}
/** S3: a fence read is a phone's: on a desktop each `.phone` file is its desktop copy, by name, and a phone pack is nothing.
 *  S4: a shard's 6×6 overlay (`/assets/<shard>/astc6/<the path under /assets/gpu>`) is a phone file whatever its name says. */
export function desktopFence(reads: readonly string[], urls: readonly string[]): readonly string[] {
  const overlay = /^\/assets\/[^/]+\/astc6\//u, phoneOnly = (url: string): boolean => /\.phone[.-]/u.test(url) || overlay.test(url);
  const plain = (url: string): string => (url.split('?')[0] ?? url).replace(overlay, '/assets/gpu/').replace(/-[a-f0-9]{8}(?=\.[a-z0-9]+$)/u, '').replace(/\.(?:phone|desktop)(?=\.[a-z0-9]+$)/u, '');
  // Content-named last, so the emitted file wins over its public source.
  const named = (url: string): number => Number(/-[a-f0-9]{8}\.[a-z0-9]+$/u.test(url));
  const desktop = new Map(urls.filter(url => !phoneOnly(url)).sort((a, b) => named(a) - named(b)).map(url => [plain(url), url]));
  return [...new Set(reads.flatMap(url => { if (!phoneOnly(url)) return [url]; const own = desktop.get(plain(url)); return own === undefined ? [] : [own]; }))];
}
/** A phone file in place of the one its source names on a desktop: S4's hand-made 6×6 overlay (`/assets/<shard>/astc6/`)
 *  or the cook's own phone tier (`<name>.t<size>-<hash8>.<ext>`, S12b). */
// oxlint-disable-next-line typescript/no-inferrable-types -- isolatedDeclarations wants the type written.
export const PHONE_STAND_IN: RegExp = /\/astc6\/|\.t[0-9]+-[a-f0-9]{8}\.(?:ktx2|glb)$/u;
/** S4, S12d: a shard's phone stand-ins, read off the discovery document the phone reads (the cook's tiered table): the
 *  phone rows that name a stand-in. A phone reads that file under the source's URL, so its fence read keeps its identity. */
export function phoneOverlay(discovery: Uint8Array | undefined): Readonly<Record<string, string>> {
  if (discovery === undefined) return {};
  const table = v.safeParse(v.looseObject({native: v.looseObject({ktx2: v.looseObject({GPU_FILES: v.looseObject({phone: v.record(v.string(), v.string())})})})}), JSON.parse(new TextDecoder().decode(discovery)));
  return table.success ? Object.fromEntries(Object.entries(table.output.native.ktx2.GPU_FILES.phone).filter(([, url]) => PHONE_STAND_IN.test(url))) : {};
}
/** S12d: where a build keeps each shard's discovery document as its cook serves it, inside that build's own output, until
 *  `copyOutputFolders` lays it over the product's (and removes the folder); the catalogue hashes it there. */
export const SERVED_DISCOVERY = '.discovery';
/** The pinned shardfile's hash an installed product records in its `validation.json`, when it came from a pin. */
function pinnedHash(product: string): string | undefined {
  try { return (JSON.parse(readFileSync(join(product, 'validation.json'), 'utf8')) as {pin?: {hash?: string}}).pin?.hash; } catch { return undefined; }
}
export function servedDiscoveryPath(outDir: string, directory: string): string { return join(outDir, SERVED_DISCOVERY, directory, 'discovery.json'); }
/** DL5: a shard's packs set, `src/shards/<slug>/packs-set.json` (`{"version": 1, "set": "fence"}`): 'fence' packs the
 *  default set (what the boot reads before control), absent packs the whole level. Anything else fails the build. */
export function readPacksSet(path: string): 'whole' | 'fence' {
  if (!existsSync(path)) return 'whole';
  return v.parse(v.strictObject({version: v.literal(1), set: v.literal('fence')}), JSON.parse(readFileSync(path, 'utf8'))).set;
}
export interface SpawnManifestBook {
  readonly cacheName: string;
  readonly client: Readonly<Record<string, Readonly<Record<'phone' | 'desktop', SpawnManifestAddress>>>>;
  readonly grid: Readonly<Record<string, Readonly<Record<string, Readonly<Record<'phone' | 'desktop', SpawnManifestAddress>>>>>>;
  /** DL16: the whole level with its parts, read only with Debug > Level download > Runtime packs. */
  readonly packs: {readonly client: SpawnManifestBook['client']; readonly grid: SpawnManifestBook['grid']};
  /** C2: each product's server class, one part each; only the server worker reads this. */
  readonly serverPacks: Readonly<Record<string, ServerPack>>;
}

/** Write the complete ordered spawn IO, rather than estimating a number from
 * a full product. This is the only list the new loader and bar consume. */
export async function writeSpawnManifests(outDir: string, input: unknown,
  strips: Readonly<Record<string, Readonly<Record<string, readonly Address[]>>>>, root: string, build: BuildHalf,
  report?: (parts: SpawnPartEncoding) => void): Promise<SpawnManifestBook> {
  const bank = v.parse(schema, input), publicRoot = resolve(root, 'public'), output = resolve(outDir), assets = new Map<string, SpawnFile>();
  const encoded = new BrotliSizeCache(process.env['WILDSHARD_WIRE_SIZE_CACHE'] ?? resolve(homedir(), '.cache/wildshard/gen/served-bytes/1'));
  const precompressed = new BrotliSizeCache(process.env['WILDSHARD_WIRE_SIZE_CACHE'] ?? resolve(homedir(), '.cache/wildshard/gen/served-bytes/1'), 'precompressed');
  const wireSizes = new Map<string, number>();
  const wireBytes = (url: string, bytes: Uint8Array, hash: string): number => {
    if (build.filesOnly === true) return bytes.length;
    const key = `${hash}:${url}`, previous = wireSizes.get(key); if (previous !== undefined) return previous;
    // Match the deployed/preview representation; Rapier retains its precompressed native body.
    const length = servedAsIs(url, bytes) ? bytes.length
      : url === '/assets/physics/rapier.wasm' ? precompressed.bytes(bytes) : encoded.bytes(bytes);
    wireSizes.set(key, length); return length;
  };
  const bytesFor = (url: string): Uint8Array => {
    if (!/^\/(?:assets|builds|b|basis|fonts)\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/u.test(url) || url.split('/').includes('..')) throw new Error('Unsafe spawn asset URL');
    const emitted = join(output, url.slice(1)), authored = join(publicRoot, url.slice(1));
    return readFileSync(existsSync(emitted) ? emitted : authored);
  };
  // DL5: each listed URL's own bytes, read again only when its part is written.
  const sources = new Map<string, () => Uint8Array>();
  // DL5: a product file's stable name (model or section), so an edit keeps its part placement.
  const stableKeys = new Map<string, string>();
  const asset = (url: string, declared?: number): SpawnFile => {
    const previous = assets.get(url); if (previous !== undefined) {
      if (declared !== undefined && previous.bytes !== declared) throw new Error('Spawn asset size differs'); return previous;
    }
    const bytes = bytesFor(url), hash = createHash('sha256').update(bytes).digest('hex');
    if (declared !== undefined && declared !== bytes.length) throw new Error(`Spawn asset size differs: ${url}`);
    const versioned = contentNamed(url) || /[-_][a-zA-Z0-9_-]{8}\.(?:js|css)$/u.test(url) || url.startsWith('/basis/r');
    const row = {url: versioned ? url : `${url}?v=${hash.slice(0, 8)}`, bytes: bytes.length, hash, wireBytes: wireBytes(url, bytes, hash)};
    assets.set(url, row); sources.set(row.url, () => bytesFor(url)); return row;
  };
  // DL22: this build's /assets and /b files (emitted and authored) and its pack parts, for the fence lists' /assets entries.
  let assetsSeen: readonly string[] | undefined, partsSeen: ReadonlyMap<string, PackPart> | undefined;
  const publicAssets = (): readonly string[] => {
    if (assetsSeen !== undefined) return assetsSeen;
    const urls = new Set<string>();
    for (const [base, name] of [[output, 'assets'], [output, 'b'], [publicRoot, 'assets']] as const) {
      const folder = join(base, name);
      if (!existsSync(folder)) continue;
      for (const entry of readdirSync(folder, {recursive: true, withFileTypes: true})) {
        if (entry.isFile()) urls.add(`/${relative(base, join(entry.parentPath, entry.name)).split(sep).join('/')}`);
      }
    }
    assetsSeen = [...urls]; return assetsSeen;
  };
  // A name's hash is stripped only when the file's bytes match it (sha1 or sha256): `forest-2` is a name (sp-x1).
  const digestsSeen = new Map<string, readonly string[]>();
  const assetDigests = (path: string): readonly string[] => {
    const seen = digestsSeen.get(path); if (seen !== undefined) return seen;
    let found: readonly string[] = [];
    try { const bytes = bytesFor(path); found = [createHash('sha1').update(bytes).digest('hex'), createHash('sha256').update(bytes).digest('hex')]; }
    catch { /* not a file of this build: nothing is stripped */ }
    digestsSeen.set(path, found); return found;
  };
  // The bundler's own /assets files by their source module (its manifest: source -> emitted file).
  let sourcesSeen: ReadonlyMap<string, readonly string[]> | undefined;
  const bundlerSources = (): ReadonlyMap<string, readonly string[]> => {
    if (sourcesSeen !== undefined) return sourcesSeen;
    const manifest = join(output, '.vite/manifest.json');
    sourcesSeen = existsSync(manifest) ? manifestSources(JSON.parse(readFileSync(manifest, 'utf8'))) : new Map(); return sourcesSeen;
  };
  const packParts = (): ReadonlyMap<string, PackPart> => {
    if (partsSeen !== undefined) return partsSeen;
    const banks = build.tables(root), parts = new Map<string, PackPart>();
    for (const table of [banks.all, ...Object.values(banks.packs)]) for (const [url, part] of packMembers((JSON.parse(table.source) as {packs?: unknown}).packs)) parts.set(url, part);
    partsSeen = parts; return parts;
  };
  const common: SpawnFile[] = [];
  if (existsSync(join(publicRoot, 'assets/physics/rapier.wasm'))) common.push(asset('/assets/physics/rapier.wasm'));
  if (existsSync(join(publicRoot, 'basis'))) for (const directory of readdirSync(join(publicRoot, 'basis'))) {
    if (!/^r[0-9]+$/u.test(directory)) continue;
    for (const name of ['basis_transcoder.js', 'basis_transcoder.wasm']) if (existsSync(join(publicRoot, 'basis', directory, name))) common.push(asset(`/basis/${directory}/${name}`));
  }
  const pickupPath = join(root, 'src/client/game/data/pickupCatalogue.json');
  if (existsSync(pickupPath)) {
    const pickups = v.parse(PickupCatalogueSchema, JSON.parse(readFileSync(pickupPath, 'utf8')));
    const packed = new Set(pickups.banks?.flatMap(row => row.members.map(member => member.file)));
    for (const row of pickups.banks ?? []) common.push(asset(row.file));
    for (const row of pickups.geometries) if ('file' in row && !packed.has(row.file)) common.push(asset(row.file));
  }
  const tables = existsSync(join(root, 'out/.app/boot-tables.json')) ? build.tableAddresses(root) : undefined;
  const assetTables = tables === undefined ? undefined : JSON.parse(build.tables(root).common.source) as AssetTables;
  const seams = existsSync(join(root, 'out/.app/grid-seams.json')) ? build.seams(root) : undefined;
  const client: Record<string, Record<'phone' | 'desktop', SpawnManifestAddress>> = {}, grid: Record<string, Record<string, Record<'phone' | 'desktop', SpawnManifestAddress>>> = {};
  mkdirSync(join(output, 'assets/spawn'), {recursive: true});
  const pending: {manifest: Omit<SpawnManifest, 'parts'>; public: boolean; packed: boolean}[] = [];
  const clientAt: Record<string, {phone: number; desktop: number}> = {}, gridAt: Record<string, Record<string, {phone: number; desktop: number}>> = {};
  const packsClientAt: typeof clientAt = {}, packsGridAt: typeof gridAt = {};
  const encoder = createPartEncoder(), cooked = new Map<string, CookedMember>(), serverPacks: Record<string, ServerPack> = {};
  // C1: the shard half comes from the shardfile alone, one tarball per product, and its parts from the shard's own cook.
  // S12d: with the cook's tiers, the phone reads the tiered table and its own files, as from the box's cook.
  const tiers = build.preparationOnly === true || build.tiers === undefined ? {} : await build.tiers();
  rmSync(join(output, SERVED_DISCOVERY), {recursive: true, force: true});
  // Only what the manifests' loop needs: an opened product stays open no longer than its own pass (no 27 at once).
  const served = new Map<string, NonNullable<ShardHalf['discovery']>>(), open = new Map<string, () => Promise<ShardHalf>>();
  for (const prefix of Object.keys(bank.products)) {
    const directory = prefix.split('/')[2]; if (directory === undefined || !/^[a-z0-9_-]+$/u.test(directory)) throw new Error('Invalid spawn shard');
    const product = join(root, 'out', directory), index = parseOutputIndex(JSON.parse(readFileSync(join(product, 'shard.json'), 'utf8')));
    if (index.runtime !== null && (!('kind' in index.runtime) || index.runtime.kind !== 'client-plan')) continue;
    const sidecar = sidecarIn(build.sidecars, pinnedHash(product), build.rendererRevision);
    const reopen = (): Promise<ShardHalf> => preparedShardHalf(openShardfile(folderTarball(product), {preparationOnly: build.preparationOnly === true,
      ...(build.rendererRevision === undefined ? {} : {renderer: build.rendererRevision}), ...(sidecar === undefined ? {} : {sidecar, warn: line => { console.warn(line); }})}), wireBytes, directory, tiers);
    const half = await reopen();
    open.set(directory, reopen);
    // What no part answers serves at its URL: the tiered discovery document (beside its product) and the phone's own files.
    if (half.discovery !== undefined) {
      served.set(directory, half.discovery);
      const file = servedDiscoveryPath(output, directory); mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, half.discovery.bytes);
    }
    for (const row of half.tierFiles) { const file = join(output, row.url.slice(1)); mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, half.read(row.url)); }
  }
  // C3: a grid page reads every primary neighbour's discovery document before it enters.
  const discoveries = Object.keys(bank.products).flatMap(prefix => {
    const directory = prefix.split('/')[2] ?? '', url = `/shardfiles/${directory}/discovery.json`, file = join(root, 'out', directory, 'mounts', url);
    const own = served.get(directory);
    if (own === undefined && !existsSync(file)) return [];
    const bytes = own?.bytes ?? readFileSync(file), hash = createHash('sha256').update(bytes).digest('hex'), row = {url: `${url}?v=${hash.slice(0, 8)}`, bytes: bytes.length, hash, wireBytes: wireBytes(url, bytes, hash)};
    sources.set(row.url, () => bytes);
    return [row];
  });
  const preparations: Partial<Record<PreparationState, string[]>> = {};
  for (const prefix of Object.keys(bank.products)) {
    // The second opening's encodes come straight back from the first's (the encoder keeps them).
    const directory = prefix.split('/')[2] ?? '', reopen = open.get(directory); if (reopen === undefined) continue;
    const half = await reopen();
    const index = parseOutputIndex(JSON.parse(readFileSync(join(root, 'out', directory, 'shard.json'), 'utf8'))), {sections} = half.shard, overlay = phoneOverlay(half.discovery?.bytes);
    // J262 (SP1a): a preparation from another renderer cooks as it is, and the build says which shards took that path.
    (preparations[half.shard.preparation] ??= []).push(directory);
    if (half.shard.preparation === 'stale') console.warn(stalePreparationLine(directory));
    if (half.shard.preparation === 'cook') console.warn(cookPreparedLine(directory));
    // SF11: no pin copies a zone's mounts under public/, so a home-baked page lists them as the shard's cook does
    // (cookShard: its folder rows and its mount rows per set), and what no part may hold serves loose at its URL below
    const zoneRows = (tier: 'phone' | 'desktop', set: 'entry' | 'whole'): readonly SpawnFile[] => {
      const rows = new Map<string, SpawnFile>();
      for (const row of [...half.folderRows(tier, set), ...half.mountRows(tier, set)]) rows.set(row.url, row);
      return [...rows.values()];
    };
    const shardRows = {phone: {entry: zoneRows('phone', 'entry'), whole: zoneRows('phone', 'whole')},
      desktop: {entry: zoneRows('desktop', 'entry'), whole: zoneRows('desktop', 'whole')}};
    for (const table of [shardRows.phone, shardRows.desktop]) for (const row of [...table.entry, ...table.whole]) if (!sources.has(row.url)) sources.set(row.url, () => half.read(row.url));
    // DL14: `<img>` and module loads pass any fetch layer, so a mount no part may hold is written at its URL, and so is one
    // a set names by its cooked form alone, which a page that reads images fetches as itself (`looseMount`)
    for (const row of half.shard.cook?.mounts ?? []) {
      if (!looseMount(row.url, half)) continue;
      const file = join(output, row.url.slice(1)); mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, half.mountBytes(row));
    }
    if (build.filesOnly !== true) {
      for (const [url, member] of await cookParts(output, half, [{tier: 'phone', rows: shardRows.phone.whole}, {tier: 'desktop', rows: shardRows.desktop.whole}], encoder)) cooked.set(url, member);
      serverPacks[directory] = await cookShardServerPack(half.shard, output, encoder);
    }
    for (const table of [shardRows.phone, shardRows.desktop]) for (const row of [...table.entry, ...table.whole]) {
      const stable = half.stableKey(row.url); if (stable !== undefined) stableKeys.set(row.url, stable);
    }
    // DL22: the shard's recorded pre-control reads (src/scripts/record-fence-reads.mjs), mapped to this product's hashes.
    const fencePath = join(root, 'src/shards', directory, 'fence-reads.json');
    let fenceAssets: readonly string[] = [];
    if (existsSync(fencePath)) {
      const reads = readFenceReads(JSON.parse(readFileSync(fencePath, 'utf8')));
      const resolved = resolveFenceReads({version: 1, files: reads.files.filter(row => !row.startsWith('asset'))}, index.files, sections);
      // `/assets` entries, and a section reference that names an /assets file rather than a product file.
      // A shard's own images are its product's now (`shardHalf`'s card rows): a record from before C3 still names their sources.
      const shell = [...reads.files.filter(row => row.startsWith('asset') && !row.startsWith('asset-source:src/shards/')), ...resolved.unresolved.filter(row => row.startsWith('ref:'))];
      // `/assets` reads (one zone's asset packs, gpu models, sfx, music): this build's emitted files and pack tables.
      const urls = publicAssets(), members = [...packParts().values()].flatMap(part => part.members);
      // Section references, then the boot tables' audio slots (one zone's colliding sfx revisions).
      const refs = joinRefs(sectionRefs(sections, new Set([...urls, ...members].map(url => url.split('?')[0] ?? url))),
        audioTableRefs(JSON.parse(build.tables(root).common.source) as {sfx?: unknown; music?: unknown}), standInRefs({...build.gpuFiles, phone: {...build.gpuFiles['phone'], ...overlay}}));
      // An identity is one file or none: one naming two distinct files (two vendor versions, sp-x9) refuses, never the first.
      const owners = identityFiles(assetIdentities(urls, packParts(), refs, {digests: assetDigests, sources: bundlerSources()}));
      const ambiguous = shell.filter(identity => (owners.get(identity)?.length ?? 0) > 1);
      if (ambiguous.length > 0) throw new Error(`${fencePath} lists ${ambiguous.length} identities naming more than one file of this build `
        + `(${ambiguous.slice(0, 3).join(', ')}); re-record with src/scripts/record-fence-reads.mjs`);
      const byIdentity = new Map<string, string>();
      for (const [identity, named] of owners) { const only = named[0]; if (named.length === 1 && only !== undefined) byIdentity.set(identity, only); }
      fenceAssets = [...new Set(shell.flatMap(identity => { const url = byIdentity.get(identity); return url === undefined ? [] : [url]; }))];
      const unresolved = [...resolved.unresolved.filter(row => !row.startsWith('ref:')), ...shell.filter(identity => !byIdentity.has(identity))];
      // A stale entry fails the build (sp-x8's review): skipping it would quietly bring back an on-demand fetch.
      if (unresolved.length > 0) throw new Error(`${fencePath} lists ${unresolved.length} files this build no longer has `
        + `(${unresolved.slice(0, 3).join(', ')}); re-record with src/scripts/record-fence-reads.mjs`);
    }
    // AUDIO AU1: the same recordings on every tier and flow: LOAD reads them before control on all of them.
    const entryMounts = half.mountRows('phone', 'entry');
    const shardTables = assetTables === undefined ? undefined : withShardMounts(assetTables, [...entryMounts, ...half.mountRows('phone', 'whole')], url => half.read(url));
    const bootAudio = shardTables === undefined ? [] : shardBootAudio(sections, shardTables, entryMounts.map(row => row.url), directory);
    if (shardTables !== undefined && sections.has('audio/audio')) console.info(engineMusicLine(directory, bootAudio, shardTables));
    // SF11: a file the zone carries (a boot recording, an inventory row) is its own mount, since no pin copies it under
    // public/; the engine's files still come from public/ or this build's output.
    const ownMount = ownMountRows(half);
    const ownRow = (url: string, declared?: number): SpawnFile => {
      const own = ownMount(url); if (own === undefined) return asset(url, declared);
      if (declared !== undefined && declared !== own.bytes) throw new Error(`Spawn asset size differs: ${url}`);
      if (!sources.has(own.url)) sources.set(own.url, () => half.read(own.url));
      return own;
    };
    const write = (tier: 'phone' | 'desktop', flow: 'client' | 'grid', addresses: readonly Address[] = [], mode = '000', whole = false): number => {
      const selected = new Map<string, SpawnFile>(), add = (row: SpawnFile): void => {selected.set(row.url, row);};
      for (const row of shardRows[tier][whole ? 'whole' : 'entry']) add(row);
      for (const url of tier === 'phone' ? fenceAssets : desktopFence(fenceAssets, publicAssets())) add(asset(url));
      // S3: the desktop's own packs. A one-file pack is read by its member's URL (texturePack.ts), so that member is the row.
      if (whole && tier === 'desktop' && tables !== undefined) for (const [url, part] of packParts()) {
        if (url.startsWith(`/assets/packs/${directory}.desktop-`)) add(asset(part.members.length === 1 && part.members[0] !== undefined ? part.members[0] : url));
      }
      for (const row of common) add(row);
      for (const [url, bytes] of [...bank.common, ...bank[flow]]) add(asset(url, bytes));
      for (const url of bootAudio) add(ownRow(url));
      if (flow === 'grid') for (const row of discoveries) add(row);
      for (const member of bank.optional.groups[`home:${prefix}`] ?? []) {
        const row = bank.optional.files[member]; if (row === undefined) throw new Error('Invalid spawn module index'); add(asset(row[0], row[1]));
      }
      if (tables !== undefined) {
        add(asset(tables.common.url, tables.common.bytes));
        const table = flow === 'grid' || tier === 'desktop' ? tables.all : tables.packs[directory];
        if (table !== undefined) add(asset(table.url, table.bytes));
      }
      if (flow === 'grid' && seams !== undefined) {
        add(asset(seams.url, seams.bytes));
        // The compiled page owns its plans; only native fallback reads the
        // separate plan wire. Neither path declares the other one's payload.
        if (addresses.length === 0 && seams.plans !== undefined) add(asset(seams.plans.url, seams.plans.bytes));
      }
      for (const row of addresses) add(asset(row.url, row.bytes));
      const extra = bank.extras[prefix];
      if (extra !== undefined) {
        const inventory = bytesFor(extra[0]);
        if (inventory.length !== extra[1] || createHash('sha256').update(inventory).digest('hex') !== extra[3]) throw new Error('Spawn public inventory differs');
        // S4 on Sky: this inventory names a page's image sources on every tier. A phone with an overlay reads the 6×6 file in
        // their place, and one with no ASTC reads them loose, so they stay off the phone's list.
        const standIns = tier === 'phone' ? overlay : {};
        for (const [url, bytes] of v.parse(files, JSON.parse(new TextDecoder().decode(inventory)))) if (!Object.hasOwn(standIns, url.split('?')[0] ?? url)) add(ownRow(url, bytes));
      }
      // Required code can resolve while bulk content downloads. Keep each
      // partition's original order, every row and the full download barrier.
      const original = [...selected.values()], code = (row: SpawnFile): boolean => /\.(?:js|wasm)(?:\?|$)/u.test(row.url);
      const rows = [...original.filter(code), ...original.filter(row => !code(row))];
      const totalBytes = rows.reduce((sum, row) => sum + row.bytes, 0), wire = rows.reduce((sum, row) => {if (row.wireBytes === undefined) throw new Error('Missing spawn wire size'); return sum + row.wireBytes;}, 0);
      // The public phone entries (client, and grid mode 000) steer how files share parts.
      pending.push({manifest: {version: 1, shard: directory, tier, flow, files: rows, totalBytes, wireBytes: wire}, public: tier === 'phone' && (flow === 'client' || mode === '000'), packed: whole});
      return pending.length - 1;
    };
    // DL16: the default book is today's entry set (Shardfile, what every player gets); the packs book is the whole
    // level in parts, read only with Debug > Level download > Runtime packs until a memory reading backs it.
    clientAt[directory] = {phone: write('phone', 'client'), desktop: write('desktop', 'client')};
    packsClientAt[directory] = {phone: write('phone', 'client', [], '000', true), desktop: write('desktop', 'client', [], '000', true)};
    for (const [mode, homes] of Object.entries(strips)) {
      (gridAt[mode] ??= {})[directory] = {phone: write('phone', 'grid', homes[directory], mode), desktop: write('desktop', 'grid', homes[directory], mode)};
      (packsGridAt[mode] ??= {})[directory] = {phone: write('phone', 'grid', homes[directory], mode, true), desktop: write('desktop', 'grid', homes[directory], mode, true)};
    }
  }
  // AU6 (J303): each shard's recordings and their share of its client DOWNLOAD, per tier; an overrun says AMBER, never fails.
  const entries = pending.filter(row => !row.packed && row.manifest.flow === 'client').map(row => row.manifest);
  if (entries.some(manifest => manifest.files.some(row => isAudioUrl(row.url)))) console.info(audioReportTable(audioReport(entries)));
  if (Object.keys(preparations).length > 0) console.info(`cook preparation: ${(['current', 'stale', 'none'] as const).map(state => `${preparations[state]?.length ?? 0} ${state}`).join(', ')}`);
  // DL5: every manifest is known, so pack their files into shared parts, then write each manifest with its own table.
  const packed = pending.flatMap((row, index) => row.packed ? [index] : []);
  const packedTables = build.filesOnly === true ? [] : await writeSpawnParts(output, packed.map(index => ({rows: pending[index]?.manifest.files ?? [], public: pending[index]?.public === true, desktop: pending[index]?.manifest.tier === 'desktop'})), url => {
    const read = sources.get(url); if (read === undefined) throw new Error(`Spawn file has no source: ${url}`); return read();
  }, url => stableKeys.get(url), encoder, cooked);
  // DL15: each part's q11 body is written before the manifests, so every part row carries its exact wire size.
  report?.(encoder.stats());
  const written: SpawnManifestAddress[] = [];
  for (const [index, {manifest: base}] of pending.entries()) {
    const at = packed.indexOf(index);
    // OVERNIGHT 6e: the code rows go in a list of their own, so a code change renames that list and no manifest.
    written.push(writeSpawnManifestFiles(output, readSpawnManifest(at === -1 ? base : {...base, parts: packedTables[at] ?? []})));
  }
  const at = (index: number): SpawnManifestAddress => { const address = written[index]; if (address === undefined) throw new Error('Missing spawn manifest'); return address; };
  for (const [directory, pair] of Object.entries(clientAt)) client[directory] = {phone: at(pair.phone), desktop: at(pair.desktop)};
  for (const [mode, shards] of Object.entries(gridAt)) for (const [directory, pair] of Object.entries(shards)) (grid[mode] ??= {})[directory] = {phone: at(pair.phone), desktop: at(pair.desktop)};
  const packs: {client: typeof client; grid: typeof grid} = {client: {}, grid: {}};
  for (const [directory, pair] of Object.entries(packsClientAt)) packs.client[directory] = {phone: at(pair.phone), desktop: at(pair.desktop)};
  for (const [mode, shards] of Object.entries(packsGridAt)) for (const [directory, pair] of Object.entries(shards)) (packs.grid[mode] ??= {})[directory] = {phone: at(pair.phone), desktop: at(pair.desktop)};
  return {cacheName: build.cacheName, client, grid, packs, serverPacks};
}
