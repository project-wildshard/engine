import type { StandHostRow } from '../../../shared/game/shardfile/encounterStands';
import { pageStateOf } from '../../../shared/game/shardfile/runtimeState';
import { campedShard, declaresCamps } from '../../../shared/game/shardfile/creatureCamps';
import { rangedLoadout } from '../../../shared/game/shardfile/heldItems';
import { prepareCaptain, type CaptainKnock, type NativeCaptain } from '../boss/captainNative';
import { prepareWindElite, type NativeWindElite } from '../boss/windEliteNative';
import { strikeFromData } from '@wildshard/engine/ai/strikeRows';
import { StrikeRunner } from '@wildshard/engine/ai/strikes';
import { NativeEliteRoster, nativeEliteBindings, type NativeEliteBindings } from '../elites/eliteRoster';
import { productEliteBrains } from '../elites/eliteBrain';
import type { NativeEliteKernelLoans } from '../elites/eliteKernels';
import type { SimHost } from '@wildshard/engine/sim';
import { DayCycle, type DayCycleClock } from '@wildshard/engine/world/dayCycle';
import { declaredWaterBody } from '@wildshard/engine/world/water/declared';
import { waveHeight } from '@wildshard/engine/world/waves';
import { parseAchievementCounterData } from '@wildshard/format/achievementCounters';
import { parseChapterDirector } from '@wildshard/format/chapterDirector';
import { parseBarterEconomy } from '@wildshard/format/lootEconomy';
import type { NativeAssemblyFeature as PlanFeature, NativeAssemblyPlan, NativeEliteConditions } from '@wildshard/format/nativeAssembly';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { RuntimeEncounter } from './runtimeCreatures';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { parseNativeQuestComposition } from '@wildshard/format/nativeQuestComposition';
import { QuestRuntimeDocumentSchema } from '@wildshard/format/questRuntime';
import { TOON_DAY_PRESET } from '@wildshard/format/toonLook';
import { toonLookRow } from '../../../shared/game/looks/toonLookSource';
import { toonSkyDay } from '../../../shared/game/looks/daySkyInput';
import { parseWeatherProgram } from '@wildshard/format/weatherProgram';
import { parse } from 'valibot';
import { groundBrainLoan, installGroundBrainRow } from '../boss/groundBrain';
import { bookGroundBossModes } from '../boss/native';
import { questSpotPlaces } from '../quest/questSpots';
import { EliteCore, memoryElitePersistence, type EliteCoreRule, type EliteCoreScript } from '../../../shared/game/elites/eliteSystem';
import { installNativeHeldAmmunition } from '../loadout/nativeAmmunition';
import { prepareHeldArms } from '../weapons/nativeHeld';
import { prepareOpenArenaHost, type OpenArenaRuntime } from '../boss/openArenaNative';
import { preparePatrol } from '../boss/patrolNative';
import { prepareSlots } from '../boss/slotsNative';
import type { Wind } from '@wildshard/engine/world/worldWind';
import { dayClock } from '../../../shared/game/looks/dayClock';
import { keyedSkyDaySpec } from '../../../shared/game/looks/keyedSkyClock';
import { namedDirectorFile, readDirectorDocument, readDirectorOutputs } from '../../../shared/game/shard/director';
import { installNativeItems, otherCombatFrame } from '../weapons/nativeItems';
import { addBakedPieces, bindNativeLoadout, weaponRow } from '../shard/simulation';
import { installHostPortalRide, type PortalRideRows } from '../../../shared/game/shardfile/portalRide';
import { installPopulationEnvironment } from '../population/environment';
import { installNativeCollision } from '../population/nativeBake';
import { NativeWildEnvironment } from '../population/nativeManager';
import type { brainHuntTrampleLaw, HuntTrampleLaw } from '../population/huntTrample';
import { standingEnvironmentLaw, type brainEnvironmentLaw, type EnvironmentLaw } from '../population/environmentBrain';
import { ReturnProgram } from '../../../shared/game/population/returnProgram';
import { installPopulationRoster } from '../population/roster';
import { declaredBossProgram, declaredRosterPopulation } from '../population/declaredNative';
import { declaredBodySchedule, useNativeHuntBands } from '../ai/brain';
import { parseNativePopulationRows } from '@wildshard/format/populationRoster';
import { NativeBossBindingSchema, parseRoamingEncounter } from '@wildshard/format/bossEncounter';
import { installNativeSpawnScript, readSpawnScript } from '../population/spawnScript';
import { ownContractCatalogue } from '../../../shared/game/quest/contracts';
import { tableDeaths, tableInteractions, tableInteractionsRead, tableLeadWalk, tableReadings, tableStepRules, tableStepDecision } from '../../../shared/game/quest/tableRuntime';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import { installNativeEliteFeature, readEliteFeature } from '../quest/eliteFeature';
import { eliteDrops } from '../quest/eliteDrops';
import { installQuestKillSteps } from '../quest/killSteps';
import { declaredQuestBodies } from '../quest/declaredQuestBodies';
import { installNativeChapterDirector } from '../quest/nativeChapter';
import { tableServer, tableServerChapter, withServerParts, type QuestTableOwnRow } from '../../../shared/game/quest/tableServer';
import { installNativeQuestComposition, readNativeQuestSpots, type NativeQuestCompositionInput } from '../quest/nativeComposition';
import { readNativeQuestSecret } from '../quest/nativeSecret';
import { installNativeBootRoster, installNativePopulationHunt, type NativePopulationBootRows } from '../riding/nativePopulation';
import { installNativeTaming, type NativeTamingRows } from '../riding/nativeTaming';
import { retireNativeStealth } from '../stealth/nativeStealth';
import { arenaEntryBrain, installArenaEntry, prepareArenaBody } from '../boss/arenaRoomEntry';
import { readEncounterPoses, readTamingPoses } from '../population/encounterBook';
import { parseGrappleProfile } from '@wildshard/format/grapple';
import { tagOf } from '@wildshard/engine/physics/surface';
import { installWeatherContinuation, type NativeWeatherWorld } from '../weather/continuation';
import { nativeWeatherBundle, type WeatherReactions } from '../weather/reactions';
import { nativeDecisionAuthority, nativeDecisions } from './borrowedDecisions';
import { installNativeGroupRows } from './groupRuntime';
import { need, readAssemblyInput, type AssemblyPrepared, type NativeAssemblyContext } from './nativeAssemblyInput';
import { installCombatMotion } from './nativeRuntimeLoans';
import { registerInstalled } from './installedSides';
import { hostWaterClock } from './declaredClimate';
import { scenePages } from '../../../shared/game/shardfile/scenePages';
import { outputDescriptor } from '../../../shared/game/shardfile/outputDescriptor';
/** HOST-AUDIT HA19 (lane deletes-22): a host row as the assembly stands it: the native plan's, or one of the quest table's
 *  own (the chapter and the kill steps, which format 0.120 no longer names). */
// HOST-AUDIT HA18 (lane enc-home, D32): the fight hosts a `combat/encounters` row's stand stands
export type NativeAssemblyFeature = PlanFeature | QuestTableOwnRow | StandHostRow;
/** The native plan's own rows: a plan file holds only these. */
export function isPlanFeature(row: NativeAssemblyFeature): row is PlanFeature { return row.host !== 'quest.chapter' && row.host !== 'quest.kill-steps'; }
/** A native plan as the assembly stands it: its rows may include the quest table's own. */
export type StandingPlan = Omit<NativeAssemblyPlan, 'features'> & { features: NativeAssemblyFeature[] };

/** HOST-AUDIT HA12/HA13 (HD39): the placed pieces the shard's pages leave out of the one collider set, as the page leaves them. */
function uncollidedPieces(product: ShardFolder): ReadonlySet<string> {
  const pages = scenePages(outputDescriptor(product.shardfile)?.sections.get('world/pages'));
  if (!pages.declared || !product.has('world/scenes')) return new Set();
  return pages.uncollidedPieces(product.section('world/scenes').steps);
}

/** What one install's hosts hand each other, in the plan's order. A later host reads what an earlier one left. */
export interface AssemblyRun<C extends NativeAssemblyContext> {
  readonly host: SimHost; readonly context: C; input: { readonly ledger: { readonly fact: (name: string, actorId: string) => void } } | null;
  day: DayCycleClock | null; boss?: Pick<ReturnType<typeof installGroundBrainRow>, 'locked'>; quest?: ReturnType<typeof installNativeQuestComposition>;
  ammunition?: ReturnType<typeof installNativeHeldAmmunition>; elites?: ReturnType<typeof installNativeEliteFeature>;
  bindings?: NativeEliteBindings; roster?: ReturnType<typeof installNativeBootRoster>;
  weather?: { readonly wind: Wind; readonly storm: WeatherReactions }; finishPatrol?: () => void; arena?: OpenArenaRuntime;
  wild?: NativeWildEnvironment; groups?: ReturnType<typeof installNativeGroupRows>; nativeElites?: NativeEliteRoster; eliteCore?: ReturnType<typeof nativeEliteCore>; creatures?: ReturnType<typeof installNativePopulationHunt>; taming?: ReturnType<typeof installNativeTaming>;
  /** OF22c1: the declared encounters by their spawn, once the declared creature host stands (after every host). */
  declared?: ReadonlyMap<string, RuntimeEncounter>;
}
type Step<C extends NativeAssemblyContext> = (run: AssemblyRun<C>) => void;
const combatOf = <C extends NativeAssemblyContext>(run: AssemblyRun<C>) => need(run.context.combat, 'Native assembly requires its combat frame');
const dayOf = <C extends NativeAssemblyContext>(run: AssemblyRun<C>): DayCycleClock => need(run.day, 'Native assembly host requires a day clock before it');
const bootOf = <C extends NativeAssemblyContext>(at: AssemblyPrepared<C>) => need(at.boot, 'Native assembly host requires boot rows') as NativePopulationBootRows & {
  riding: NativeTamingRows['programs'] & { riding: unknown }; rest: NativeTamingRows['rest']; mountable?: readonly string[] };
const fieldOf = <C extends NativeAssemblyContext>(at: AssemblyPrepared<C>) => need(at.field, 'Native assembly host requires its field');
function installSweptMelee<C extends NativeAssemblyContext>(run: AssemblyRun<C>, items: readonly unknown[], policy: unknown): void {
  installNativeItems(run.host, combatOf(run), { kind: 'swept', items, policy }); registerInstalled(run.host, 'heldArms'); registerInstalled(run.host, 'loadout');
}
/**
 * ONE-FORMAT OF22d2: a native plan that names no `item.swept` host stands its swept melee from the shard's `held/melee`
 * section (the same policy the host read from a server file), before any host, so a quest host that lends its sword finds it.
 * HOST-AUDIT HA14: `combat/items` `swept` (format 0.92) holds the same policy and wins over the section.
 */
export function prepareSectionMelee<C extends NativeAssemblyContext>(product: ShardFolder, hosts: readonly string[]): ((run: AssemblyRun<C>) => void) | null {
  const declared = sweptMeleePolicy(product);
  if (hosts.includes('item.swept') || declared === undefined) return null;
  const items = product.shardfile.items.rows;
  return run => { installSweptMelee(run, items, declared); };
}
/** HOST-AUDIT HA14: the swept melee policy a shard declares: its `combat/items` `swept`, else its `held/melee` section. */
export function sweptMeleePolicy(product: ShardFolder): unknown {
  return product.shardfile.items.swept ?? (product.has('held/melee') ? product.section('held/melee') : undefined);
}

/** The held hosts whose families (format `primitiveOfHost`: `held.melee`, `held.ranged`) a section now stands. */
export const HELD_HOSTS: ReadonlySet<string> = new Set(['item.swept', 'held.arms', 'item.ranged', 'loadout', 'combat.motion', 'ammunition']);
/** The engine's sprint speed (`walkingSpeed`), the motion a held ranged kit scales its spread and sway against. */
export const SPRINT_SPEED = 7.2;
interface RangedRow { readonly id: string; readonly ranged?: unknown; readonly profile?: { readonly family: string; readonly action?: string } }
/** A ranged weapon's install kind, from its admitted profile: a bow draws, a lever rifle cycles, any other firearm bolts. */
export function rangedKind(row: RangedRow): 'bolt' | 'cycle' | 'bow' {
  const profile = need(row.profile, `Missing ranged profile for ${row.id}`);
  return profile.family === 'bow' ? 'bow' : profile.action === 'lever' ? 'cycle' : 'bolt';
}
/**
 * ONE-FORMAT OF38d: a native plan that names no held host stands the `held.ranged` family from its sections, before any
 * host, in the order the hosts it replaces stood: the equip route (`combat/items` loadout), combat motion, each
 * `combat/items` weapon that carries `ranged` (in row order), then the `held/loadout` pouch, refilled with its fallback
 * on respawn. A plan that still names a held host keeps it, so a product built before the move boots unchanged.
 */
export function prepareSectionRanged<C extends NativeAssemblyContext>(product: ShardFolder, hosts: readonly string[]): ((run: AssemblyRun<C>) => void) | null {
  const shard = product.shardfile, weapons = (shard.items.rows as readonly RangedRow[]).filter(row => row.ranged !== undefined);
  if (weapons.length === 0 || hosts.some(name => HELD_HOSTS.has(name))) return null;
  const kits = weapons.map(row => ({ kind: rangedKind(row), policy: row.ranged, profile: need(row.profile, `Missing ranged profile for ${row.id}`) }));
  const native = shard.items.loadout.native, melee = sweptMeleePolicy(product) !== undefined;
  const held = rangedLoadout(product);
  return run => {
    const combat = combatOf(run);
    // the swept kit (OF22d2) owns the equip route when the shard also declares a swept melee
    if (native !== undefined && !melee) bindLoadout(run, native);
    installCombatMotion(run.host, run.context, SPRINT_SPEED);
    for (const { kind, policy, profile } of kits) {
      if (kind === 'bow') installNativeItems(run.host, combat, { kind, policy, profile });
      else if (kind === 'cycle') installNativeItems(run.host, combat, { kind, policy, profile });
      else installNativeItems(run.host, combat, { kind, policy, profile });
    }
    registerInstalled(run.host, 'heldRanged');
    if (held === undefined) return;
    const ammunition = installNativeHeldAmmunition(run.host, held, shard.items);
    run.host.onStep('held.ammunition', () => { ammunition.update(); }, undefined, 'afterBodies');
    run.host.events.on('player.respawned', ({ player }) => { if (player !== undefined) ammunition.refillFor(player, held.pouch.fallback); }, run.host.scope);
    run.ammunition = ammunition;
  };
}
type NativeLoadout = NonNullable<Shardfile['items']['loadout']['native']>;
function bindLoadout<C extends NativeAssemblyContext>(run: AssemblyRun<C>, policy: NativeLoadout): void {
  const combat = combatOf(run), input = need(policy.input, 'Missing native equipment input policy');
  registerInstalled(run.host, 'loadout');
  bindNativeLoadout(run.host, policy, { flags: run.host.flags, frame: combat,
    locked: () => run.boss?.locked() === true || run.quest?.riding() === true || run.quest?.talking() === true,
    others: { frame: player => otherCombatFrame(combat, player.id), locked: () => run.boss?.locked() === true },
    step: { id: input.step, phase: input.phase, pick: (player, first) => {
      if (!first) return otherCombatFrame(combat, player.id).scripts.get(input.command) ?? null;
      const taken = run.quest?.takePickup() === true ? 1 : null; return combat.scripts.get(input.command) ?? taken;
    } } });
}


async function prepareQuest<C extends NativeAssemblyContext>(row: Extract<PlanFeature, { host: 'quest.composition' }>, at: AssemblyPrepared<C>): Promise<Step<C>> {
  const { product } = at, shard = product.shardfile, read = <T>(input: Parameters<typeof readAssemblyInput>[1]): Promise<T> => readAssemblyInput<T>(product, input);
  const counters = parseAchievementCounterData(await read(row.counters)), content = row.document === undefined ? undefined : parse(QuestRuntimeDocumentSchema, await read(row.document));
  // HOST-AUDIT HA19 (0.116): `placed` spots are the quest table's rows at their `world/tags` points
  const spots = row.placed === true ? questSpotPlaces(await read<Parameters<typeof questSpotPlaces>[0]>(row.spots), await read({ section: 'world/tags' }))
    : await read<NativeQuestCompositionInput['spots']>(row.spots), contracts = row.contracts === undefined ? undefined : await read<NonNullable<NativeQuestCompositionInput['contracts']>>(row.contracts);
  // HOST-AUDIT HA19 (0.117): a read of the quest table is its `interactions` row, admitted by the kit's words
  const table = row.table === undefined ? need(content, 'Native quest needs a table').table : tableInteractionsRead(row.table)
    ? tableInteractions(await read(row.table)) as NativeQuestCompositionInput['table'] : await read<NativeQuestCompositionInput['table']>(row.table);
  // HOST-AUDIT HA19 (0.117): the runtime parts, each its quest table row where the row reads one
  const stepRows = row.steps === undefined ? undefined : await read(row.steps), steps = stepRows === undefined ? content?.steps : tableStepRules(stepRows);
  // HOST-AUDIT HA19 (lane quest-wasm, 0.118): a step rules row with the zone's decision asks the zone's program
  const stepDecision = stepRows === undefined ? undefined : tableStepDecision(stepRows);
  const deaths = row.deaths === undefined ? content?.deaths : tableDeaths(await read(row.deaths));
  const readings = row.readings === undefined ? content?.readings : tableReadings(await read(row.readings));
  const lead = row.lead === undefined ? content?.lead : tableLeadWalk(await read(row.lead));
  // HOST-AUDIT HA22: `director` is `true` (the default director) or the file it names
  // HOST-AUDIT HA19 (lane quest-wasm-2, 0.118): the server owners' rows from the quest table's `servers` row, when it has one
  const named: unknown = row.director, section = row.steps === undefined ? undefined : await read<unknown>({ section: 'quests/quests' }), server = tableServer(section);
  const serverChapter = server?.director === true ? tableServerChapter(section, await readDirectorOutputs(product, namedDirectorFile(named === true || typeof named === 'string' ? named : true))) : undefined;
  const rows = parseNativeQuestComposition(withServerParts(await read(row.rows), server, serverChapter));
  const director = named === true || typeof named === 'string' ? await readDirectorDocument(product, undefined, namedDirectorFile(named)) : undefined;
  const feats = counters.feats.filter(feat => feat.kind === undefined);
  const native = row.nativeFeats !== true ? counters : parseAchievementCounterData({ ...counters, feats, write: 'each',
    flags: feats.map(feat => counters.flags.find(flag => flag.id === feat.id) ?? { id: feat.id, method: 'count', value: { constant: 0 } }) });
  const props = row.props === undefined ? undefined : await read<unknown>(row.props);
  const trades = row.barter === true ? parseBarterEconomy(need(shard.rows.loot[0], 'Missing barter row').economy).exchange : undefined;
  const secret = content === undefined && row.steps === undefined ? undefined : readNativeQuestSecret(product);
  return run => { registerInstalled(run.host, 'questComposition'); run.quest = installNativeQuestComposition(run.host, { source: shard, table, rows, spots: row.readSpots === true ? readNativeQuestSpots(spots) : spots, counters: native,
    ...(steps === undefined ? {} : { steps }), ...(stepDecision === undefined ? {} : { stepDecision }), ...(deaths === undefined ? {} : { deaths }), ...(readings === undefined ? {} : { readings }), ...(lead === undefined ? {} : { lead }),
    ...(contracts === undefined ? {} : { contracts: ownContractCatalogue(contracts, run.host.scope) }), ...(trades === undefined ? {} : { trades }), ...(director === undefined ? {} : { director }),
    ...(props === undefined ? {} : { props }), ...(secret === undefined ? {} : { secret }), ...(row.restoring === true ? { restoring: run.context.restoring } : {}) }); };
}
/** The elite core a riding world binds: each rule's word, read through its programme from the clock and the storm. */
export function nativeEliteCore(host: SimHost, conditions: NativeEliteConditions, program: Pick<ReturnProgram, 'project'>, day: { readonly dayPhase: string }, env: Pick<NativeWildEnvironment, 'storm'>): EliteCore<EliteCoreScript<AnimalSim>> {
  const drops = eliteDrops<EliteCoreScript<AnimalSim>>(host);
  const core = new EliteCore<EliteCoreScript<AnimalSim>>({ players: host.players, condition: (rule: EliteCoreRule) => {
    const code = need(conditions.rules[rule], 'Missing elite rule');
    return program.project('eliteRule', { rule: code.rule, phase: code.phase ? conditions.phases[day.dayPhase] ?? 0 : 0, storm: code.storm ? (env.storm ? conditions.storm.storm : conditions.storm.calm) : 0 })['accept'] === 1;
  } }, drops.hooks, host.level.id, memoryElitePersistence(host.level.id, pageStateOf(host, '.elites')));
  drops.bind(core);
  return core;
}
/** HOST-AUDIT HA17 (lane ha17-9): the elite roster's reads and settings, the plan's `elites` (format 0.119; the deleted
 *  `riding.elites` row's four fields). */
export type PlannedElites = NonNullable<NativeAssemblyPlan['elites']>;
async function prepareRidingElites<C extends NativeAssemblyContext>(row: PlannedElites, at: AssemblyPrepared<C>): Promise<Step<C>> {
  const rows = await readAssemblyInput(at.product, row.rows), [swipe, pounce, bite] = await readAssemblyInput<readonly Parameters<typeof strikeFromData>[0][]>(at.product, row.strikes);
  return run => {
    const strikes = [swipe, pounce, bite].map(strike => strikeFromData(need(strike, 'Missing elite strikes')));
    const { host } = run, clock = dayOf(run), env = need(run.wild, 'Native elites need their environment'), boot = bootOf(at);
    const core = nativeEliteCore(host, row.conditions, ReturnProgram.native(host, boot.admission), clock, env);
    const elites = new NativeEliteRoster(rows, { host, core, bindings: need(run.bindings, 'Native elites need their bindings'), groups: need(run.groups, 'Native elites need their groups'),
      kernel: { contacts: new StrikeRunner(), strikes, terrain: need(at.samplers, 'Native elites need terrain samplers'), environment: env, ledges: at.bake['ledges'] as NativeEliteKernelLoans['ledges'],
        // HA18 (lane elites-2): an elite its product names a brain for runs by it
        eliteBrains: productEliteBrains(at.product) } });
    elites.bindProjected(row.projected, ReturnProgram.native(host, boot.admission), core); elites.install(); run.nativeElites = elites; run.eliteCore = core;
  };
}
/** The roster's readiness, once the fights and taming stand: it binds the population and the bond, and starts the roster
 *  (a restored room keeps its saved state). The plan's `elites`' step, where the deleted `riding.elites-ready` stood. */
function standEliteReadiness<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>): Step<C> {
  return run => {
    const elites = need(run.nativeElites, 'Native elites are not installed');
    elites.bindPopulation(need(run.creatures, 'Native elites need their population')); elites.bindBond(need(run.taming, 'Native elites need their taming')); if (!run.context.restoring) elites.initialize();
    at.ports.observeBindings?.(run.host, need(run.bindings, 'Native elites need their bindings'));
  };
}
/** HOST-AUDIT HA17 (lane ha17-9): a native world whose plan names its `elites` (format 0.119) stands the roster where the
 *  `riding.elites` host stood and its readiness where `riding.elites-ready` stood, from the same four fields. */
export async function prepareDeclaredElites<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>): Promise<{ readonly roster: Step<C>; readonly ready: Step<C> } | null> {
  const declared = at.plan.elites;
  if (declared === undefined) return null;
  return { roster: await prepareRidingElites(declared, at), ready: standEliteReadiness(at) };
}
/** HOST-AUDIT D steps: hosts a generic row replaced, each with its refusal. The engine drops a deleted host's installer
 *  first and refuses the name at load; the format deletes the literal at the pin that follows. */
/** HOST-AUDIT HA17 (lane ha15-6): the roster's row is the engine's own, placed when the boot rows carry `roster`; the
 *  format names no such row (its delete), so it is typed here and installed by `prepareAssemblyFeature` by name. */
export const ROSTER_ROW = { host: 'riding.roster' } as unknown as NativeAssemblyFeature;
export function isRosterRow(row: { readonly host: string }): boolean { return row.host === 'riding.roster'; }
export const DELETED_HOSTS = {
  'quest.body-scripts': 'deleted (HOST-AUDIT HA19): shard-bound body scripts stand from `sim/bodies` and `sim/scripts` alone',
  'riding.mounted': 'deleted (HOST-AUDIT HA17): a species row\'s `mount` rides, the declared mount',
  'riding.hunt': 'deleted (HOST-AUDIT HA17): the plan\'s `hunt` stands the population, its trample the plan\'s brain',
  'riding.trample': 'deleted (HOST-AUDIT HA17): the player\'s trail stands from the page\'s painted grass trail rows',
  'riding.environment': 'deleted (HOST-AUDIT HA17): the plan\'s `environment` brain answers the wind and the grass the senses see',
  'riding.groups': 'deleted (HOST-AUDIT HA17): the plan\'s `groups` runner stands the native group rows',
  'riding.elites': 'deleted (HOST-AUDIT HA17): the plan\'s `elites` stands the roster from the same rows, strikes and conditions',
  'riding.elites-ready': 'deleted (HOST-AUDIT HA17): the plan\'s `elites` stands the roster\'s readiness after the fights and taming',
} as const;
/** Whether a feature names a deleted host. A plain test, not a type guard: format 0.113 dropped both literals, so a
 *  guard would narrow to `never`. */
export function deletedHost(row: NativeAssemblyFeature): boolean { return Object.hasOwn(DELETED_HOSTS, row.host); }
/** A row with the deleted hosts (and the engine's own roster) out of its `host`: format 0.120 still names them, some in
 *  a union with live ones; 0.121 names none, and its rows stand as they are. */
type LiveRow<T> = T extends { readonly host: infer H } ? [Extract<H, keyof typeof DELETED_HOSTS | 'riding.roster'>] extends [never] ? T
  : Omit<T, 'host'> & { readonly host: Exclude<H, keyof typeof DELETED_HOSTS | 'riding.roster'> } : T;
/** `row` as a live row, once `deletedHost` and `isRosterRow` have turned it away. */
function liveRow<T extends { readonly host: string }>(row: T): LiveRow<T> { return row as never; }
/** HOST-AUDIT HA17 (lane ha17-5): the environment stands with its law (the host row's, the plan's brain's, or a lent one,
 *  environmentBrain.ts) over the field's grass, its senses the boot's admission. */
function standEnvironment<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>, law: (run: AssemblyRun<C>) => EnvironmentLaw): Step<C> {
  return run => { const { grass } = fieldOf(at); run.wild = new NativeWildEnvironment(grass.field, grass.trample, standingEnvironmentLaw(() => law(run)), ReturnProgram.native(run.host, bootOf(at).admission)); };
}
/** HOST-AUDIT HA17 (lane ha17-5): a native world stands its environment from the plan's brain (format 0.118 `environment`,
 *  a program row the zone's module answers), where the deleted host stood. The brain's law comes from nativeAssembly.ts,
 *  which always loads it: a plan-top step is shared, no host's root. */
export async function prepareDeclaredEnvironment<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>, brain: typeof brainEnvironmentLaw): Promise<Step<C> | null> {
  const declared = at.plan.environment;
  if (declared === undefined) return null;
  const program: unknown = await readAssemblyInput(at.product, declared);
  return standEnvironment(at, run => brain(ReturnProgram.native(run.host, program)));
}
/** HOST-AUDIT HA17 (lane ha17-6): the native groups stand from their rows over the world's grid and environment. */
function standGroups<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>, input: unknown): Step<C> {
  return run => { run.groups = installNativeGroupRows(run.host, input, need(at.grid, 'Native groups need their grid'), need(run.wild, 'Native groups need their environment')); };
}
/** HOST-AUDIT HA17 (lane ha17-6): a native world stands its groups from the plan's runner (format 0.118 `groups`, the
 *  native group rows), where the deleted `riding.groups` host stood. */
export async function prepareDeclaredGroups<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>, read: NativeAssemblyPlan['groups']): Promise<Step<C> | null> {
  if (read === undefined) return null;
  return standGroups(at, await readAssemblyInput(at.product, read));
}
type HuntConfig = Parameters<typeof installNativePopulationHunt>[1]['config'];
/** HOST-AUDIT HA17 (lane ha17-8): the hunt stands over the roster's bodies from its config, its bodies' trample by the
 *  plan's brain. */
function standHunt<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>, config: HuntConfig, trample: (run: AssemblyRun<C>) => HuntTrampleLaw): Step<C> {
  const shard = at.product.shardfile;
  return run => { const roster = need(run.roster, 'Native hunt needs its roster'); run.creatures = installNativePopulationHunt(run.host, { boot: bootOf(at), elites: need(run.bindings, 'Native hunt needs its bindings'), bodies: roster.bodies, herds: roster.herds, nav: at.nav, stream: roster.stream, wildStream: roster.wildStream,
    bake: (at.bake as unknown) as Parameters<typeof installNativePopulationHunt>[1]['bake'], spawnY: shard.spawn.y, config, field: fieldOf(at), ...(at.ports.pastureCues === undefined ? {} : { pastureCues: at.ports.pastureCues }), ...(run.context.snapshot === undefined ? {} : { snapshot: run.context.snapshot }),
    trample: () => trample(run) }); };
}
/** HOST-AUDIT HA17 (lane ha17-8): a native world stands its hunt from the plan's `hunt` (format 0.118), where the deleted
 *  `riding.hunt` host stood: its config, and the program row whose module answers the trample (huntTrample.ts). The
 *  trample law comes from nativeAssembly.ts, as the environment brain's does. */
export async function prepareDeclaredHunt<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>, brain: typeof brainHuntTrampleLaw): Promise<Step<C> | null> {
  const declared = at.plan.hunt;
  if (declared === undefined) return null;
  const config = await readAssemblyInput<HuntConfig>(at.product, declared.config), program: unknown = await readAssemblyInput(at.product, declared.trample);
  return standHunt(at, config, run => brain(ReturnProgram.native(run.host, program)));
}
/** Read one feature's rows now, and return the synchronous step that installs its host. */
export async function prepareAssemblyFeature<C extends NativeAssemblyContext>(planRow: NativeAssemblyFeature, at: AssemblyPrepared<C>): Promise<Step<C>> {
  const { product, assets, plan, nav } = at, shard = product.shardfile, bake: unknown = at.bake;
  if (deletedHost(planRow)) { const host = (planRow as { readonly host: string }).host; throw new Error(`A native world names ${host}, ${DELETED_HOSTS[host as keyof typeof DELETED_HOSTS]}`); }
  // HA17: the format half of the delete (0.121) names no deleted host; 0.120 still does, so the type drops them (and the
  // engine's own roster row, stood below)
  const row = liveRow(planRow);
  // HOST-AUDIT HA17 (lane ha15-6): the engine's own roster row (nativeAssembly.ts ROSTER_ROW); the format names none
  if (isRosterRow(row)) return run => {
      const field = fieldOf(at); run.bindings = nativeEliteBindings();
      run.roster = installNativeBootRoster(run.host, { boot: bootOf(at), bake: bake as Parameters<typeof installNativeBootRoster>[1]['bake'], spawnY: shard.spawn.y, clock: { phase: dayOf(run).dayPhase, storm: false }, elites: run.bindings, field, declared: at.declaredRoster });
  };
  switch (row.host) {
    case 'boss.arena': {
      const input = await readAssemblyInput<unknown>(product, { file: row.file }), spec = await prepareArenaBody(product, row.body);
      const poses = at.ports.room === true ? await readEncounterPoses(product, [row.body.kind]) : undefined, brain = arenaEntryBrain(product, input);
      return run => { if (run.context.room === true) { installArenaEntry(run.host, input, row, { spec, ...(poses === undefined ? {} : { poses }), brain,
        grantItem: at.ports.grantItem(run.context), snapshot: run.context.snapshot }); registerInstalled(run.host, 'arenaRoom'); } };
    }
    case 'held.arms': {
      const arms = await prepareHeldArms(product, { ...row, weather: await readAssemblyInput<unknown>(product, row.weather) });
      return run => { if (run.context.room === true) { installCombatMotion(run.host, run.context, row.speed); const tick = at.ports.heldTick(run.context);
        arms(run.host, { combat: combatOf(run), room: true, tick });
        // SS3: the held arms own the room's equip swap, the server half of the page's catalogue kit
        registerInstalled(run.host, 'heldArms'); registerInstalled(run.host, 'loadout');
        // HOST-AUDIT HA29, HA20: a room saved before the senses port restores whole; only the old stealth seats retire
        if (run.context.snapshot !== undefined) retireNativeStealth(run.host, run.context.snapshot, product); } };
    }
    case 'encounter.patrol': {
      if (at.ports.room !== true) return () => undefined;
      const external = await readAssemblyInput<readonly unknown[]>(product, row.external), patrol = await preparePatrol(product, { ...row, external }), slots = await prepareSlots(product, row);
      // HOST-AUDIT HA17 (lane ha17-9): the roster's rows, the plan's `elites` or the row's
      const elites = at.plan.elites;
      const roster = elites === undefined ? undefined : await readAssemblyInput<{ readonly kernels: readonly { readonly knockdown: CaptainKnock }[] }>(product, elites.rows), kernels = roster?.kernels ?? [];
      const [kernel] = kernels, ride = elites === undefined || kernel === undefined ? null : await prepareCaptain(product, external, row, kernel.knockdown), fly = kernel === undefined ? null : prepareWindElite(product, kernel.knockdown, roster);
      return run => {
        let captain: NativeCaptain | null = null, windElite: NativeWindElite | null = null;
        const finish = patrol.begin(run.host, { eliteDamage: (_host, actor, request) => captain?.scale(actor, request.point) ?? run.arena?.eliteDamage(actor, request) ?? 1, beforePatrol: (host, dt) => { slots?.advance(host, dt); captain?.advance(dt); windElite?.advance(dt); }, afterPatrol: (_host, dt) => { run.arena?.advance(dt); } });
        run.finishPatrol = () => {
          delete run.finishPatrol;
          finish();
          if (slots !== null) { slots.install(run.host, need(run.bindings, 'Slots need their bindings'), run.context.restoring); registerInstalled(run.host, 'slots'); registerInstalled(run.host, 'poseViews'); }
          if (ride !== null && elites !== undefined) { captain = ride(run.host, decisions => nativeEliteCore(run.host, elites.conditions, decisions, dayOf(run), need(run.wild, 'A captain needs his environment')), `${row.step}.captain`); if (captain.lair.record !== undefined) need(run.eliteCore, 'A captain needs the world\'s lairs').share(captain.lair.id, captain.lair.record); }
          if (fly !== null && elites !== undefined) {
            const env = need(run.wild, 'A wind elite needs its environment'), world = need(run.eliteCore, 'A wind elite needs the world\'s lairs');
            windElite = fly(run.host, need(run.bindings, 'A wind elite needs its bindings'), () => nativeEliteCore(run.host, elites.conditions, ReturnProgram.native(run.host, bootOf(at).admission), dayOf(run), env), `${row.step}.wind`, () => env.wind);
            if (windElite.lair.record !== undefined) world.share(windElite.lair.id, windElite.lair.record);
            registerInstalled(run.host, 'windElite');
          }
        };
      };
    }
    case 'boss.open-arena': {
      if (at.ports.room !== true) return () => undefined;
      const bind = await prepareOpenArenaHost(product, row);
      return run => {
        const { host, context } = run, arena = bind(host); run.arena = arena;
        arena.observeWeather(need(run.weather, 'An open arena needs its weather')); arena.cover(); need(run.finishPatrol, 'An open arena needs its patrol')();
        arena.install({ presentation: need(at.ports.arena, 'An open arena needs its presentation'), commands: at.ports.heldTick(context).commands, ledger: at.ports.ledger(context), restoring: context.restoring, grantItem: at.ports.grantItem(context) });
        registerInstalled(host, 'poseViews');
      };
    }
    case 'grapple': {
      const profile = parseGrappleProfile(await readAssemblyInput<unknown>(product, row.profile)), hooks = await readAssemblyInput<readonly { readonly x: number; readonly y: number; readonly z: number }[]>(product, row.hooks);
      const mode = shard.modes?.grapple?.find(entry => entry.id === row.mode);
      if (mode === undefined) throw new Error(`Grapple row names no mode ${row.mode}`);
      const { installGrapple } = await import('../grapple/native'); // HA5: the tool loads only for a zone that declares it
      return run => {
        const { context } = run, guard = context.restoring ? [] : run.host.physics.world.colliders.getAll().filter(collider => tagOf(collider)?.owner === row.guard).map(collider => collider.handle);
        installGrapple(run.host, at.ports.grappleTick(context), profile, mode, hooks, guard, row.rise === true);
      };
    }
    case 'riding.taming': {
      // HOST-AUDIT HA17: the tamed kinds' joints are the look book's (readTamingPoses); `sim/taming-poses` is deleted
      const input = await readAssemblyInput<{ readonly kinds?: readonly string[] }>(product, row.rows), poseProgram = await readAssemblyInput(product, row.pose);
      const poses = await readTamingPoses(product, input.kinds ?? []);
      return run => { const boot = bootOf(at); run.taming = installNativeTaming(run.host, { commands: at.ports.tamingCommands(run.context) }, { ...input, programs: boot.riding, rest: boot.rest, poses, poseProgram } as NativeTamingRows); };
    }
    // HOST-AUDIT HA15: the decisions read the bodies the sim stands, a camp's included (a shard of rows keeps its own)
    case 'decisions': return run => { nativeDecisionAuthority(declaresCamps(shard) ? campedShard(shard) : shard, assets, run.host); };
    case 'commands': return run => { run.input = at.ports.bindCommands(run.context, run.host); };
    case 'collision': {
      const collision = need(plan.collision, 'Native collision needs its settings'); need(plan.bake, 'Native collision needs its bake');
      // GC36 (J322, no walls): an older bake still holds its page's chunk-edge walls (`edge`); no world stands them, as a cell held near
      // its player never did (`nativeBake.ts`).
      const uncollided = uncollidedPieces(product);
      return run => { registerInstalled(run.host, 'collision'); if (row.skipOnRestore !== true || !run.context.restoring) installNativeCollision(run.host, at.bake, { ...collision, omit: [...(collision as { omit?: readonly string[] }).omit ?? [], 'edge'], uncollided } as Parameters<typeof installNativeCollision>[2]); };
    }
    case 'collision.pieces': { const pieces = await readAssemblyInput<unknown>(product, row.rows); return run => { registerInstalled(run.host, 'collision'); if (!run.context.restoring) addBakedPieces(run.host.physics, pieces); }; }
    case 'portal.ride': {
      const ride = await readAssemblyInput<PortalRideRows>(product, row.rows);
      return run => { installHostPortalRide(run.host, row.step, shard, ride, at.ports.ledger(run.context).fact); registerInstalled(run.host, 'portalRide'); };
    }
    case 'day.keyed-sky': { const spec = keyedSkyDaySpec(product.section('look/keyed-sky')); return run => { run.day = run.host.useDayClock(new DayCycle(spec)); }; }
    case 'day.toon': {
      const style = toonSkyDay(toonLookRow(product).sky, shard.rows.days[0]).day; // HA6: the row's day when the look names none
      return run => { const clock = new DayCycle({ ...dayClock(TOON_DAY_PRESET, style, row.phases).spec, start: row.start }); clock.cycle = row.cycle; run.day = run.host.useDayClock(clock); };
    }
    case 'day.declared': { const clock = await readAssemblyInput<ConstructorParameters<typeof DayCycle>[0]>(product, row.clock); return run => { run.day = run.host.useDayClock(new DayCycle(clock)); }; }
    case 'water.sea': {
      const body = structuredClone(need(shard.water.find(water => water.id === row.id && water.kind === 'sea'), 'Native assembly requires its admitted sea'));
      // HOST-AUDIT HA10: the sea's own swell when it declares one (else the lagoon's, as this host always rode), its level driven
      return run => { const sea = declaredWaterBody(body, hostWaterClock(run.host, shard.rows)), swell = sea.swellAt; run.host.useWater({ surfaceAt: sea.restAt, bob: (x: number, z: number) => swell === undefined ? waveHeight(x, z, run.host.clock.now) : swell(x, z, run.host.clock.now) }); };
    }
    case 'water.field': return run => { run.host.useWater({ surfaceAt: fieldOf(at).queries.surfaceAt }); };
    case 'combat.motion': return run => { installCombatMotion(run.host, run.context, row.speed); };
    case 'weather.program': { const weather = parseWeatherProgram(await readAssemblyInput(product, row.program)); return run => { installWeatherContinuation(run.host, weather, dayOf(run), undefined, combatOf(run)); }; }
    case 'weather.native': {
      const program = nativeWeatherBundle(await readAssemblyInput(product, row.program), await readAssemblyInput(product, row.shelters)), input = await readAssemblyInput(product, row.rows);
      return run => { const weather = installWeatherContinuation(run.host, { program, rows: input, clock: dayOf(run), env: need(run.wild, 'Native weather needs its environment'), bake: bake as NativeWeatherWorld['bake'] }); run.weather = weather; at.ports.observeWeather?.(run.host, weather); };
    }
    case 'item.ranged': {
      const weapon = weaponRow(shard, row.weapon), policy = need(weapon.ranged, 'Missing native ranged policy'), profile = need(weapon.profile, 'Missing native ranged profile');
      return run => {
        const combat = combatOf(run);
        if (row.kind === 'bolt') installNativeItems(run.host, combat, { kind: 'bolt', policy, profile });
        else if (row.kind === 'cycle') installNativeItems(run.host, combat, { kind: 'cycle', policy, profile });
        else installNativeItems(run.host, combat, { kind: 'bow', policy, profile });
        registerInstalled(run.host, 'heldRanged');
      };
    }
    case 'item.swept': { const policy = await readAssemblyInput(product, row.policy); return run => { installSweptMelee(run, shard.items.rows, policy); }; }
    case 'loadout': {
      const policy = need(shard.items.loadout.native, 'Missing native loadout');
      need(policy.input, 'Missing native equipment input policy');
      return run => { bindLoadout(run, policy); };
    }
    case 'ammunition': {
      const held = need(rangedLoadout(product), 'Missing ranged loadout');
      return run => { const ammunition = installNativeHeldAmmunition(run.host, held, shard.items); run.host.onStep(row.step, () => { ammunition.update(); }, undefined, 'afterBodies'); run.host.events.on('player.respawned', ({player}) => { if(player!==undefined)ammunition.refillFor(player,row.refill); }, run.host.scope); run.ammunition = ammunition; };
    }
    case 'boss.ground': {
      const encounter = await readAssemblyInput<{ profile: unknown; kind?: unknown }>(product, row.encounter);
      // OF30: the boss's decision and body ride its binding, its strikes `actors/strikes` (FP20: no species programme)
      const program = declaredBossProgram(shard.rows, parseRoamingEncounter(encounter, encounter.profile).kind, parse(NativeBossBindingSchema, row.binding),
        product.has('actors/strikes') ? product.section('actors/strikes') : []);
      // HOST-AUDIT HA15: a camp's bodies are its spawn group, so a fight finds camp bodies as it finds rows
      // HA18 (0.115): the fight's King's encounter row carries its brain, which keeps the law (the old ground host is gone)
      const declared = campedShard(shard).creatures.spawns, roaming = parseRoamingEncounter(encounter, encounter.profile), brain = groundBrainLoan(product, roaming, declared);
      if (brain === undefined) throw new Error(`Ground fight ${roaming.steps.fight} has no brain: its King's encounter row names none (format 0.115)`);
      return run => {
        const binding = parse(NativeBossBindingSchema, row.binding), grantItem = at.ports.grantItem(run.context);
        run.boss = installGroundBrainRow(run.host, roaming, binding, program, brain, { declared, decisions: nativeDecisions(run.host), grantItem });
        bookGroundBossModes(run.host, roaming.steps.fight, roaming.profile.fight.decision.modes);
      };
    }
    case 'population.environment': { if (declaresCamps(shard)) return () => undefined; const input = await readAssemblyInput(product, row.rows); return run => { installPopulationEnvironment(run.host, need(at.grid, 'Population environment needs its grid'), input); }; }
    case 'population.roster': {
      // HOST-AUDIT HA15: a shard that declares camps stands its creatures from them; its named population files stop
      const input = await readAssemblyInput<{ step: string }>(product, row.rows);
      // HOST-AUDIT HA15: a shard of camps stands no roster bodies; only its body scheduler stays, so bodies keep their clocks
      // HOST-AUDIT HA15: a declared `creatures.schedule` is the scheduler (installRuntimeCreatures stands it); the roster's is not
      if (declaresCamps(shard)) { const bands = declaredBodySchedule(shard.creatures) === undefined ? declaredRosterPopulation(shard.rows, shard.creatures, parseNativePopulationRows(input)).hunt?.bands ?? null : null; return run => { if (bands !== null) useNativeHuntBands(run.host, bands, body => !('hidden' in body) || body.hidden !== true); }; }
      // OF30: a roster runs its own named declared species and hunt (FP20: no species programme)
      const population = declaredRosterPopulation(shard.rows, shard.creatures, parseNativePopulationRows(input));
      return run => { installPopulationRoster(run.host, { population, bake: bake as Parameters<typeof installPopulationRoster>[1]['bake'], nav, spawnY: shard.spawn.y, saved: run.context.snapshot }, input); };
    }
    case 'population.elites': { const input = await readEliteFeature(product); return run => { run.elites = installNativeEliteFeature(run.host, dayOf(run), input, campedShard(shard).creatures.spawns, { restoring: run.context.restoring, camps: declaresCamps(shard), brains: productEliteBrains(product) }); }; }
    case 'population.spawn-script': { const input = await readSpawnScript(product, row.id); return run => { installNativeSpawnScript(run.host, dayOf(run), input, undefined, undefined, undefined, { spawns: campedShard(shard).creatures.spawns, restoring: run.context.restoring }); }; }
    case 'population.elites-ready': return run => { need(run.elites, 'Native elites are not installed').initialize(); };
    case 'quest.composition': return prepareQuest(row, at);
    case 'quest.kill-steps': {
      const input = await readAssemblyInput(product, row.rows), counters = parseAchievementCounterData(await readAssemblyInput(product, row.counters));
      // OF22e1: the declared bodies (a body's kind is its species row's)
      return run => {
        const declared = declaredQuestBodies(run.host, shard);
        installQuestKillSteps(run.host, input, counters.feats, actor => declared.kindOf(actor), need(run.input, 'Kill steps need their commands').ledger.fact);
      };
    }
    case 'quest.chapter': {
      // HOST-AUDIT HA18 (lane w4-deletes): a chapter names no wake row (the nativeAssembly prepare refuses one): its fight
      // wakes on its own encounter `flags` and draws its page panel
      const input = parseChapterDirector(await readAssemblyInput(product, row.rows));
      const director = await readDirectorDocument(product, undefined, namedDirectorFile((input as { readonly director?: unknown }).director));
      return run => { installNativeChapterDirector(run.host, director, { id: row.id, rows: input, ...(row.reward === undefined ? {} : { reward: row.reward }) }, run.context.restoring); };
    }
    // HOST-AUDIT HA2: a host no installer reads (the island population's, which the format deletes) is refused here
    default: throw new Error(`${(row as { readonly host: string }).host} has no installer: declare the creatures`);
  }
}
