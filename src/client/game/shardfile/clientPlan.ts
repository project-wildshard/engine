import { installSensesView } from './sensesView';
import * as v from 'valibot';
import { heldArmsOf } from '../../../shared/game/shardfile/armsSlots';
import { budgetTierLimits } from '@wildshard/format/budget-tiers';
import { jsonDataNodes } from '@wildshard/format/json';
import { runtimeTierLimits } from '../../../shared/game/shardfile/runtimeTier';
import { QuestRuntimeFileSchema } from '@wildshard/format/questRuntime';
import { toonLookOf } from '@wildshard/format/lookWorldRows';
import { tableQuestSpawn } from '../../../shared/game/quest/tableSpawns';
// HOST-AUDIT HA19 (lane quest-page, 0.118): a quest table page row with its entry installs with no plan row
import { withStandPages } from '../../../shared/game/shardfile/encounterStands';
import { pageEntryAdmitted, withTablePages } from '../../../shared/game/quest/tablePageParts';
import { checkClientPlanModules } from './clientModules';
import { entryOwner as declaredOwner } from '../../../shared/game/shardfile/entryOwners';
import { prepareClientReturnModules } from './clientReturnModules';
import { preflightWorldAssembly } from './worldAssemblyPreflight';
import { withSceneDressing } from './sceneDressingRow';
import { withSetBindings } from './setBindRow';
import { withSceneBaked } from './sceneBakedRow';
import { enteredAdventurePersistence } from '../../../shared/game/quest/chapterBindings';
import { timeClientPreparation } from './preparationTiming';
import { runtimeLookMaterials } from './runtimeFolder';
import { hasLentLook, lendLooks } from './lentLooks';
import { TIER } from '@wildshard/engine/core/tier';
import { Color } from 'three';
import { syncPainterlySun,updatePainterly,setPainterlyLook,painterlyUniforms } from '@wildshard/engine/world/painterly';
import { wind } from '@wildshard/engine/world/worldWind';
import { withStylePainterly } from '../looks/stylePainterly';
import { windUniforms } from '@wildshard/engine/world/TreeFactory';
import { hasDeclaredClientPage } from '@wildshard/format/runtimeBinds';
import { clientNativeBook } from './clientNativeBook';
import type { PlatformSectionName } from '@wildshard/format/sections';
import { constructionCheckpoint } from './constructionCheckpoint';
import type { Scope } from '@wildshard/engine/app/scope';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import { ownedCombatTargets } from '../../../shared/game/shardfile/aimTargetFilter';
import { readClientPlan } from './cookedDocument';
import { clientOwnershipRules } from '@wildshard/format/clientOwnership';
import { outputDescriptor } from '../../../shared/game/shardfile/outputDescriptor';
import type { ShardContext } from '../shard/context';
import { FolderError, type ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { clientSceneHandles, publishClientSceneHandles } from './clientSceneHandles';
import { installEnteredRuntimeService, retainsRuntimeServices } from '../shard/retainedHooks';
import { questFigureList } from './questFigureFiles';
import { MOUNT_SESSION_FILE, mountSessionOf } from '../../../shared/game/riding/mountSession';
import { savedRecordsRow } from '../../../shared/game/quest/savedRecords';

export type ClientPhase = 'world' | 'world-bindings' | 'kit' | 'prepare-play' | 'play';
/** ONE-FORMAT OF29e8: the kind of the engine's own page population row (`PageHomesRow`). */
export const PAGE_HOMES = 'engine.page-homes';
interface ClientFeature {
  readonly phase: ClientPhase;
  readonly phaseFor?: (row: AdmittedFeatureRow) => ClientPhase;
  readonly rank: number;
  readonly rankFor?: (row: AdmittedFeatureRow) => number;
  readonly lifetime: 'resident' | 'entered';
  readonly sections: readonly PlatformSectionName[];
  /** Native metadata can precede the original visual constructor without loading its looks. */
  readonly needsWorldLooks?: false;
  readonly install: (ctx: ShardContext, row: AdmittedFeatureRow, resident: Scope) => Promise<void> | void;
  readonly play?: { readonly rank: number; readonly install: ClientFeature['install'] };
  readonly world?: { readonly rank: number; readonly when: (row: AdmittedFeatureRow) => boolean; readonly install: ClientFeature['install'] };
  readonly preparePlay?: { readonly rank: number; readonly install: ClientFeature['install']; readonly when?: (row: AdmittedFeatureRow) => boolean };
  /** OF29e8: the engine's page population a quest page binds (`PageHomesRow`), rooted in that page's entry. */
  readonly pageHomes?: (ctx: ShardContext, row: PageHomesRow, resident: Scope) => Promise<void> | void;
}
/** Keep optional feature graphs cold until their original ordered phase.
 * The module can finish loading after eviction; refuse before invoking it. */
function loadFeature<R>(load: () => Promise<(ctx: ShardContext, row: R, resident: Scope) => Promise<void> | void>): (ctx: ShardContext, row: R, resident: Scope) => Promise<void> | void {
  return async (ctx, row, resident) => {
    const scope = ctx.scope, product = ctx.product, install = await load();
    if (ctx.scope !== scope || ctx.product !== product || scope.disposed || scope.disposing || resident.disposed || resident.disposing) throw new Error('Client feature owner is disposed');
    await install(ctx, row, resident);
  };
}
/** The saved-record owner's entry, for `state.adventure` (its policy in a file) and `state.records` (in the row). */
// Its loader stays a CLIENT_FEATURES argument: the host ruler roots only the import() calls inside the table.
function adventureRecords(kind: 'state.adventure' | 'state.records', install: ClientFeature['install']): ClientFeature {
  return { phase: 'world', rank: 5, lifetime: 'entered', needsWorldLooks: false, sections: [], install,
    preparePlay: { rank: -100, when: row => row.kind === kind && row.progress === true, install: (ctx, row) => {
      if (row.kind !== kind || row.progress !== true) throw new Error('Invalid adventure progress feature');
      const play = ctx.game.runtime?.play;
      if (play === undefined || play === null) throw new Error('Adventure progress requires its play owner');
      enteredAdventurePersistence(ctx.scope).bindProgress(play.progress);
    } } };
}

/** Compiled-in client-only registry. Adding a kind requires its strict format schema and a reviewed platform host. */
export const CLIENT_FEATURES: Readonly<Record<AdmittedFeatureRow['kind'], ClientFeature>> = {
  'content.catalogue': { phase: 'kit', rank: 15, lifetime: 'entered',
    // Item/quest/journal envelopes are root data; finishes are streamed separately.
    sections: ['held/finishes'], install: loadFeature(async () => (await import('./clientCatalogue')).installClientCatalogue) },
  'state.adventure': adventureRecords('state.adventure', loadFeature(async () => (await import('../../../shared/game/quest/persistence')).installClientAdventurePersistence)),
  // HOST-AUDIT HA21: the generic successor; the same owner, slot and progress binding, its policy in the row
  'state.records': adventureRecords('state.records', loadFeature(async () => (await import('../../../shared/game/quest/persistence')).installClientAdventurePersistence)),
  'world.assembly': { phase: 'world', rank: 70, lifetime: 'entered', needsWorldLooks: false, sections: ['world/scenes'], install: async (ctx, row) => {
    if (row.kind !== 'world.assembly') throw new Error('Invalid world assembly feature');
    const { installClientWorldAssembly } = await import('./clientWorldAssembly');
    await installClientWorldAssembly(ctx, row);
  } },
  'world.meadow': { phase: 'world', rank: 46, lifetime: 'entered', sections: [], install: loadFeature(async () => (await import('./clientMeadow')).installClientMeadow) },
  // HOST-AUDIT HA13 (ha13): the generic grass row; the same installer, where the meadow row ran
  'world.grass-field': { phase: 'world', rank: 46, lifetime: 'entered', sections: [], install: loadFeature(async () => (await import('./clientMeadow')).installClientMeadow) },
  // Construction and entered lending finish before these fixed owner bindings.
  // Rows cannot choose this boundary or move it after the shell captures hooks.
  'world.ambient-life': { phase: 'world-bindings', rank: 20, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'world.ambient-life') throw new Error('Invalid ambient life feature');
    const { installClientAmbientLife } = await import('./clientAmbientLife');
    await installClientAmbientLife(ctx, row);
  } },
  'world.updates': { phase: 'world-bindings', rank: -10, lifetime: 'entered', sections: ['look/toon'], install: async (ctx, row) => {
    if (row.kind !== 'world.updates') throw new Error('Invalid world updates feature');
    const { installWorldUpdates } = await import('./worldUpdates');
    installWorldUpdates(ctx, row.rows);
  } },
  'combat.targets': {phase:'world-bindings',rank:0,lifetime:'entered',sections:[],install:async(ctx,row)=>{
    if(row.kind!=='combat.targets')throw new Error('Invalid combat target feature');
    const {installCombatTargets}=await import('./clientTargets');installCombatTargets(ctx,row.rows,row.bindings);
  }},
  'world.runtime-hooks': { phase: 'world-bindings', rank: 0, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'world.runtime-hooks') throw new Error('Invalid runtime hooks feature');
    const { installClientRuntimeHooks } = await import('./clientRuntimeHooks');
    installClientRuntimeHooks(ctx, row);
  } },
  'world.movers': { phase: 'world-bindings', rank: 10, lifetime: 'entered', sections: ['world/movers'], install: async (ctx, row) => {
    if (row.kind !== 'world.movers') throw new Error('Invalid mover owners feature');
    const { installClientMoverOwners } = await import('./clientMoverOwners');
    await installClientMoverOwners(ctx, row);
  } },
  // G571: the declared forest page (world 30, after world.scenes; its play stage puts the cave's spots on the ranged page
  // before the weather (40) and the page's life (65) build, their order when a shard's plugin built them)
  'world.forest-page': { phase: 'world', rank: 30, lifetime: 'entered', sections: [],
    install: async (ctx, row) => {
      if (row.kind !== 'world.forest-page') throw new Error('Invalid forest page feature');
      const { installClientForestPage } = await import('./clientForestPage');
      await installClientForestPage(ctx, row);
    },
    play: { rank: 35, install: async (ctx, row) => {
      if (row.kind !== 'world.forest-page') throw new Error('Invalid forest page feature');
      const { enterClientForestPage } = await import('./clientForestPage');
      await enterClientForestPage(ctx, row);
    } } },
  // HOST-AUDIT HA12 (ha12-3): the generic page row; the same installers, where the forest-page row ran
  'world.scene-page': { phase: 'world', rank: 30, lifetime: 'entered', sections: [],
    install: async (ctx, row) => {
      if (row.kind !== 'world.scene-page') throw new Error('Invalid scene page feature');
      const { installClientForestPage } = await import('./clientForestPage');
      await installClientForestPage(ctx, row);
    },
    play: { rank: 35, install: async (ctx, row) => {
      if (row.kind !== 'world.scene-page') throw new Error('Invalid scene page feature');
      const { enterClientForestPage } = await import('./clientForestPage');
      await enterClientForestPage(ctx, row);
    } } },
  'weather.forest': { phase: 'play', rank: 40, lifetime: 'entered', sections: [],
    install: async (ctx, row) => {
      if (row.kind !== 'weather.forest') throw new Error('Invalid forest weather feature');
      if (row.hud === true) {
        const play = ctx.game.runtime?.play;
        if (play === undefined || play === null) throw new Error('Weather HUD requires its play owner');
        ctx.on('weather.changed', state => { if (ctx.game.runtime?.play !== play) throw new Error('Weather HUD owner changed'); play.hud.setWeather(state); });
      }
      const { installClientForestWeather } = await import('./clientForestPage');
      await installClientForestWeather(ctx, row.file, undefined, row.owner);
    } },
  'page.life': { phase: 'play', rank: 65, lifetime: 'entered', sections: [],
    install: async (ctx, row) => {
      if (row.kind !== 'page.life') throw new Error('Invalid page life feature');
      const { installClientPageLife } = await import('./clientForestPage');
      await installClientPageLife(ctx, row);
    } },
  'held.ranged-page': { phase: 'world', rank: 60, lifetime: 'entered', sections: ['held/finishes'],
    install: async (ctx, row) => {
      if (row.kind !== 'held.ranged-page') throw new Error('Invalid ranged page feature');
      const { prepareRangedPage } = await import('../loadout/rangedPage');
      await prepareRangedPage(ctx, await ctx.product.json(row.file));
    }, preparePlay: { rank: 10, install: async (ctx, row) => {
      if (row.kind !== 'held.ranged-page') throw new Error('Invalid ranged page feature');
      const { installEntryRangedPage } = await import('./clientQuestComposition');
      await installEntryRangedPage(ctx, row);
    } } },
  'quest.views': { phase: 'play', rank: -30, lifetime: 'entered', sections: ['world/scenes'], install: async (ctx, row) => {
    if (row.kind !== 'quest.views') throw new Error('Invalid quest views feature');
    const { installEntryQuestViews } = await import('./clientQuestComposition');
    await installEntryQuestViews(ctx, row);
  } },
  'view.program': { phase: 'play', rank: -20, lifetime: 'entered', sections: ['view/modules'], install: async (ctx, row) => {
    if (row.kind !== 'view.program') throw new Error('Invalid view program feature');
    const { installViewDraws, installViewProgram } = await import('./clientViewProgram');
    const live = (): void => { if (ctx.scope.disposed || ctx.scope.disposing) throw new Error('View program owner has ended'); };
    live(); const bytes = await ctx.product.file(row.module); live();
    await installViewDraws(ctx, row.rows); live();
    installViewProgram(ctx, row, bytes);
  } },
  'world.bind-sets': { phase: 'play', rank: -10, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'world.bind-sets') throw new Error('Invalid named-place binding feature');
    const { bindEnteredClientPlaceSets } = await import('./clientPlaceSets');
    await bindEnteredClientPlaceSets(ctx, row);
  } },
  'taming.entry': { phase: 'play', rank: 70, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'taming.entry') throw new Error('Invalid taming entry feature');
    const { installTamingEntry } = await import('./clientEntryBinds');
    installTamingEntry(ctx, row);
  } },
  'arena-room.entry': { phase: 'play', rank: 80, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'arena-room.entry') throw new Error('Invalid arena room entry feature');
    const { installArenaRoomEntry } = await import('./clientEntryBinds');
    installArenaRoomEntry(ctx, row);
  } },
  'elite.entry': { phase: 'play', rank: 100, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'elite.entry') throw new Error('Invalid elite entry feature');
    const { installClientEliteEntry } = await import('./clientEliteEntry');
    installClientEliteEntry(ctx, row);
  } },
  'quest.chapter-view': { phase: 'play', rank: 110, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'quest.chapter-view') throw new Error('Invalid chapter view feature');
    const { installEntryChapterView } = await import('./clientQuestComposition');
    await installEntryChapterView(ctx, row);
  } },
  'quest.continuation': { phase: 'play', rank: 0, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'quest.continuation') throw new Error('Invalid quest continuation feature');
    const { installQuestContinuationFile } = await import('../quest/continuation');
    await installQuestContinuationFile(ctx, row);
  } },
  'quest.world': { phase: 'prepare-play', rank: 15, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'quest.world') throw new Error('Invalid quest world feature');
    const { prepareQuestWorldEntry } = await import('./questWorld');
    await prepareQuestWorldEntry(ctx, row, row.ambient);
  } },
  'quest.reference': { phase: 'world', rank: 55, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'quest.reference') throw new Error('Invalid quest reference feature');
    const { installEntryQuestReference } = await import('./clientQuestComposition');
    installEntryQuestReference(ctx, row.id);
  } },
  'quest.composition': { phase: 'prepare-play', rank: 20, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'quest.composition') throw new Error('Invalid quest composition feature');
    const { installEntryQuestComposition } = await import('./clientQuestComposition');
    await installEntryQuestComposition(ctx, row);
  } },
  'quest.spawns': { phase: 'prepare-play', rank: 30, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'quest.spawns') throw new Error('Invalid quest spawns feature');
    const { installDeclaredQuestSpawns } = await import('../quest/chapterDirector');
    const { publishEntryOwner } = await import('../../../shared/game/shardfile/entryOwners');
    if (row.source !== undefined) v.parse(QuestRuntimeFileSchema,row.source);
    publishEntryOwner(ctx.scope, 'quest-spawns', row.id, await installDeclaredQuestSpawns(ctx, row));
  } },
  'held.claims.prepare': { phase: 'kit', phaseFor: row => row.kind === 'held.claims.prepare' && row.source !== undefined ? 'world-bindings' : 'kit', rank: -30, lifetime: 'entered', sections: ['held/arms'], install: async (ctx, row) => {
    if (row.kind !== 'held.claims.prepare') throw new Error('Invalid claims preparation feature');
    const { prepareHeldClaimsEntry } = await import('./heldClaimsEntry');
    await prepareHeldClaimsEntry(ctx, row.id, row.source);
  } },
  'held.claims.install': { phase: 'kit', rank: -10, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'held.claims.install') throw new Error('Invalid claims installation feature');
    const { installHeldClaimsEntry } = await import('./heldClaimsEntry');
    installHeldClaimsEntry(ctx, row.claims, row.preparation);
  } },
  'portal.ride': { phase: 'play', rank: -40, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'portal.ride') throw new Error('Invalid portal ride feature');
    const { installDeclaredPortalRide } = await import('./portalRideBinding');
    await installDeclaredPortalRide(ctx, row.rows);
  } },
  'world.paths': { phase: 'kit', rank: 0, lifetime: 'entered', sections: [], install: loadFeature(async () => (await import('./pagePreparation')).installClientPathRamps) },
  'riding.session': { phase: 'world', rank: 49, lifetime: 'entered', sections: [], install: loadFeature(async () => (await import('../riding/client')).installClientRiding) },
  'stealth.entry': { phase: 'prepare-play', rank: 0, lifetime: 'entered', sections: ['player/stealth'], install: async (ctx, row) => {
    if (row.kind !== 'stealth.entry') throw new Error('Invalid stealth entry feature');
    const { installClientStealthEntry } = await import('./clientStealthEntry');
    installClientStealthEntry(ctx, row);
  }, world: { rank: 0, when: () => true, install: loadFeature(async () => (await import('./clientStealthEntry')).prepareClientStealthEntry) } },
  // HOST-AUDIT HA20: the generic successor of `stealth.entry`, at its place (after native animals and equipment exist)
  'play.entry': { phase: 'prepare-play', rank: 0, lifetime: 'entered', sections: [], install: async (ctx, row) => {
    if (row.kind !== 'play.entry') throw new Error('Invalid play entry feature');
    const { installClientPlayEntry } = await import('./clientStealthEntry');
    installClientPlayEntry(ctx, row);
  } },
  'elite.construct': { phase: 'world', rank: 75, lifetime: 'entered', needsWorldLooks: false, sections: [], install: async (ctx, row) => {
    if (row.kind !== 'elite.construct') throw new Error('Invalid elite construction feature');
    const { installClientEliteConstruction } = await import('./clientEliteConstruction');
    await installClientEliteConstruction(ctx, row);
  } },
  'timed.encounters': { phase: 'world', rank: 80, lifetime: 'entered', needsWorldLooks: false, sections: [], install: async (ctx, row) => {
    if (row.kind !== 'timed.encounters') throw new Error('Invalid timed encounter feature');
    const { installClientTimedEncounters } = await import('./clientTimedEncounters');
    await installClientTimedEncounters(ctx, row);
  } },
  'practice.course': { phase: 'play', rank: 100, lifetime: 'entered', sections: [], install: loadFeature(async () => (await import('../practice/registration')).installPracticeCourse) },
  // HOST-AUDIT HA15: a shard that declares camps stands its bodies from them, but the page keeps its wildlife: a page's view
  // stands no pack, herd or mount (each is a row), and its crowds, foragers, wind and wet are what the riding, taming, elite
  // and stealth entries borrow (skipped, a camped page with riding stopped at "Wildlife feature is not
  // installed"). The bodies are the camps' either way; `animalsReady` loads their looks before `animalsBuilt` builds this.
  'population.wildlife': { phase: 'world', rank: 49, lifetime: 'entered', sections: [], install: loadFeature(async () => (await import('../population/wildlifeFeature')).installClientWildlife),
    play: { rank: 120, install: async (ctx, row) => {
      if (row.kind !== 'population.wildlife') throw new Error('Invalid wildlife publication');
      if (row.publish === undefined) return;
      const { clientWildlife } = await import('../../../shared/game/population/wildlifeOwner');
      const runtime = ctx.game.runtime;
      if (ctx.scope.disposed || ctx.scope.disposing || runtime === undefined || runtime.world === null || runtime.step === null || runtime.play === null) throw new Error('Wildlife publication requires its entered world and play owner');
      const wildlife = clientWildlife(ctx); if (wildlife === null) throw new Error('Wildlife has not been built');
      ctx.scope.expose(runtime.objects, row.publish, wildlife);
    } } },
  'world.water': {phase:'world',rank:42,lifetime:'entered',sections:[],install: loadFeature(async () => (await import('./clientWaterSurfaces')).installClientWaterSurfaces)},
  'world.baked': { phase: 'world', rank: 43, lifetime: 'resident', sections: [], install: loadFeature(async () => (await import('./bakedTiles')).installClientBakedTiles) },
  'audio.scene': {phase:'world',rank:48,lifetime:'entered',sections:[],install: loadFeature(async () => (await import('../audio/sceneDirector')).installClientAudioScene),play:{rank:30,install: loadFeature(async () => (await import('../audio/sceneDirector')).enterClientAudioScene)}},
  'look.painterly': {phase:'world',rank:10,lifetime:'entered',sections:[],install:(ctx,row)=>{
    if(row.kind!=='look.painterly')throw new Error('Invalid painterly feature');
    const world=ctx.game.runtime?.world;if(world===undefined||world===null)throw new Error('Painterly look requires its world');
    const apply=()=>{syncPainterlySun(world.sky);setPainterlyLook({shadeTint:new Color(...row.shadeTint),rimColor:new Color(...row.rimColor),wind:row.wind});};
    if(retainsRuntimeServices(ctx))installEnteredRuntimeService(ctx,apply);else apply();
    ctx.system({id:'client.painterly',phase:'update',after:['main.world'],before:['engine.creatures.update'],run:dt=>{updatePainterly(dt);painterlyUniforms.uPWind.value.set(wind.dirX,wind.dirZ,windUniforms.uWindStrength.value);}});
  }},
  'world.sets': {phase:'world',rank:47,lifetime:'entered',sections:[],install: loadFeature(async () => (await import('./clientPlaceSets')).installClientPlaceSets)},
  'strings.register': { phase: 'world', rank: 0, lifetime: 'entered', sections: ['ui/strings'], needsWorldLooks: false,
    install: ctx => {
      const rows = ctx.product.section('ui/strings');
      if (!retainsRuntimeServices(ctx)) { ctx.strings(rows); return; }
      installEnteredRuntimeService(ctx, scope => { ctx.app.levelRegistrations.strings(rows, scope); });
    } },
  'world.dressing': {phase:'world',rank:45,lifetime:'entered',sections:['world/scenes'],install:loadFeature(async()=>{
    const {SceneDressing}=await import('./sceneDressing');
    return dressingInstaller((ctx,input)=>SceneDressing.install(ctx,input));
  })},
  'world.scenes': { phase: 'world', rank: 20, lifetime: 'resident', sections: ['world/scenes'],
    install: loadFeature(async () => {
      const [{ installWorldScenes }, { noteTileBytes, residentTiles, followResidentTiles, folderTileRing, cameraCone }, { StreamingCamera }] = await Promise.all([import('./worldScenes'), import('./tileDriver'), import('./streamingView')]);
      return async (ctx, _row, resident) => {
        const value = await installWorldScenes(ctx, ctx.product.section('world/scenes'), resident);
        publishClientSceneHandles(ctx.product, resident, value);
        // LD4 / CO6: a scene's tiled parts (T3) draw nothing until a tile driver attaches their tiles. The world.assembly and
        // forest-page hosts drive their own scenes; a plan with neither left these hidden: its trees, decorative
        // isles and islet bodies drew no instances. Drive them here as those hosts do (spawn ring first, then the player).
        if (ctx.product.section('client/plan').features.some(row => row.kind === 'world.assembly' || row.kind === 'world.forest-page' || row.kind === 'world.scene-page')) return;
        const source = ctx.product.shardfile, world = ctx.game.runtime?.world;
        if (value.tiled().length === 0) return;
        if (world === undefined || world === null) throw new Error('Tiled world scenes require a world');
        noteTileBytes(resident, source.tiles); await residentTiles(resident, value.tiled(), source.spawn, source.entryways, folderTileRing(source));
        const camera = new StreamingCamera(ctx.root, () => world.game.camera);
        const follow = followResidentTiles(resident, () => world.player.position, () => cameraCone(world.game.camera), () => camera.read());
        if (follow !== null) ctx.system({ id: 'client.world.scene-tiles', phase: 'update', run: () => { follow(); } });
      };
    }) },
  // FORMAT-PRUNE FP49: a scene shard (no world/scenes) hangs its lights, draws-free, on the plan's root; looks are the scene's
  'light.emitters': { phase: 'world', rank: 30, lifetime: 'resident', needsWorldLooks: false, sections: [],
    install: loadFeature(async () => {
      const { installLightEmitters, sceneShardEmitterHandles } = await import('./lightEmitters');
      return async (ctx, row, resident) => {
        if (row.kind !== 'light.emitters') throw new Error('Invalid emitter feature');
        const handles = ctx.product.has('world/scenes') ? clientSceneHandles(ctx.product, resident) : sceneShardEmitterHandles(ctx.root, resident);
        await installLightEmitters(ctx, row.rows, handles, resident);
      };
    }) },
  'motion.channels': { phase: 'world', rank: 40, lifetime: 'entered', sections: ['world/scenes'],
    install: loadFeature(async () => {
      const { installSceneMotion } = await import('./sceneMotion');
      return (ctx, row, resident) => {
        if (row.kind !== 'motion.channels') throw new Error('Invalid scene motion feature');
        installSceneMotion(ctx, row.rows, clientSceneHandles(ctx.product, resident));
      };
    }) },
  // after quest.chapter-view: the finds borrow the quest it binds
  'bag.finds': {phase:'play',rank:120,lifetime:'entered',sections:[],install: loadFeature(async () => (await import('./clientFinds')).installClientFinds)},
  'held.cosmetics': {phase:'kit',rank:30,lifetime:'entered',sections:['held/finishes'],install: loadFeature(async () => (await import('./clientCosmeticFinishes')).installClientCosmeticFinishes)},
  'held.ranged-feel': {phase:'play',rank:30,lifetime:'entered',sections:[],install: loadFeature(async () => (await import('../weapons/heldEquipment')).installHeldRangedFeel)},
  'held.melee': { phase: 'kit', rank: 10, lifetime: 'entered', sections: ['look/painted'], install: loadFeature(async () => (await import('./clientHeldMelee')).installClientHeldMelee),
    play: { rank: 20, install: loadFeature(async () => (await import('./clientHeldMelee')).enterClientHeldMelee) } },
  'player.enter': { phase: 'world', rank: 50, lifetime: 'entered', sections: [], install: loadFeature(async () => (await import('./clientPlayerEnter')).installClientPlayerEnter),
    play: { rank: 25, install: loadFeature(async () => (await import('./clientPlayerEnter')).enterClientPlayer) } },
  'quest.page': { phase: 'play', rank: 10, lifetime: 'entered', sections: ['world/scenes', 'world/targets', 'look/painted'], install: loadFeature(async () => (await import('./clientQuestPage')).installClientQuestPage),
    play: { rank: 80, install: loadFeature(async () => (await import('./clientQuestPage')).finishClientQuestPage) },
    pageHomes: loadFeature<PageHomesRow>(async () => (await import('./clientPopulation')).installClientPopulation) },
  'boss.telegraph': { phase: 'play', rank: 75, lifetime: 'entered', sections: ['sim/runtime-plan', 'actors/strikes'], install: loadFeature(async () => (await import('./clientBossTelegraph')).installClientBossTelegraph) },
  'audio.cues': { phase: 'world', rank: 48, lifetime: 'entered', sections: ['world/scenes'],
    install: loadFeature(async () => {
      const { installClientCues } = await import('./clientCues');
      return (ctx, row) => { if (row.kind === 'audio.cues' && row.stage === 'world') installClientCues(ctx, row); };
    }),
    play: { rank: 30, install: loadFeature(async () => {
      const { installClientCues } = await import('./clientCues');
      return (ctx, row) => { if (row.kind === 'audio.cues' && row.stage !== 'world') installClientCues(ctx, row); };
    }) } },
  'fx.trail': { phase: 'play', rank: 90, lifetime: 'entered', sections: ['world/scenes'], install: loadFeature(async () => (await import('./clientTrails')).installClientTrails) },
  'debug.expose': { phase: 'play', phaseFor: row => row.kind === 'debug.expose' && row.source?.kind !== 'world-weather' && (row.objects !== undefined || row.source !== undefined) ? 'world-bindings' : 'play', rank: 100, lifetime: 'entered', sections: [], install: (ctx, row, resident) => {
    if (row.kind !== 'debug.expose' || ctx.scope.disposed || ctx.scope.disposing || ctx.game.runtime === undefined) throw new Error('Client debug feature requires its runtime');
    if (row.source !== undefined) {
      const source=row.source;
      if(source.kind==='dressing')return loadFeature(async()=>{
        const {SceneDressing}=await import('./sceneDressing');
        return context=>{context.debug.expose(row.name,SceneDressing.current(context));};
      })(ctx,row,resident);
      const value=source.kind==='runtime-object'?ctx.game.runtime.objects[source.id]:source.kind==='timed-riders'?declaredOwner(ctx.scope,'timed-encounters',source.owner).riders:source.kind==='arena-room'?declaredOwner(ctx.scope,'arena-room',source.owner):declaredOwner(ctx.scope,'world-weather',source.owner);
      if(value===undefined)throw new Error('Missing declared debug source');ctx.debug.expose(row.name,value);
    } else if (row.objects !== undefined) {
      const runtime = ctx.game.runtime, objects = runtime.objects;
      ctx.debug.expose(row.name, Object.defineProperties({}, Object.fromEntries(row.objects.map(key => [key, {enumerable: true, get: () => {
        if (ctx.game.runtime !== runtime || runtime.objects !== objects) throw new Error('Debug object owner changed'); return objects[key];
      }}]))));
    } else if (hasDeclaredClientPage(ctx.product.shardfile)) {
      const book = clientNativeBook(ctx); ctx.debug.expose(row.name, Object.assign(book, { stage: book.capture }));
    } else ctx.debug.expose(row.name, ctx.game.runtime);
  } },
};
/** HOST-AUDIT S52 (lane gaps-2): the runtime's objects as the engine's own harness handle (the fight harness and the
 *  probe read `ride` here), in place of a zone's `harness.shard.<level>` debug row. */
export function exposeHarnessObjects(ctx:ShardContext,runtime:NonNullable<ShardContext['game']['runtime']>):void{
  ctx.debug.expose('harness.objects',runtime.objects);
}
/** `world.dressing`: install the tier's dressing book. HOST-AUDIT S52 (lane gaps-2): the installed dressing is the engine's
 *  own `harness.dressing` handle (the fight harness reads its sites), in place of a zone's `dressing` debug row. */
export function dressingInstaller(install:(ctx:ShardContext,input:unknown)=>Promise<unknown>):(ctx:ShardContext)=>Promise<void>{
  return async(ctx)=>{
    const rows=ctx.product.section('world/scenes').dressing;if(rows===undefined)throw new Error('Dressing feature requires its scene rows');
    ctx.debug.expose('harness.dressing',await install(ctx,await ctx.product.json<unknown>(rows[TIER])));
  };
}
/** The installer of an admitted row's kind. */
function featureOf(kind: AdmittedFeatureRow['kind']): ClientFeature {
  return CLIENT_FEATURES[kind];
}
/** ONE-FORMAT OF29e8: the engine's own page population row. A quest page always binds its population from the declared
 *  files under the engine's system (FORMAT-PRUNE FP43: the format's `population.homes` kind is retired, no pin names it). */
export interface PageHomesRow {
  readonly kind: typeof PAGE_HOMES;
  readonly system: string;
  readonly held?: { readonly order: readonly string[]; readonly settle: string; readonly placements: readonly { readonly id: string; readonly fromY: number; readonly y: number }[] };
  readonly holds?: { readonly system: string; readonly rows: readonly { readonly home: number; readonly field: string; readonly until: string }[] };
  readonly groups: Readonly<Record<string, readonly string[]>>;
}
/** Retired format kinds, each refused by name in a plan that still names it. FORMAT-PRUNE FP43: a page's population.
 *  HOST-AUDIT HA9: the eased weather fields (a `world/weather` row's climate channel writes the field; no live head names
 *  the kind), refused here so the engine reads format 0.112 and the format delete alike. */
const RETIRED_KINDS = {
  'population.homes': "retired (FORMAT-PRUNE FP43): the engine stands a quest page's population from its declared files",
  'weather.fields': "deleted (HOST-AUDIT HA9): a world/weather row's climate channel writes the field",
} as const;
/** An admitted format row: every kind but the retired ones (the page population is the plan's `pageHomes`). FORMAT-PRUNE
 *  FP20: the species-program family's kinds are deleted from the format, so its parser refuses them. */
export type AdmittedFeatureRow = Exclude<ClientFeatureRow, { kind: keyof typeof RETIRED_KINDS }>;
function admittedRow(row: ClientFeatureRow): row is AdmittedFeatureRow { return !Object.hasOwn(RETIRED_KINDS, row.kind); }
export interface AdmittedClientPlan { readonly features: readonly AdmittedFeatureRow[]; readonly pageHomes?: PageHomesRow }
/** The page population's place among the play rows (after the boss it may keep, before the held boss) and its sections. */
const PAGE_HOMES_STEP = { phase: 'play', rank: 60, lifetime: 'entered', sections: ['sim/runtime-plan', 'sim/scripts'] } as const;

function stageCpuMicros(product: ShardFolder): number {
  const source = product.shardfile;
  return (source.runtime === null ? budgetTierLimits(source.budgets) : runtimeTierLimits(source)).cpuMicrosPerFrame;
}
/** ONE-FORMAT OF29e: the wildlife population's files, at the names its writer ships them. HOST-AUDIT HA3: they go once
 *  every pinned upload that ships them names its own `population.wildlife` plan row. */
/** The engine's own system for a page population no plan row names. */
export const HOMES_SYSTEM = 'engine.population.homes';
/** ONE-FORMAT OF29e4/OF29e8: a quest page binds its population from the declared files (`sim/runtime-plan`'s homes and the
 *  product's declared spawns) under the engine's system, as OF29e1 stands the server's family. FORMAT-PRUNE FP43: a plan
 *  naming the retired format row is refused, not converted. */
export function pageHomes(features: readonly ClientFeatureRow[]): AdmittedClientPlan {
  const rows: AdmittedFeatureRow[] = [];
  for (const row of features) {
    if (!admittedRow(row)) throw new Error(`client/plan names ${row.kind}, ${RETIRED_KINDS[row.kind as keyof typeof RETIRED_KINDS]}`);
    rows.push(row);
  }
  return features.some(row => row.kind === 'quest.page') ? { features: rows, pageHomes: { kind: PAGE_HOMES, system: HOMES_SYSTEM, groups: {} } } : { features: rows };
}
/** HOST-AUDIT HA14 (S30, S68): the held cosmetic finishes and the ranged feel install from their rows (`held/finishes`
 *  `cosmetics`, a weapon row's `equipment.rangedFeel`); a plan that still names the deprecated kinds keeps them. Each
 *  installs at its own phase and rank, so where the row sits in the plan does not move it. */
function withHeldRows(features: readonly ClientFeatureRow[], product: ShardFolder): readonly ClientFeatureRow[] {
  const named = (kind: string): boolean => features.some(row => row.kind === kind);
  const cosmetics = !named('held.cosmetics') && product.has('held/finishes') && product.section('held/finishes').cosmetics !== undefined;
  const feel = !named('held.ranged-feel') && product.shardfile.items.rows.some(row => row.kind === 'weapon' && row.equipment?.rangedFeel !== undefined);
  return cosmetics || feel ? [...features, ...cosmetics ? [{ kind: 'held.cosmetics' } as const] : [], ...feel ? [{ kind: 'held.ranged-feel' } as const] : []] : features;
}
/** HOST-AUDIT HA13 (G1): mover rows that name their drawn owner (`world/movers` `view`, format 0.112) install as the
 *  movers feature with no `world.movers` plan row: every mover names one, in row order, under the shard's own system id.
 *  Read loosely: the engine still pins format 0.111, whose mover rows have no `view`. */
function withMoverViews(features: readonly ClientFeatureRow[], product: ShardFolder): readonly ClientFeatureRow[] {
  if (!product.has('world/movers')) return features;
  const movers = product.section('world/movers').movers;
  const views = movers.map(row => (row as { readonly view?: { readonly kind: 'object' | 'chain'; readonly owner: string } }).view);
  if (views.every(view => view === undefined)) return features;
  if (features.some(row => row.kind === 'world.movers')) throw new Error('Mover views and a movers plan row both bind the movers');
  const bindings: { readonly id: string; readonly kind: 'object' | 'chain'; readonly owner: string }[] = [];
  movers.forEach((row, i) => { const view = views[i]; if (view === undefined) throw new Error('Mover views require every mover to name its owner'); bindings.push({ id: row.id, ...view }); });
  return [...features, { kind: 'world.movers', system: `shard.${product.slug}.movers`, bindings }];
}
/** HOST-AUDIT HA17: a species mount's page session rides as the `riding.session` row its file stood for, under its owner,
 *  and publishes its taming as the `taming.entry` row did. */
export function withMountSession(features: readonly ClientFeatureRow[], shard: Pick<ShardFolder['shardfile'], 'rows'>): readonly ClientFeatureRow[] {
  const at = mountSessionOf(shard); if (at === null) return features;
  if (features.some(row => row.kind === 'riding.session')) throw new Error('A mount session and a riding session row both ride');
  const { owner, taming } = at.session;
  const riding: ClientFeatureRow = { kind: 'riding.session', file: MOUNT_SESSION_FILE, ...owner === undefined ? {} : { owner } };
  if (owner === undefined || taming.publish === undefined) return [...features, riding];
  return [...features, riding, { kind: 'taming.entry', riding: owner, publish: taming.publish, ...taming.object === undefined ? {} : { object: taming.object } }];
}
/** HOST-AUDIT HA15 (lane ha15-5): the camps' page herd (`actors/creatures` `herd`, format 0.119) stands as the wildlife
 *  row it was: its rows, its crowd body, its frame and the object it publishes. A plan may not name both. */
export function withPageHerd(features: readonly ClientFeatureRow[], shard: Pick<ShardFolder['shardfile'], 'creatures'>): readonly ClientFeatureRow[] {
  const herd = shard.creatures.herd; if (herd === undefined) return features;
  if (features.some(row => row.kind === 'population.wildlife')) throw new Error('A page herd and a wildlife row both stand the page population');
  return [...features, { kind: 'population.wildlife', ...structuredClone(herd) }];
}
/** Validate the whole plan and all required sections before the first feature can mutate the page. */
export function admitClientPlan(input: unknown, product: ShardFolder): AdmittedClientPlan {
  try {
    const read = readClientPlan(product.shardfile, input), plan = pageHomes(withSceneBaked(withSetBindings(withSceneDressing(withMoverViews(withStylePainterly(withHeldRows(withMountSession(withPageHerd(withTablePages(withStandPages(read.features, product.shardfile.encounters), product.has('quests/quests') ? product.section('quests/quests') : undefined), product.shardfile), product.shardfile), product), product.shardfile.look.style?.lighting), product), product as unknown as Parameters<typeof withSceneDressing>[1])), product));
    const limit = stageCpuMicros(product);
    // A row is the smallest host installer we can pace between drawn frames.
    for (const row of plan.features) {
      const nodes = jsonDataNodes(row);
      if (nodes === undefined || nodes > limit) throw new Error(`Owned stage ${row.kind} exceeds its tier limit of ${limit} operations`);
    }
    savedRecordsRow(plan.features); // HA21: one saved-record row, state.records or state.adventure
    if (plan.features.some(row => row.kind === 'stealth.entry') && plan.features.some(row => row.kind === 'play.entry')) throw new Error('A stealth entry and a play entry both enter the ride');
    if(plan.features.some(row=>row.kind==='held.claims.install')&&plan.features.some(row=>row.kind==='held.melee'||row.kind==='held.ranged-page'))throw new Error('Held claims require their sole native equipment builder');
    for (const row of plan.features) if (row.kind === 'world.assembly') preflightWorldAssembly(product, row);
    const prepare = plan.features.find(row => row.kind === 'held.claims.prepare'), install = plan.features.find(row => row.kind === 'held.claims.install');
    if(install?.preparation==='world'){
      if(prepare!==undefined&&(prepare.source===undefined||prepare.id!==install.claims))throw new Error('World-prepared held claims cannot repeat kit preparation');
    } else if((prepare!==undefined||install!==undefined)&&(prepare===undefined||install===undefined||prepare.id!==install.claims))throw new Error('Held claims require one matching preparation and installation');
    if(install!==undefined&&install.preparation!=='world')heldArmsOf(product); // HA14 (ha14-3): the section, or the arms' declared primary
    // HOST-AUDIT HA14: declared `items.arms` stand in for the slots file a port may still name (readHeldSlots reads them first)
    if(prepare?.source!==undefined&&(install?.preparation!=='world'||(!product.hasFile(prepare.source.slots)&&product.shardfile.items.arms===undefined)||!product.hasFile(prepare.source.library)))throw new Error('Held slot preparation requires its declared world sources');
    for (const row of plan.features) if (row.kind === 'world.bind-sets') {
      if (!plan.features.some(feature => feature.kind === 'world.sets')) throw new Error('Named-place binding requires its declared sets');
      if (row.quest !== undefined && !plan.features.some(feature => feature.kind === 'quest.composition' && feature.id === row.quest)) throw new Error('Named-place binding requires its declared quest');
    }
    const sections = new Map(outputDescriptor(product.shardfile)?.sections);
    for (const name of ['world/scenes', 'sim/runtime-plan', 'sim/scripts', 'look/painted'] as const)
      if (product.has(name)) sections.set(name, product.section(name));
    sections.set('client/plan', read); // the format's rules read its own rows
    const errors = clientOwnershipRules(product.shardfile, sections); if (errors.length > 0) throw new Error(errors.join('; '));
    // FORMAT-PRUNE FP49: a scene shard (no world/scenes) hangs its emitters on the plan root instead (sceneShardEmitterHandles)
    if (plan.features.some(row => row.kind === 'light.emitters') && product.has('world/scenes') && !plan.features.some(row => row.kind === 'world.scenes')) throw new Error('Emitters require the scene feature');
    if (plan.features.some(row => row.kind === 'motion.channels') && !plan.features.some(row => row.kind === 'world.scenes')) throw new Error('Motion requires the scene feature');
    if(plan.features.some(row=>row.kind==='held.cosmetics')&&product.section('held/finishes').cosmetics===undefined)throw new Error('Cosmetic feature requires declared finishes');
    if(plan.features.some(row=>row.kind==='held.ranged-feel')&&!product.shardfile.items.rows.some(row=>row.kind==='weapon'&&row.equipment?.rangedFeel!==undefined))throw new Error('Ranged feel requires admitted equipment feedback rows');
    for (const row of plan.features) if (row.kind === 'world.baked') for (const baked of row.rows) {
      const files = [baked.glb, ...baked.lightmaps.flatMap(map => [map.source.phone, map.source.desktop]), ...(baked.instances === null ? [] : [baked.instances.table, baked.instances.protos, baked.instances.plan.phone.source, baked.instances.plan.desktop.source])];
      const looks = [baked.look, ...Object.values(baked.instances?.looks ?? {}).map(slot => slot.look)];
      if (files.some(file => 'file' in file && !product.hasFile(file.file)) || looks.some(look => product.shardfile.look.materials[look] === undefined)) throw new Error('Baked tiles require their admitted files and look');
    }
    for(const row of plan.features)if(row.kind==='world.water')for(const water of row.rows){
      if(product.shardfile.look.materials[water.surface.look]===undefined)throw new Error('Water requires its declared look');
      if('geometry' in water){if(!product.hasFile(water.geometry)||water.surface.floor!==undefined)throw new Error('Water requires declared geometry and look without floor textures');continue;}
      // O7: a drawn row's files are admitted product files or immutable assets; its floor, dry rects and foam fit its surface
      const draw=water.draw,files=[draw.grid.phone,draw.grid.desktop,...(draw.floor===undefined?[]:[draw.floor])];
      if(files.some(file=>'file' in file&&!product.hasFile(file.file)))throw new Error('Water requires its admitted draw files');
      if((water.surface.floor===undefined)!==(draw.floor===undefined)||(draw.foam.length>0&&draw.floor===undefined))throw new Error('Water floor and foam require a floored surface and its baked floor');
      if(draw.dry.length>(water.surface.dry?.slots??0))throw new Error('Water clips more dry rectangles than its surface has slots');
    }
    for (const row of plan.features) if (row.kind === 'view.program' && !product.hasFile(row.module)) throw new Error('View program requires its admitted module');
    for (const row of plan.features) if (row.kind === 'quest.views' && !product.hasFile(row.file)) throw new Error('Quest views require their admitted data file');
    for (const row of plan.features) if (row.kind === 'world.ambient-life' && !product.hasFile(row.file)) throw new Error('Ambient life requires its admitted data file');
    for (const row of plan.features) if (row.kind === 'held.ranged-page' && !product.hasFile(row.file)) throw new Error('Ranged page requires its admitted data file');
    // G571: a forest page, its cave, weather and life name admitted files; a cave's spots and the life name a declared ranged page
    for (const row of plan.features) {
      if ((row.kind === 'world.forest-page' || row.kind === 'world.scene-page' || row.kind === 'weather.forest' || row.kind === 'page.life') && !product.hasFile(row.file)) throw new Error('Forest page features require their admitted data files');
      const shell = row.kind === 'world.forest-page' ? row.cave : row.kind === 'world.scene-page' ? row.interior : undefined;
      if (shell !== undefined && !product.hasFile(shell.file)) throw new Error('Forest page cave requires its admitted data file');
      const ranged = row.kind === 'page.life' ? row.ranged : shell?.spots?.ranged;
      if (ranged !== undefined && !plan.features.some(feature => feature.kind === 'held.ranged-page')) throw new Error('Forest page ambience requires a ranged page');
    }
    for (const row of plan.features) if ((row.kind === 'state.adventure' || row.kind === 'world.meadow' || row.kind === 'world.grass-field') && !product.hasFile(row.file)) throw new Error('World services require their admitted data files');
    for (const row of plan.features) if (row.kind === 'riding.session' && (row.file !== MOUNT_SESSION_FILE && !product.hasFile(row.file) || !plan.features.some(feature => feature.kind === 'population.wildlife'))) throw new Error('Riding requires its admitted session file and wildlife feature');
    for (const row of plan.features) if (row.kind === 'population.wildlife' && [row.file, row.crowd.json, row.crowd.binary].some(file => !product.hasFile(file))) throw new Error('Wildlife requires its admitted population and crowd files');
    if (plan.features.some(row => row.kind === 'audio.scene')) {
      const { scene, sceneFile, sampledScene } = product.shardfile.audio;
      if (sampledScene !== undefined) {
        const hasPoints = Object.values(sampledScene.points).every(row => product.hasFile(typeof row === 'string' ? row : row.file));
        if (!hasPoints) throw new Error('Sampled audio scene requires its declared placement files');
      } else if (scene === undefined && (sceneFile === undefined || !product.hasFile(sceneFile))) {
        throw new Error('Audio scene requires its declared profile');
      }
    }
    if(plan.features.some(row=>row.kind==='world.dressing')){const rows=product.section('world/scenes').dressing;if(rows===undefined||!product.hasFile(rows.phone)||!product.hasFile(rows.desktop))throw new Error('Dressing requires both declared tier files');}
    for(const row of plan.features)if(row.kind==='bag.finds'&&(!product.hasFile(row.file)||!product.shardfile.quests.quests.some(quest=>quest.id===row.quest)))throw new Error('Finds require their admitted file and quest');
    for (const row of plan.features) {
      if (row.kind === 'quest.chapter-view' && (row.table === undefined ? row.chapterView === undefined || row.story === undefined || !product.hasFile(row.chapterView) || !product.hasFile(row.story) : !product.has('quests/quests'))) throw new Error('Chapter view requires its admitted content and story files');
      // HOST-AUDIT HA19 (lane dw-quests, 0.118): a page entry names its file or the quest table's `pages` row
      if (row.kind === 'quest.continuation' && !pageEntryAdmitted(product, row)) throw new Error('Quest continuation requires its admitted data file');
      if ((row.kind === 'quest.world' && !pageEntryAdmitted(product, row)) || (row.kind === 'held.ranged-page' && !product.hasFile(row.file))) throw new Error('Entry preparation requires its admitted data file');
      // HOST-AUDIT HA19 (0.117): a composition names its file or the quest table's `pages` row
      if (row.kind === 'quest.composition' && (row.file === undefined ? row.table === undefined || !product.has('quests/quests') : row.table !== undefined || !product.hasFile(row.file))) throw new Error('Entry preparation requires its admitted data file');
      if (row.kind === 'quest.composition') {
        if (row.figures !== undefined && questFigureList(row.figures).some(file => !product.hasFile(file))) throw new Error('Quest figures require their admitted data and catalogues');
        if (row.reference !== undefined && !plan.features.some(feature => feature.kind === 'quest.reference' && feature.id === row.reference)) throw new Error('Quest composition requires its declared reference');
      }
      if (row.kind === 'quest.reference' && !plan.features.some(feature => feature.kind === 'quest.composition' && feature.reference === row.id)) throw new Error('Quest reference requires its declared composition');
      if (row.kind === 'quest.spawns') {
        // HOST-AUDIT HA19 (0.117): a spawn row names the quest table's row (`spawn`) or the runtime file, never both
        if ((row.source === undefined) === (row.spawn === undefined)) throw new Error('Quest spawns name one of a table spawn and a runtime file');
        if (row.spawn !== undefined) tableQuestSpawn(product.section('quests/quests'), row.spawn);
        else if (row.source !== undefined && !product.hasFile(v.parse(QuestRuntimeFileSchema,row.source))) throw new Error('Quest spawns require their admitted runtime file');
        if (!plan.features.some(owner => owner.kind === 'quest.composition' && owner.id === row.quest && owner.equipment?.animals === row.animals && owner.equipment.sounds === row.sounds)) throw new Error('Quest spawns require their declared composition owners');
      }
      // HOST-AUDIT HA20: a senses shard keeps `stealth.entry` (night, riding, a shot's landing) with no `player/stealth`
      const required = row.kind === 'stealth.entry' && product.has('actors/senses') ? [] : row.kind === 'world.updates' && (!row.rows.some(update => update.kind === 'toon-look') || toonLookOf(product.shardfile.look) !== undefined) ? [] : row.kind === 'held.claims.prepare' && row.source !== undefined ? [] : row.kind === 'content.catalogue' && !(row.finishes || row.effects.includes('finishes')) ? [] : featureOf(row.kind).sections;
      for (const name of required) {
        if (!product.has(name)) throw new Error(`Missing feature section ${name}`);
        product.section(name); // A listed stream section is not an admitted boot dependency.
      }
    }
    if (plan.pageHomes !== undefined) for (const name of PAGE_HOMES_STEP.sections) {
      if (!product.has(name)) throw new Error(`Missing feature section ${name}`);
      product.section(name);
    }
    checkClientPlanModules(read);
    // ONE-FORMAT OF38c: held arms with no `combat.targets` list aim by their owners' and creatures' own declarations
    const listless = plan.features.some(row => row.kind === 'held.claims.install') && !plan.features.some(row => row.kind === 'combat.targets');
    const owners = plan.features.map(row => ({ kind: row.kind, owner: 'owner' in row && typeof row.owner === 'string' ? row.owner : undefined,
      equipment: 'equipment' in row && typeof row.equipment === 'string' ? row.equipment : undefined }));
    const owned = listless ? ownedCombatTargets(owners, product.shardfile.rows.species, plan.features.some(row => row.kind === 'population.wildlife')) : null;
    if (owned === null) return plan;
    const targets = readClientPlan(product.shardfile, { version: 1, features: [{ kind: 'combat.targets', rows: owned.rows, bindings: owned.bindings }] }).features;
    return { ...plan, features: [...plan.features, ...pageHomes(targets).features] };
  } catch (error) { throw new FolderError(product.slug, 'client/plan', 'schema', error instanceof Error ? error.message : 'Invalid client plan'); }
}
const folderPlans = new WeakMap<ShardFolder, AdmittedClientPlan>();
/** Capture one fully checked, detached immutable plan for this admitted product.
 * Runtime phases share this authority; arbitrary inputs still use admitClientPlan.
 * A replacement product owns a fresh admission even when its slug is unchanged. */
export function admittedFolderClientPlan(product: ShardFolder): AdmittedClientPlan {
  const known = folderPlans.get(product);
  if (known !== undefined) return known;
  const admitted = Object.freeze(admitClientPlan(product.section('client/plan'), product));
  folderPlans.set(product, admitted);
  return admitted;
}
/** One install step of a phase: a format row's or the engine's page population (OF29e8). */
interface Step { readonly row: AdmittedFeatureRow | PageHomesRow; readonly rank: number; readonly looks: boolean; readonly run: () => Promise<void> | void }
// Open arenas bind before rooms, independent of the product's feature order.
const phaseKey=(row:AdmittedFeatureRow|PageHomesRow):string=>row.kind==='debug.expose'?row.name:row.kind==='arena-room.entry'?`${row.kind}:${row.equipment===undefined?1:0}:${row.owner}`:row.kind;
/** Run a platform-ordered phase with bounded frame-budget pauses. Resident scene construction is cached by its host. */
export async function installClientPhase(ctx: ShardContext, plan: AdmittedClientPlan, phase: ClientPhase, resident: Scope, lifetime?: 'resident' | 'entered'): Promise<void> {
  if(lifetime!=='resident'&&(phase==='world'||phase==='kit'))await prepareClientReturnModules(ctx);
  const step = (row: AdmittedFeatureRow, rank: number, install: ClientFeature['install']): Step =>
    ({ row, rank, looks: featureOf(row.kind).needsWorldLooks !== false, run: () => install(ctx, row, resident) });
  const rows: Step[] = plan.features.flatMap(row => {
    const feature = featureOf(row.kind);
    if (lifetime !== undefined && feature.lifetime !== lifetime) return [];
    return [...((feature.phaseFor?.(row) ?? feature.phase) === phase ? [step(row, feature.rankFor?.(row) ?? feature.rank, feature.install)] : []),
      ...(phase === 'world' && feature.world?.when(row) === true ? [step(row, feature.world.rank, feature.world.install)] : []),
      ...(phase === 'play' && feature.play !== undefined ? [step(row, feature.play.rank, feature.play.install)] : []),
      ...(phase === 'prepare-play' && feature.preparePlay !== undefined && (feature.preparePlay.when?.(row) ?? true) ? [step(row, feature.preparePlay.rank, feature.preparePlay.install)] : [])];
  });
  // OF29e8: the engine's page population row runs at its own place among the play rows
  const homes = plan.pageHomes, installHomes = CLIENT_FEATURES['quest.page'].pageHomes;
  if (homes !== undefined && installHomes !== undefined && phase === PAGE_HOMES_STEP.phase && (lifetime === undefined || lifetime === PAGE_HOMES_STEP.lifetime))
    rows.push({ row: homes, rank: PAGE_HOMES_STEP.rank, looks: true, run: () => installHomes(ctx, homes, resident) });
  rows.sort((a, b) => a.rank - b.rank || phaseKey(a.row).localeCompare(phaseKey(b.row)));
  // HOST-AUDIT HA20: the senses' crouch (and its touch disc) stand on the entered scope, before the plan's play rows: a page,
  // a regional entry and a data cell's stay each get their product's own, and it leaves with them
  if (phase === 'prepare-play' && lifetime !== 'resident' && ctx.product.has('actors/senses')) installSensesView(ctx, ctx.product.section('actors/senses'));
  const live = (): void => {
    if (ctx.scope.disposed || ctx.scope.disposing || resident.disposed || resident.disposing) throw new Error('Client feature owner is disposed');
  };
  // The platform's look phase precedes every entered world step, including
  // native runtimes whose data client intentionally skips presentation. A
  // metadata-only phase leaves look construction to its original native owner.
  if (phase === 'world' && lifetime !== 'resident' && rows.some(row => row.looks)) {
    live();
    const missing = Object.keys(ctx.product.shardfile.look.materials).filter(id => !hasLentLook(id));
    if (missing.length > 0) await timeClientPreparation(ctx.product.slug, 'world.looks', async () => {
      lendLooks(ctx.scope, await runtimeLookMaterials(ctx, ctx.product.shardfile, true, missing));
    });
  }
  if (rows.length === 0) return;
  const stageBudgetMs = stageCpuMicros(ctx.product) / 1_000;
  for (const { row, run } of rows) {
    live();
    await timeClientPreparation(ctx.product.slug, `${phase}.${row.kind}`, run);
    // A completed install may already have yielded through reads/decodes.
    // Pause at the owner’s tier within the shared frame budget.
    const pause = constructionCheckpoint(ctx.scope, stageBudgetMs);
    if (pause !== undefined) await pause;
    live();
  }
}
