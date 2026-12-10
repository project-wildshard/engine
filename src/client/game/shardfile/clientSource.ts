import { prepareClientModuleGroups } from './clientModules';
import { outputDescriptor, isBuildValidatedOutput } from '../../../shared/game/shardfile/outputDescriptor';
import { parseClientPlan } from '@wildshard/format/clientPlan';
import { hasDeclaredClientPage } from '@wildshard/format/runtimeBinds';
import { cataloguePlaced } from '../../../shared/game/shardfile/identity';
import { coinsDeclared } from '../../../shared/game/loot/currency';
import { runtimeAccountedBytes } from '@wildshard/format/runtimeCost';
import type { MemoryAdmission } from '@wildshard/format/memoryAdmission';
import { contentCost } from '@wildshard/format/contentCost';
import { isOutputIndex } from '@wildshard/format/outputAddress';
import { SHARDFILE_ADMISSION_LIMITS as limits } from '@wildshard/format/admissionLimits';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { CONTENT_CAPS, PHONE_PLAYING_BYTES, _applyChunkConstants } from '@wildshard/engine/core/config';
import { configureLevel } from '@wildshard/engine/level/selection';
import { pageGridInstance, sourceManifest, compiledPageBoot, type PageMode } from '../shard/context';
import { PageResidency } from '../grid/pageResidency';
import { ResidencyAllocator } from '../../../shared/game/grid/allocator';
import { TIER, type Tier } from '@wildshard/engine/core/tier';
import type { GridRecoveryRecord } from '../../../shared/game/grid/recovery';
import { bootPageMode, pageGridRecovery } from '../grid/pageEntry';
import { currentPageMode } from '../../../shared/game/grid/pageMode';
import { oneCellWorld } from '../../../shared/game/grid/catalogueSlot';
import { regionalDataCellBytes } from '../grid/runtimeCost';
import { catalogueInstance } from '../../../shared/game/grid/instances';
import { game } from '../shard/registry';
import { installShards, shards } from '../shard/list';
import type { ShardManifest } from '../shard/manifest';
import { dataPointer, runtimePagePointer } from '../shard/pointer';
import { toLevelSpec } from '../shard/spec';
import { shardFromDiscovery } from '../shard/discovery';
import { ownInlineCandidate } from './inlineOwner';
import { folderPaintedLook } from '../looks/paintedLook';
import { emptyLook } from './emptyLook';
import { declaredPost, declaredPostLook, withDeclaredPost } from './declaredRender';
import { shardfileLook } from './look';
import { declaredLook, nativePageLevel, withoutHorizon } from './declaredLook';
import { catalogueBound, declaredStart, productStart } from './declaredStart';
import { lookLightOn } from '@wildshard/engine/ui/lookLightOption';
import { admitFolder, readFolderInput, readFolderDescriptor, type AdmittedFolder, type FolderOptions } from './folder';
import { manifestReader, provideManifestAdmission } from './runtimeFolder';
import { ClientAssets } from './clientAssets';
import type { ShardfileClientBindings } from './client';
import { clientGround, clientPageGround, tiledBootstrapGround } from '../../../shared/game/shardfile/clientGround';
import { pageWaterClock, shardfileWater } from './water';
import { clientResidency } from './clientResidency';
import { PageMemoryAdmission } from './phoneMemoryLine';

/** The composition root passes this selection to hydration and startSession; its grid intent has already been consumed. */
export interface PageResidencyBoot<Admission extends MemoryAdmission = MemoryAdmission> {
  readonly mode: PageMode;
  readonly instance: string | null;
  readonly residency?: PageResidency;
  /** G216: one native page policy also reaches data-only SHARD SELECT validation and its warning surface. */
  readonly memory: Admission;
  /** Validated recovery uses the ordinary owner, then returns to the road. */
  readonly recovery?: NonNullable<GridRecoveryRecord>;
}

/**
 * G144's single grid boot seam. Call before descriptor hydration and any world construction. Opaque homes must supply
 * reviewed measurements here, since their runtime data hook runs after bootstrap. Data homes are admitted by the loader
 * against their declared sim cost, then their actual library and tile claims. The root disposes failed hydration; the
 * successful session installs the owner's level lifetime.
 */
/** GC13: the page's playing envelope: the phone tier's 1.0 GB (G65), else the shared caps' */
export function pagePlayingBytes(tier: Tier = TIER): number { return tier === 'phone' ? PHONE_PLAYING_BYTES : CONTENT_CAPS.playing; }

type PageManifest = Pick<ShardManifest, 'slug' | 'shardfile' | 'clientPlanRuntime' | 'runtimeCost'>;
export function preparePageResidency(manifest: PageManifest, configuredSlug?: string): PageResidencyBoot<PageMemoryAdmission>;
export function preparePageResidency(manifest: PageManifest, configuredSlug: string | undefined, memory: MemoryAdmission): PageResidencyBoot;
export function preparePageResidency(manifest: PageManifest, configuredSlug?: string, memory: MemoryAdmission = new PageMemoryAdmission()): PageResidencyBoot {
  const mode = bootPageMode(configuredSlug ?? manifest.slug);
  const measuredHome = configuredSlug === undefined && dataPointer(manifest) === undefined;
  if (mode !== 'grid' && (!measuredHome || manifest.runtimeCost === undefined)) return { mode, instance: null, memory };
  const instance = mode === 'grid' ? pageGridInstance() : manifest.slug;
  if (instance === null) throw new Error('Grid residency requires the consumed home instance');
  const residency = new PageResidency(new ResidencyAllocator({ memory, playing: pagePlayingBytes() }));
  try {
    if (measuredHome) {
      if (manifest.runtimeCost === undefined) throw new Error('Grid runtime home requires reviewed memory measurements before bootstrap');
      const bytes = runtimeAccountedBytes(manifest.runtimeCost), row = manifest.runtimeCost;
      const cost = contentCost({ l0: 0, l1: 0, far: 0, libraries: 0, sims: bytes, commons: 0, overlap: CONTENT_CAPS.overlap });
      if (!memory.accept({ stage: 'runtime', owner: instance, id: `sim:${instance}`, claimedBytes: bytes,
        accountedBytes: cost.accounted, playingBytes: cost.playing, loadingBytes: cost.loading,
        measured: { webContentBytes: Math.ceil(row.webContentMB * 1_000_000), glBytes: Math.ceil(row.glMB * 1_000_000), engineBaseBytes: Math.ceil(row.engineBaseMB * 1_000_000),
          ...(row.residentBaseMB === undefined ? {} : { residentBaseBytes: Math.ceil(row.residentBaseMB * 1_000_000) }),
          rev: row.rev, device: row.device, evidence: row.evidence } })) throw new Error('Home residency admission deferred by the shared budget');
      // A matched increment subtracts the persistent composer; it cannot cover that page component again. Its images-first
      // reading rides beside it: the texture mode is resolved only at the grid entry (GC21, QA 11-12 row 53).
      const images = row.imagesFirst;
      residency.admitHome(instance, bytes, row.residentBaseMB === undefined,
        images === undefined ? undefined : { bytes: runtimeAccountedBytes(images), measuredPage: images.residentBaseMB === undefined });
    }
    const recovery = mode === 'grid' ? pageGridRecovery() : null;
    return { mode, instance, residency, memory, ...(recovery === null ? {} : { recovery }) };
  } catch (error) { residency.dispose(); throw error; }
}

/** Admit every immutable byte before creating a normal Game level source; scopes own all staged content bindings. */
export async function shardfileSource(input: unknown, options: FolderOptions, bindings: ShardfileClientBindings): Promise<ShardManifest> {
  const ownedOptions = withPageMemory(options, bindings);
  return clientSource(await admitFolder(input, ownedOptions), ownedOptions, bindings);
}

function withPageMemory(options: FolderOptions, bindings: ShardfileClientBindings): FolderOptions {
  const memory = bindings.residency?.memory ?? options.memory;
  if (bindings.residency !== undefined && options.memory !== undefined && memory !== options.memory) throw new Error('Shardfile admission must share the page memory policy');
  return memory === undefined ? options : { ...options, memory };
}

function clientSource(admitted: AdmittedFolder, options: FolderOptions, bindings: ShardfileClientBindings): ShardManifest {
  const source = admitted.source;
  if (bindings.nativeRuntime === true && source.runtime === null) throw new Error('Empty runtime policy requires a native runtime declaration');
  if (bindings.audioOwner === 'runtime' && source.runtime === null) throw new Error('Runtime audio ownership requires a native runtime declaration');
  if (bindings.worldOwner === 'runtime' && source.runtime === null) throw new Error('Runtime world ownership requires a native runtime declaration');
  if (!cataloguePlaced(source.identity.slug) && admitted.instance === undefined) throw new Error('Outside shardfile is missing its admitted save identity');
  const sections = outputDescriptor(source)?.sections;
  if (sections !== undefined) prepareClientModuleGroups(source, sections);
  const ownedBindings = { ...bindings,
    ...(bindings.allocator === undefined && bindings.residency === undefined && options.memory !== undefined ? { allocator: new ResidencyAllocator({ memory: options.memory, playing: pagePlayingBytes() }) } : {}),
    // OF10a5: admission names the save instance of a product the catalogue does not place (its origin and slug)
    ...(admitted.instance === undefined ? {} : { instance: admitted.instance }) };
  admitGridDataHome(source, ownedBindings);
  const residency = clientResidency(source, ownedBindings);
  const assets = new ClientAssets(source, admitted.assets, options);
  // the data look's chain is said again below, where this source's own render replaces it
  const { lookChain: _dataChain, ...manifest } = sourceManifest(source, admitted.assets, bindings.imageOwner);
  const clientBindings = { ...ownedBindings, allocator: residency.allocator }, post = declaredPost(source);
  const result: ShardManifest = { ...manifest, ...(source.presentation === undefined ? { biome: 'Authored world', blurb: source.identity.name } : {}),
    // Traversal belongs to the platform, independently of authored item rows or Developer mode.
    loadout: { weapons: [], tools: ['tool.hoverboard'], start: ['tool.hoverboard'] },
    ...(manifest.navigation === undefined ? {} : { navigation: manifest.navigation }),
    ...inlineCellDescriptor(source.identity.slug),
    // A product with no terrain is a structure world, an empty one included: a slab needs rock art only a runtime shard's manifest has.
    ground: { structures: true, paths: 'plugin', terrain: clientGround(source, assets.retained), water: shardfileWater(source.water, pageWaterClock(source.rows)) },
    species: source.rows.species.map((row) => row.kind), uses: ['spawns', 'quests', 'bosses', 'elites', 'swim', 'hover', 'explore', 'practice'],
    loot: { coins: coinsDeclared(source.rows.loot) },
    creatures: { lowPoly: true, waitForModels: false, furRim: false, tintRange: 0, oneMaterial: true },
    // QA 11-24 row 59: a declared post look (Nine's rain, ink lines and live light) runs as a discovery page runs it
    // over the data look, which keeps the zone's sky, light and ground (a post look alone fell back to an HDRI the page lacks)
    // QA 11-25 row 110: the data look runs the clean chain; a declared post look or a painted world says its own once loaded
    ...(post === null && sections !== undefined && !sections.has('look/painted') ? { lookChain: 'clean' as const } : {}),
    render: product => {
      const data = product.has('look/painted') ? folderPaintedLook(product) : Promise.resolve(source.look.keys.length === 0 ? emptyLook(source.look.dayOverride) : shardfileLook(source.look, assets.retained));
      return post === null ? data : withDeclaredPost(data, declaredPostLook(post, product));
    },
    load: async () => { const { ShardfileClient } = await import('./client'); return { default: class extends ShardfileClient { constructor() { super(source, assets, clientBindings); } } }; },
  };
  provideManifestAdmission(result, admitted, options, assets);
  return result;
}

/** CHUNK-PARAM-REMOVAL CP25 (J522): a shard that is a grid page's own home is admitted at its region's charge, as
 * session.ts admits an owned data home, so the live grid's initial handoff takes that exact claim. Builder dev's inline
 * candidate (`wildshard dev` enters it as its one cell) reaches here before the session; a claimed home is left alone. */
function admitGridDataHome(source: Shardfile, bindings: Pick<ShardfileClientBindings, 'instance' | 'residency'>): void {
  const home = pageGridInstance(), owner = bindings.residency;
  if (owner === undefined || home === null || source.runtime !== null || hasDeclaredClientPage(source)) return;
  if (![home].includes(bindings.instance) || owner.allocator.has(`sim:${home}`)) return;
  owner.admitHome(home, regionalDataCellBytes(source.identity.slug, source, undefined));
}

/** CHUNK-PARAM-REMOVAL CP11 (J522): `wildshard dev`'s one-cell world enters the author's inline shard as its grid cell, and the
 * grid admits a cell by its descriptor (GO7, `gridShardfileFolder`): the page's own origin serves the candidate at its product
 * root, as an inline runtime's discovery names it. Any other page keeps the inline shard pointerless, as before. */
export function inlineCellDescriptor(slug: string): { shardfile?: string } {
  const folder = slug.replace(/^_/u, ''), cell = oneCellWorld();
  return currentPageMode() === 'grid' && cell !== null && [cell.slug].includes(folder) && /^[a-z0-9][a-z0-9-]*$/u.test(folder)
    ? { shardfile: `/shardfiles/${folder}/shard.json` } : {};
}

/** Select a fully admitted external product before the ordinary session starts; built-in discovery remains installed.
 * A native preparation barrier may overlap admission, but precedes every live binding and publication. */
export async function installShardfileFolder(input: unknown, providedOptions: FolderOptions, bindings: ShardfileClientBindings, prepared?: () => Promise<unknown>): Promise<ShardManifest> {
  const options = withPageMemory(providedOptions, bindings);
  const admitted = await admitFolder(input, options);
  if (admitted.source.runtime !== null) throw new Error('Custom runtime requires native runtime composition');
  if (prepared !== undefined) await prepared();
  const source = clientSource(admitted, options, bindings);
  return selectSource(source);
}

/**
 * NB19 (mini QA 11-16 row 42): the page that owns its author's inline candidate (`wildshard dev`,
 * `wildshard prepare`; entry.ts `inlineOwner`) composes the candidate's declared runtime the way a catalogue page composes
 * the published shard: through the candidate's own discovery document (C3), read same-origin where a release serves it,
 * whose entry is the data-only client-plan entry (discovery.ts `planEntry`, as `prepareClientPlanShard` admits it). The
 * caller enters the returned manifest by `installManifestShardfile`, as a catalogue arrival.
 *
 * The app only calls this for its own inline candidate. The discovery must name its client plan, exact identity and
 * same-origin descriptor. Returns null when the candidate declares no runtime.
 */
export async function inlineRuntimeArrival(source: Shardfile, options: Pick<FolderOptions, 'base'>,
  read: (url: string) => Promise<unknown>, discover: (document: unknown) => ShardManifest = shardFromDiscovery): Promise<ShardManifest | null> {
  if (source.runtime === null) return null;
  const { slug: folder } = source.identity;
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(folder)) throw new Error('Inline runtime identity is not a shard folder');
  const url = new URL(`/shardfiles/${folder}/discovery.json`, options.base);
  const document = await read(url.href);
  const native = typeof document === 'object' && document !== null ? Reflect.get(document, 'native') : undefined;
  const load = typeof native === 'object' && native !== null ? Reflect.get(native, 'load') : undefined;
  if (typeof load !== 'object' || load === null || Reflect.get(load, '$call') !== 'planEntry') throw new Error('Inline runtime page requires its discovery client-plan entry');
  const manifest = discover(document), discoveredIdentity = manifest.slug.replace(/^_/u, '');
  if (discoveredIdentity !== folder) throw new Error('Inline runtime discovery identity differs');
  // OF8/OF9b: the runtime page names its descriptor once, as `shardfile` (an older product's key is lifted as discovery enters).
  const pointer = manifest.shardfile, descriptor = pointer === undefined ? undefined : new URL(pointer, options.base);
  if (descriptor === undefined || descriptor.origin !== url.origin
    || descriptor.pathname !== `/shardfiles/${folder}/shard.json` || descriptor.search !== '' || descriptor.hash !== '') {
    throw new Error('Inline runtime discovery must name its own same-origin descriptor');
  }
  return manifest;
}

/** Make an inline runtime arrival (`inlineRuntimeArrival`) the selected shard, as catalogue selection does before admission. */
export function selectInlineRuntime(manifest: ShardManifest): ShardManifest {
  ownInlineCandidate(manifest.slug.replace(/^_/u, ''));
  return selectSource(manifest);
}

/** ONE-FORMAT OF10a6: selection keeps the catalogue's other shards for every selected shard, whoever made it. */
function selectSource(source: ShardManifest): ShardManifest {
  const list = new Map(shards().map((manifest) => [manifest.slug.replace(/^_/u, ''), manifest]));
  list.set(source.slug.replace(/^_/u, ''), source); installShards([...list.values()]);
  game.shard = source; _applyChunkConstants(source); configureLevel(toLevelSpec(source)); return source;
}

/** Admit a built built-in descriptor before the normal session, preserving picker identity and its canonical save instance.
 * A native preparation barrier may overlap admission, but precedes every live binding and publication. */
export async function installManifestShardfile(manifest: ShardManifest, providedOptions: FolderOptions, bindings: ShardfileClientBindings, prepared?: () => Promise<unknown>): Promise<ShardManifest> {
  const options = withPageMemory(providedOptions, bindings);
  // OF10a6: a manifest's `shardfile` descriptor is admitted like any upload's (same-origin, hash-checked below), whoever made it.
  const runtimePage = runtimePagePointer(manifest);
  if (manifest.shardfile === undefined || runtimePage !== undefined) {
    // Transitional entries bootstrap their native terrain before admitting the world plugin.
    // Read only the receipted header here; never retain an admission or pin its transport to the page owner.
    if (runtimePage === undefined) return manifest;
    const url = new URL(runtimePage, options.base);
    if (url.origin !== new URL(options.base).origin || url.search !== '' || url.hash !== '') throw new Error('Manifest shardfile must be an unqualified same-origin source');
    const source = await readFolderDescriptor({ ...options, base: new URL('.', url).href, descriptorPath: url.pathname });
    const { slug: authoredIdentity } = source.identity, expectedIdentity = manifest.slug.replace(/^_/u, '');
    if (authoredIdentity !== expectedIdentity) throw new Error('Manifest and shardfile identities differ');
    // ONE-FORMAT OF21: a manifest entry that names the client-plan platform over a product that declares no runtime (Nine from
    // rev 5, an ordinary upload) has no runtime to enter; the product is admitted as data, like every other upload's.
    if (source.runtime === null) {
      const { clientPlanRuntime: _entry, load: _planEntry, ...data } = manifest;
      return installManifestShardfile(data, providedOptions, bindings, prepared);
    }
    // FORMAT-PRUNE FP54: a runtime page's start (spawn, loadout, audio) is its product's too, as a declared page's below: a
    // discovery built since OF9b5 carries none, so one zone at 0.1.0.6 entered with no audio catalogue and kit's audio entry found no mixer
    // QA 11-25 row 52 (FORMAT-PRUNE FP47b): and it draws its product's level look (`look.level`): a discovery built since
    // SDK 0.4.32 carries none, so a second zone at 0.4.34 got the plain sky, with no HDRI, and its sky rig refused at level.world
    const started = nativePageLevel(productStart(manifest, source), source);
    if (!isBuildValidatedOutput(source)) return selectSource(started);
    const ground = tiledBootstrapGround(started.ground, source.props, source.runtime.binds ?? []);
    return selectSource(ground === started.ground ? started : { ...started, ground });
  }
  const url = new URL(manifest.shardfile, options.base);
  if (url.origin !== new URL(options.base).origin || url.search !== '' || url.hash !== '') throw new Error('Manifest shardfile must be an unqualified same-origin source');
  const folderOptions = { ...options, base: new URL('.', url).href, descriptorPath: url.pathname };
  const source = await readFolderDescriptor(folderOptions, url);
  const { slug: authoredIdentity } = source.identity, expectedIdentity = manifest.slug.replace(/^_/u, '');
  if (authoredIdentity !== expectedIdentity) throw new Error('Manifest and shardfile identities differ');
  if (source.runtime !== null) throw new Error('Custom runtime requires native runtime composition');
  const sections = outputDescriptor(source)?.sections;
  if (sections !== undefined) prepareClientModuleGroups(source, sections);
  const admitted = await admitFolder(source, folderOptions);
  if (prepared !== undefined) await prepared();
  // T7, GO7: on a grid page (Shard select → a data cell, as the template's) a data home is claimed at the regional charge the grid's
  // entry hands off (session.ts); a claim here at the one-shard page's cost made that handoff refuse ("Home residency differs"). A
  // declared page keeps its claim here: session.ts admits none for it.
  const { residency, ...unclaimed } = bindings, gridHome = residency !== undefined && currentPageMode() === 'grid' && !hasDeclaredClientPage(source);
  // Meta QA 11-30 row 5: a catalogue shard the catalogue places nowhere (explore's cooked one zone, a second zone and a third zone,
  // listed only in its `shards`) saves under the identity admission named for it (OF10a5); only a placed one has a
  // placement's instance, and asking the catalogue for one refused the entry ("Unknown built-in instance")
  const client = clientSource(admitted, folderOptions, { ...(gridHome ? { ...unclaimed, allocator: residency.allocator } : bindings),
    instance: residency === undefined ? admitted.instance ?? catalogueInstance(manifest.slug) : bindings.instance });
  const plan = sections?.get('client/plan');
  const sceneAudio = plan !== undefined && parseClientPlan(plan).features.some(row => row.kind === 'audio.scene');
  const { image: _unadmittedImage, ...mapLook } = manifest.minimap ?? {};
  // Built-in declared pages keep their authored scalar level presentation and boot inventory.
  // The admitted client owns ground, navigation and all executable stages; no shard loader survives.
  const page: ShardManifest = hasDeclaredClientPage(source) ? catalogueBound({ ...withoutHorizon(manifest),
    // ONE-FORMAT OF7, OF9b2: look/look's level look (sky, atmosphere, grade, horizon) and its declared light and bloom
    // over the manifest's (declaredLook.ts)
    ...declaredLook(manifest, source, lookLightOn(), TIER),
    // ONE-FORMAT OF9b3: the start (spawn, loadout, audio) from the product's sections, its older manifest at the door
    ...declaredStart(manifest, source),
    boot: compiledPageBoot(manifest.boot, client.boot),
    ground: clientPageGround(source, admitted.assets), spawns: [],
    ...(client.navigation === undefined ? {} : { navigation: client.navigation }),
    ...(client.render === undefined ? {} : { render: client.render }),
    ...(client.load === undefined ? {} : { load: client.load }),
  }) : client;
  const installed = { ...page,
    // Explicit scene features retain the counted built-in catalogue.
    ...(sceneAudio && manifest.audio?.preload !== undefined ? { audio: manifest.audio } : {}),
    ...(sceneAudio && page.boot !== undefined && manifest.boot?.audio !== undefined
      ? { boot: { ...page.boot, audio: manifest.boot.audio } } : {}),
    slug: manifest.slug, name: manifest.name, order: manifest.order, status: manifest.status, label: manifest.label,
    // GO7: a grid page whose home is this shard admits its cell through the same descriptor (`gridShardfileFolder`); without it the
    // cell stays "not a shardfile shard" and Shard select's template card never boots. A declared page keeps it by its spread.
    shardfile: manifest.shardfile,
    ...(source.presentation === undefined ? { biome: manifest.biome, blurb: manifest.blurb, card: manifest.card } : {}),
    // The built-in viewer is authored presentation, independent of native page stages.
    ...(manifest.explore === undefined ? {} : { explore: manifest.explore }),
    // Keep the authored map look; image bytes come exclusively from the admitted product (SF66).
    minimap: { ...mapLook, ...client.minimap },
    // and its listed places, the full map's pins (SF66): the admitted source has none
    ...(manifest.pois === undefined ? {} : { pois: manifest.pois }),
  };
  provideManifestAdmission(installed, admitted, folderOptions, manifestReader(client));
  return selectSource(installed);
}

/** The prebuilt client's HTML supplies data, without a second boot loop or URL switch. */
export async function configuredShardfile(document: Pick<Document, 'getElementById'>, options: FolderOptions): Promise<Shardfile | null> {
  const element = document.getElementById('ws-shardfile');
  if (element === null) return null;
  const text = element.textContent;
  // Reject excessive character counts before creating a UTF-8 copy or parsing the inline source.
  if (text.length > limits.sourceBytes || new TextEncoder().encode(text).length > limits.sourceBytes) throw new Error('Shardfile source exceeds admission cap');
  const input: unknown = JSON.parse(text);
  if (!isOutputIndex(input)) throw new Error('Embedded shardfile requires a format-2 output');
  const source = await readFolderInput(input, options);
  return source;
}
