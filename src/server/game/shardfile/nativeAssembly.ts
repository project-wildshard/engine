import { bakedSamplers, parseBakedTerrain } from '@wildshard/engine/world/BakedTerrain';
import { eliteFeatureOf } from '@wildshard/format/eliteFeature';
import { clamp } from '@wildshard/format/noise';
import { readNavmesh } from '@wildshard/engine/physics/navmesh';
import { createSimHost, type SimHost, type SimLevel } from '@wildshard/engine/sim';
import { parseNativeAssembly, NATIVE_ASSEMBLY_FILE, type NativeAssemblyBake, type NativeAssemblyPlan } from '@wildshard/format/nativeAssembly';
import { decodeTerrainTile, terrainTileHeight } from '@wildshard/format/terrainTileBytes';
import { nativeArenaSealSolids } from '../boss/nativeArenaSeal';
import type { ArenaSealDimensions } from '../../../shared/game/boss/arenaCollision';
import { proveTerrainEntries } from '../movers/mover';
import { shardLevel } from '../shard/simulation';
import { createNativeBakeReader, installNativeCollision, nativeBakeGround, type NativeCollisionBake, type NativeCollisionSolid } from '../population/nativeBake';
import { PopulationFieldSchema, type PopulationFieldRows } from '@wildshard/format/populationEnvironment';
import { parse } from 'valibot';
import { NativePopulationField } from '../population/environment';
import { brainEnvironmentLaw } from '../population/environmentBrain';
import { brainHuntTrampleLaw } from '../population/huntTrample';
import { need, readAssemblyInput, type AssemblyGround, type AssemblyPrepared, type NativeAssemblyContext, type NativeAssemblyPorts } from './nativeAssemblyInput';
import { DELETED_HOSTS, deletedHost, type NativeAssemblyFeature, type StandingPlan, isRosterRow, ROSTER_ROW, HELD_HOSTS, prepareAssemblyFeature, prepareDeclaredElites, prepareDeclaredEnvironment, prepareDeclaredGroups, prepareDeclaredHunt, prepareSectionMelee, prepareSectionRanged, SPRINT_SPEED, type AssemblyRun } from './nativeAssemblyHosts';
import { prepareDeclaredMount, standsDeclaredMount } from './declaredMountStep';
import { declaredTrail, prepareDeclaredTrail, standsDeclaredTrail } from './declaredTrailStep';
import { armsSlots } from '../../../shared/game/shardfile/armsSlots';
import { NativeBossBindingSchema } from '@wildshard/format/bossEncounter';
import { declaredHarvest } from '../population/declaredNative';
import { installAssemblySolids, standsOwnSolids } from './assemblySolids';
import { declaredBootSpawns } from '../riding/nativePopulation';
import { readPatrolIntake } from '../boss/patrolNative';
import { readSlotIntake } from '../boss/slotsNative';
import { readWindIntake } from '../boss/windEliteNative';
import { withEncounters, type EncounterIntake } from '../population/encounterIntake';
import { installNativeHarvest } from '../loot/harvest';
import { installBodyScripts, prepareReturns } from './nativeRuntimeLoans';
import { recordPrimitives } from './hostPrimitives';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { outputDescriptor } from '../../../shared/game/shardfile/outputDescriptor';
import { campedShard, declaresCamps } from '../../../shared/game/shardfile/creatureCamps';
import { productWaypoints } from '../../../shared/game/shardfile/waypoints';
import { populationFieldFile, type PlanSource } from '../../../shared/game/shardfile/populationFieldFile';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { decisionScriptsFromSections } from '@wildshard/format/scriptContract';
import { countedShard } from './declaredSpawnCount';
import { DayCycle, type DayCycleClock } from '@wildshard/engine/world/dayCycle';
import { declaredWaterBody } from '@wildshard/engine/world/water/declared';
import { TOON_DAY_PRESET } from '@wildshard/format/toonLook';
import { hasToonLook, toonLookRow } from '../../../shared/game/looks/toonLookSource';
import { photoSkyInput, toonSkyDay } from '../../../shared/game/looks/daySkyInput';
import { dayClock } from '../../../shared/game/looks/dayClock';
import { keyedSkyDaySpec } from '../../../shared/game/looks/keyedSkyClock';
import { declaredDay } from '../../../shared/game/shard/declaredRows';
import { admitRuntimeCreatures, declaredSpawnEntities, installRuntimeCreatures, type keeperOwnership } from './runtimeCreatures';
import { climateProgramFile, hostWaterClock, installDeclaredClimate } from './declaredClimate';
import { standsBodyScripts } from '../quest/nativeBodyScripts';
import { isQuestTableOwnRow, tableQuestHosts } from '../../../shared/game/quest/tableServer';
import { standHostRows } from '../../../shared/game/shardfile/encounterStands';

/** One prepared native world: identical to a typed runtime plan, built from data alone. */
export interface NativeAssemblyRuntime<C extends NativeAssemblyContext> {
  readonly level: SimLevel;
  readonly ports: { readonly ground: false; readonly heightAt: (x: number, z: number) => number };
  readonly install: (host: SimHost, context: C) => void;
  readonly proveEntries: (host: SimHost) => ReturnType<typeof proveTerrainEntries>;
}
/** A world with no population has no bake: no ground lattice and no solids of its own. */
const NO_BAKE: NativeCollisionBake & Readonly<Record<string, unknown>> = { ground: { heights: new Float32Array(0), friction: 0, groups: 0, scale: { x: 0, y: 0, z: 0 }, at: { x: 0, y: 0, z: 0 } }, solids: [] };
/** The bake every population host reads: the reader's rows joined with the plan's owners. Each host admits its fields. */
async function prepareBake(product: ShardFolder, row: NativeAssemblyBake | undefined): Promise<NativeCollisionBake & Readonly<Record<string, unknown>>> {
  if (row === undefined) return NO_BAKE;
  const rows = await readAssemblyInput<Record<string, unknown>>(product, row.rows), ground = { file: row.ground, bytes: await product.file(row.ground) };
  const colliders = await Promise.all(row.colliders.map(async file => ({ file, bytes: await product.file(file) })));
  const reader = createNativeBakeReader(rows, row.reader, ground, colliders);
  const read: NativeCollisionBake = row.read === 'bake' ? reader.read()
    : { ground: nativeBakeGround(rows['ground'] as Parameters<typeof nativeBakeGround>[0], row.reader.resolution, row.reader.size, row.reader.label, ground),
      solids: (rows['solids'] as readonly Parameters<typeof reader.solid>[0][]).map(solid => reader.solid(solid)) };
  const kept = Object.fromEntries((row.keep ?? []).map(name => [name, need(rows[name], `Missing native bake row ${name}`)]));
  const owners = row.owners === undefined ? {} : await readAssemblyInput<Record<string, unknown>>(product, row.owners);
  const picked = row.pick === undefined ? owners : Object.fromEntries(row.pick.map(name => [name, need(owners[name], `Missing native bake owner ${name}`)]));
  const solids: readonly NativeCollisionSolid[] = row.seal === undefined ? read.solids
    : nativeArenaSealSolids(rows, read.solids, await readAssemblyInput<ArenaSealDimensions & { sealId: string; origin: { x: number; y: number; z: number } }>(product, row.seal));
  return { ...kept, ...picked, ...read, solids };
}
async function prepareGround(product: ShardFolder, assets: ReadonlyMap<string, Uint8Array>, plan: StandingPlan, bake: NativeCollisionBake): Promise<AssemblyGround> {
  const shard = product.shardfile;
  if (plan.terrain.kind === 'flat') { const { height } = plan.level.ground; return { grid: null, samplers: null, heightAt: () => height }; }
  if (plan.terrain.kind === 'bake-ground') {
    const { resolution, size } = need(plan.bake, 'Bake ground needs its bake').reader, half = size / 2;
    return { grid: null, samplers: null, heightAt: (x: number, z: number): number => terrainTileHeight({ resolution, x: -half, z: -half, size, heights: bake.ground.heights }, x, z, { layout: 'column-major', boundary: 'clamp' }) };
  }
  const grid = plan.terrain.kind === 'baked'
    ? need(parseBakedTerrain(await product.file(plan.terrain.file), plan.terrain.rows as Parameters<typeof parseBakedTerrain>[1]), 'Native assembly requires its baked terrain grid')
    : decodeTerrainTile(need(shard.terrain?.sampling === undefined ? undefined : assets.get(shard.terrain.sampling.file), 'Native assembly requires its terrain tile'), { resolution: plan.terrain.resolution, size: plan.terrain.size, seed: shard.identity.seed });
  const samplers = bakedSamplers(grid);
  return { grid, samplers, heightAt: samplers.heightAt };
}
const TAMING_FILE = 'server/taming.json';

function fieldScalarFile(row: PopulationFieldRows['world']['pond']): string | undefined {
  return typeof row === 'string' || typeof row.data === 'string' ? undefined : row.data.file;
}

async function prepareField(product: ShardFolder, plan: StandingPlan, grid: AssemblyGround['grid'], bake: NativeCollisionBake & Readonly<Record<string, unknown>>, meadow: string | null): Promise<Pick<AssemblyPrepared<never>, 'field' | 'world' | 'pond' | 'wet'>> {
  if (plan.field === undefined && meadow === null) return { field: null, world: null, pond: null, wet: undefined };
  const rows = parse(PopulationFieldSchema, await readAssemblyInput(product, plan.field?.rows ?? { file: need(meadow, 'A meadow needs its field file') }));
  const { world } = rows;
  const pondFile = need(plan.field?.pond ?? fieldScalarFile(world.pond), 'A declared meadow needs its pond scalar file');
  const pond = { file: pondFile, bytes: await product.file(pondFile) };
  const wetFile = fieldScalarFile(world.wet);
  const wet = wetFile === undefined ? undefined : { file: wetFile, bytes: await product.file(wetFile) };
  return { pond, wet, world, field: new NativePopulationField(need(grid, 'A native field needs its terrain grid'), rows,
    bake['trees'] as readonly (readonly [number, number, number])[], bake['tops'] as readonly number[], pond, wet) };
}
const mergedIntake = (a: EncounterIntake, ...more: readonly EncounterIntake[]): EncounterIntake => more.reduce((all, row) => ({ species: [...all.species, ...row.species], recipes: [...all.recipes, ...row.recipes], motorless: [...all.motorless ?? [], ...row.motorless ?? []] }), a);
/**
 * OF22b0: what a native assembly's hosts keep beside declared creature rows. Its bodies are its hosts' own (a declared id
 * one of them stands refuses as it spawns, `SimHost.spawn`); its decision rows are every row that binds a body no declared
 * spawn is, which its `decisions` host lends to the bodies that bind them. A row binding both refuses at preparation.
 * HOST-AUDIT HA15: a shard-bound row that binds no actor and no declared body (a zone's rules over its camps) is no host's
 * of the assembly, so the declared host runs it; a shard row over `sim/bodies` stays the body scripts' own.
 */
export function assemblyKeeper(shard: Shardfile, sections: ReadonlyMap<string, unknown>, brained: ReadonlySet<string>): ReturnType<typeof keeperOwnership> {
  const declared = new Set(shard.creatures.spawns.map(row => row.id));
  return { actors: new Set(), scripts: new Set(decisionScriptsFromSections(sections).flatMap(row => {
    const ids = Object.values(row.actors), unbound = 'shard' in row.binding && Object.keys(row.bodies ?? {}).length === 0;
    return (ids.length === 0 && !unbound) || ids.some(id => !declared.has(id)) || brained.has(row.id) ? [row.id] : []; })) };
}
/** OF23d, OF30: a ground boss's decision rides its binding: its body port binds it (a boss fight's declared body), so the
 *  keeper keeps that row even when every actor it binds is a declared spawn (FORMAT-PRUNE FP20: no species programme). */
function declaredBossScripts(plan: StandingPlan): ReadonlySet<string> {
  return new Set(plan.features.flatMap(row => {
    if (row.host !== 'boss.ground') return [];
    const binding = parse(NativeBossBindingSchema, row.binding);
    return binding.decision === undefined ? [] : [binding.decision.script];
  }));
}
/**
 * OF22a1: the day and the sea a native assembly's plan names no host for, from its sections: HOST-AUDIT HA6, the first
 * `world/days` row (a look the repair copied it from lends its light curves; a photo dome's row with no look, its own
 * `sky.curves`), else the look's toon sky clock
 * (`look/toon` `sky.day` over `sky.cycleSeconds`, as the page's toon sky runs it), else the keyed sky's clock (`look/keyed-sky`, as
 * the `day.keyed-sky` host, OF23e2); the declared sea row's water
 * (as the `water.sea` host, its swell when the row has `waves`). A plan that still names a `day.*` or `water.*` host keeps it.
 */
function sectionWorld(product: ShardFolder, plan: StandingPlan, field: NativePopulationField | null): (host: SimHost) => DayCycleClock | null {
  const shard = product.shardfile, families = new Set(plan.features.map(row => row.host.split('.')[0]));
  // HOST-AUDIT HA7 (lane ha7-5): the toon look's `look/look` rows (`look.backdrop` its sky), else its section
  const toon = families.has('day') || !hasToonLook(product) ? undefined : toonLookRow(product).sky;
  const keyed = families.has('day') || toon !== undefined || !product.has('look/keyed-sky') ? undefined : keyedSkyDaySpec(product.section('look/keyed-sky'));
  // HOST-AUDIT HA6 (G2): the `world/days` row is the clock, read before the look sections; a look the format's
  // `ha6-day-sky` repair copied it from lends only the light curves the row has no field for. A photo dome's row with no
  // keyed look left carries its curves in `sky.curves`, read as the page's photo sky reads them (`photoSkyInput`)
  const days = families.has('day') ? undefined : shard.rows.days[0];
  const photoCurves = keyed !== undefined || toon !== undefined || days?.sky?.dome.kind !== 'photo' ? undefined : keyedSkyDaySpec(photoSkyInput(days)).curves;
  const lookCurves = toon !== undefined ? dayClock(TOON_DAY_PRESET, toonSkyDay(toon, days).day, { dusk: 'dusk' }).spec.curves : keyed?.curves ?? photoCurves;
  // HOST-AUDIT HA10 (G4): declared pools and streams are the world's water in place of a population field's baked
  // surface; a shard with no field keeps the sea's own path below
  const bodies = families.has('water') || field === null ? [] : shard.water.filter(entry => entry.kind !== 'sea').map(entry => structuredClone(entry));
  const meadow = families.has('water') || bodies.length > 0 ? null : field;
  const sea = families.has('water') || meadow !== null ? undefined : shard.water.find(entry => entry.kind === 'sea');
  const row = sea === undefined ? undefined : structuredClone(sea);
  return host => {
    if (meadow !== null) host.useWater({ surfaceAt: meadow.queries.surfaceAt });
    // the first body over a point in declared order, the sea's rest last (a declared sea stays last, the format's rule)
    else if (bodies.length > 0) {
      const clock = hostWaterClock(host, shard.rows), declared = [...bodies, ...row === undefined ? [] : [row]].map(entry => declaredWaterBody(entry, clock));
      host.useWater({ surfaceAt: (x: number, z: number): number | null => { for (const body of declared) { const at = body.restAt(x, z); if (at !== null) return at; } return null; } });
    }
    // HOST-AUDIT HA10: the sea's own swell (the lagoon's for `waves: true`) and its driven level, on this host's clock
    else if (row !== undefined) { const body = declaredWaterBody(row, hostWaterClock(host, shard.rows)), swell = body.swellAt; host.useWater({ surfaceAt: body.restAt, ...(swell === undefined ? {} : { bob: (x: number, z: number) => swell(x, z, host.clock.now) }) }); }
    if (days !== undefined) return host.useDayClock(declaredDay(days, lookCurves));
    if (toon !== undefined) { const own = toonSkyDay(toon, undefined), clock = new DayCycle(dayClock(TOON_DAY_PRESET, own.day, { dusk: 'dusk' }).spec); clock.cycle = own.cycleSeconds; return host.useDayClock(clock); }
    return keyed === undefined ? null : host.useDayClock(new DayCycle(keyed));
  };
}
const FOREST_WEATHER = 'world/forest-weather.json';
/** The cooked weather files choose the storm owner after its native environment exists: the storm's shelters and world rows
 *  from the forest weather file (HOST-AUDIT HA3 deleted the older `server/shelters.json` path; no kept pin ships it). */
function withSectionWeather(product: ShardFolder, features: readonly NativeAssemblyFeature[], declared = false): readonly NativeAssemblyFeature[] {
  // HOST-AUDIT HA17 (lane ha17-5): a declared environment (the plan's brain) stands right after the roster, so the weather
  // follows the roster's row there
  const environment = declared ? features.findIndex(isRosterRow) : -1;
  if (environment === -1 || features.some(row => row.host === 'weather.native' || row.host === 'weather.program')
    || !product.hasFile('world/weather.json') || !product.hasFile(FOREST_WEATHER)) return features;
  const weather: NativeAssemblyFeature = { host: 'weather.native', program: { file: 'world/weather.json' },
    shelters: { file: FOREST_WEATHER, path: ['storm', 'shelters'] }, rows: { file: FOREST_WEATHER, path: ['storm', 'world'] } };
  return [...features.slice(0, environment + 1), weather, ...features.slice(environment + 1)];
}
/** OF23e3: a `world/weather` row that names its program runs as the `weather.program` host would, when the plan names no
 *  `weather.*` host: before the first population host (shelter reads the weather), else last. */
function withProgramWeather(shard: ShardFolder['shardfile'], features: readonly NativeAssemblyFeature[]): readonly NativeAssemblyFeature[] {
  const programs = shard.rows.weather.flatMap(row => 'program' in row ? [row.program] : []);
  if (programs.length === 0 || features.some(row => row.host.startsWith('weather.'))) return features;
  if (programs.length > 1) throw new Error('A native assembly runs one weather program');
  const weather: NativeAssemblyFeature = { host: 'weather.program', program: { file: programs[0] ?? '' } };
  const at = features.findIndex(row => row.host.startsWith('population.'));
  return at === -1 ? [...features, weather] : [...features.slice(0, at), weather, ...features.slice(at)];
}
/** OF29e1: the population family's files, as the format registers each one with its schema (`registeredJson.ts`). HOST-AUDIT
 *  HA3: a declared `server/population` family section replaces them once the format has one and its writer ships it. */
const POPULATION_FILES = { environment: 'server/habitat.json' } as const;
/** ONE-FORMAT OF29e1: a native plan stands the population family from the product's registered files, in the order each host
 *  reads the one before it: environment, elites, each declared spawn script no elite fight owns
 *  (`actors/spawn-scripts`, the night director), then elites ready. Declared camps gate it (HA15: no roster file). OF29e3 (J486): no writer names a `population.*` host. SHARD-COMPAT CP16 (kept originals admit as stored): a
 *  plan that still names them runs its own rows as written, as before OF29e3; OF29e1 proved them tick for tick the family. */
export function withSectionPopulation(product: ShardFolder, features: readonly NativeAssemblyFeature[]): Promise<readonly NativeAssemblyFeature[]> {
  return new Promise(resolve => { resolve(sectionPopulation(product, features)); }); // a refusal rejects, as before HA15
}
function sectionPopulation(product: ShardFolder, features: readonly NativeAssemblyFeature[]): readonly NativeAssemblyFeature[] {
  const named = features.filter(row => row.host.startsWith('population.')).map(row => row.host);
  // HOST-AUDIT HA15: a shard of camps stands its population from its camps and the family below; a kept plan that names the
  // family's hosts would choose some of them by hand (an elite or a script left out stands nowhere), so it is refused by name
  if (named.length > 0 && declaresCamps(product.shardfile))
    throw new Error(`A shard of camps stands its population from its camps, but its native plan names ${[...new Set(named)].join(', ')}: drop those rows`);
  if (named.length > 0) return features;
  // HOST-AUDIT HA15 (lane ha15, delete): no roster file. A shard of camps keeps its bodies' clocks on `creatures.schedule`;
  // its elites and spawn scripts still stand. A plan whose own roster host stands the population (it adopts its camps'
  // points by id) takes no family either
  if (!declaresCamps(product.shardfile) || features.some(isRosterRow)) return features;
  const family: NativeAssemblyFeature[] = [];
  if (product.hasFile(POPULATION_FILES.environment)) family.push({ host: 'population.environment', rows: { file: POPULATION_FILES.environment } });
  // HOST-AUDIT HA18, HA15 (format 0.119): the elites stand from the shard's elites row (their file is deleted)
  const home = eliteFeatureOf(product.shardfile), elites = home !== undefined;
  const owned = new Set<string>();
  if (elites) {
    family.push({ host: 'population.elites' });
    const rows = home as { fights?: { program?: { step?: unknown } }[] };
    for (const fight of rows.fights ?? []) if (typeof fight.program?.step === 'string') owned.add(fight.program.step);
  }
  const scripts = product.has('actors/spawn-scripts') ? product.section('actors/spawn-scripts') as readonly { readonly step: string }[] : [];
  for (const row of scripts) if (!owned.has(row.step)) family.push({ host: 'population.spawn-script', id: row.step });
  if (elites) family.push({ host: 'population.elites-ready' });
  return [...features, ...family];
}
/**
 * FORMAT-PRUNE FP16 (carries ONE-FORMAT OF17b3): each primitive family's server hosts have a home section (format
 * `server-hosts.ts`, `quest-server.ts`), holding the native plan's own rows for that family's hosts in install order.
 */
const QUEST_SECTION = 'server/quest', QUEST_TABLE = 'quests/quests';
const HOST_SECTIONS: readonly { readonly name: string; readonly owns: (host: string) => boolean }[] = [
  { name: 'server/boss', owns: host => host.startsWith('boss.') },
  { name: 'server/patrol', owns: host => host === 'encounter.patrol' },
];
/**
 * HOST-AUDIT HA3: the one install order a derived plan takes, by what each host reads: a host stands after every host whose
 * state it reads. Each stage names what its hosts read; the order inside a stage is the order its rows read each other. It
 * is the order every pinned native world was proven in, digest for digest. A host the list leaves out keeps its place
 * after these.
 */
/** HOST-AUDIT HA19: where shard-bound body scripts stand (no row names them; the deleted host's place and name). */
const BODY_SCRIPTS_PLACE = 'quest.body-scripts';
/** HOST-AUDIT HA17 (lane ha17-9): where the plan's elite roster and its readiness stand (no row names them; the deleted
 *  hosts' places and names). */
const ELITES_PLACE = 'riding.elites', ELITES_READY_PLACE = 'riding.elites-ready';
const HOST_STAGES: readonly (readonly string[])[] = [
  // the input plumbing: reads nothing; every scripted host below reads its decisions and commands
  ['decisions', 'commands'],
  // the ground and its solids: read the bake; every body below stands on them
  ['collision', 'collision.pieces'],
  // the world's state: the day clock, then the water (reads the ground); spawns and fights below read both
  ['day.keyed-sky', 'day.toon', 'day.declared', 'water.sea', 'water.field'],
  // the population: the roster first, then what reads its bodies (the environment, the groups, the elites, the hunt; the
  // declared mount stands after them, HOST-AUDIT HA17): the plan's, at the deleted elites host's place
  ['riding.roster', ELITES_PLACE],
  // fights: read the population's bodies; taming reads a fight's outcome, the elites' readiness reads every elite above
  // (the plan's, at the deleted ready host's place)
  ['boss.ground', 'boss.arena', 'riding.taming', ELITES_READY_PLACE],
  // held arms read the weather and the bodies; the patrol and the open arena read the arms' hits
  ['held.arms', 'encounter.patrol', 'boss.open-arena'],
  // the quest family: reads every body, fight and step above
  ['quest.chapter', 'quest.kill-steps', BODY_SCRIPTS_PLACE, 'quest.composition'],
];
const HOST_ORDER: readonly string[] = HOST_STAGES.flat();
/** The untyped presence check and read, for sections this engine's pinned format may not name yet. */
interface AnySectionProduct { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown }
/** A family section's rows, admitted as the native plan admits its own (the section holds the same rows). */
function sectionHostRows(name: string, owns: (host: string) => boolean, value: unknown): readonly NativeAssemblyFeature[] {
  const section = value as { readonly version?: unknown; readonly hosts?: unknown };
  if (section.version !== 1 || !Array.isArray(section.hosts) || section.hosts.length === 0) throw new Error(`${name} needs version 1 and at least one host`);
  const rows = parseNativeAssembly({ kind: 'native-assembly', level: { speed: 1, ground: { size: 1, height: 0 } }, terrain: { kind: 'flat' }, navigation: 'shard', entries: {}, features: section.hosts }).features;
  const other = rows.find(row => !owns(row.host));
  if (other !== undefined) throw new Error(`${name} holds its own family's hosts only, not ${other.host}`);
  if (new Set(rows.map(row => row.host)).size !== rows.length) throw new Error(`${name} names a host twice`);
  return rows;
}
/**
 * FORMAT-PRUNE FP16: a plan whose families all stand from their sections names no host. Format `c4a4a1a` admits an empty
 * list; until this engine pins that format, an empty list is admitted here with every other field checked as written.
 */
function parseWrittenPlan(raw: unknown): NativeAssemblyPlan {
  const empty = typeof raw === 'object' && raw !== null && Array.isArray((raw as { features?: unknown }).features) && (raw as { features: readonly unknown[] }).features.length === 0;
  if (!empty) return parseNativeAssembly(raw);
  return { ...parseNativeAssembly({ ...raw, features: [{ host: 'decisions' }] }), features: [] };
}
const rank = (host: string): number => { const at = HOST_ORDER.indexOf(host); return at === -1 ? HOST_ORDER.length : at; };
/** HOST-AUDIT HA17 (lane ha17-9): the index of the first row whose host `HOST_ORDER` ranks after `host`, the length for none. */
function firstRankedAfter(features: readonly NativeAssemblyFeature[], host: string): number {
  const at = features.findIndex(row => { const order = HOST_ORDER.indexOf(row.host); return order !== -1 && order > rank(host); });
  return at === -1 ? features.length : at;
}
/** HOST-AUDIT HA17 (lane ha17-9): the index of the last row whose host `HOST_ORDER` ranks at or before `host`, -1 for none. */
function lastRankedAtOrBefore(features: readonly NativeAssemblyFeature[], host: string): number {
  let after = -1; features.forEach((row, at) => { const order = HOST_ORDER.indexOf(row.host); if (order !== -1 && order <= rank(host)) after = at; });
  return after;
}
/** HOST-AUDIT HA15/HA17 (lane ha15-6): the roster's row is its boot rows' `roster` (the herds, the bodies, the streams the
 *  `riding.roster` host stood from the plan's `boot`, a row that read nothing else): a written world whose boot rows carry
 *  one stands the roster in that host's place, whether or not a section names the row. */
async function bootRoster(product: ShardFolder, plan: StandingPlan): Promise<boolean> {
  if (plan.boot === undefined) return false;
  const boot = await readAssemblyInput<unknown>(product, plan.boot);
  return typeof boot === 'object' && boot !== null && 'roster' in boot;
}
/** Each family section's rows, from the product's sections. */
type FamilyRows = ReadonlyMap<string, readonly NativeAssemblyFeature[]>;
function productFamilies(product: ShardFolder): FamilyRows {
  const any = product as unknown as AnySectionProduct;
  const families = new Map(HOST_SECTIONS.filter(row => any.has(row.name)).map(({ name, owns }) => [name, sectionHostRows(name, owns, any.section(name))]));
  // HOST-AUDIT HA19 (lane quest-wasm-3, delete): the quest family stands only from the quest table's `servers` row
  // frame; the `server/quest` section and its rows file are gone (lane dw-quests-2: with the reward chapter and the kill
  // steps the row carries, in the section's order)
  if (any.has(QUEST_SECTION)) throw new Error(`${QUEST_SECTION} is deleted (HOST-AUDIT HA19): the quest table's servers row stands the quest family`);
  const quest = any.has(QUEST_TABLE) ? tableQuestHosts(any.section(QUEST_TABLE)) : undefined;
  // HOST-AUDIT HA19 (lane deletes-22): the chapter and the kill steps are the engine's own rows (format 0.120 names neither
  // host); the composition is admitted as the native plan admits it. The table stands them in this order.
  if (quest !== undefined) families.set(QUEST_SECTION, [...quest.filter(isQuestTableOwnRow),
    ...sectionHostRows(QUEST_SECTION, host => host.startsWith('quest.'), { version: 1, hosts: quest.filter(row => !isQuestTableOwnRow(row)) })]);
  // HOST-AUDIT HA18 (lane enc-home): an encounter row's `stand` is its fight host row; the rows stand the boss and patrol
  // families as their sections did (the same rows, ranked in the same install order). D32: format 0.120 has neither
  // section nor any of the four hosts, so the rows are the engine's own (`StandHostRow`)
  for (const [name, hosts] of standHostRows(product.shardfile.encounters)) {
    if (families.has(name)) throw new Error(`${name} and the encounters' stands both stand the ${name.slice('server/'.length)} family`);
    families.set(name, hosts);
  }
  return families;
}
/**
 * FORMAT-PRUNE FP16, FP21: the hosts a native world stands, all from its family sections: each section's rows; the quest
 * family's plumbing (`decisions`, `commands`, FP16e); the `collision` host of a bake read whole (`bake.read: 'bake'`,
 * FP16d; a `solids` bake stands its own solids, OF22a3); in `HOST_ORDER`. The day, the
 * weather, taming and the arsenal stand from their own files (FP16d1, OF29, OF38).
 */
function withHostSections(families: FamilyRows, plan: StandingPlan, roster = false): NativeAssemblyFeature[] {
  const rows = [...families.values()].flat();
  // HOST-AUDIT HA15/HA17 (lane ha15-6): boot rows that carry a roster stand it where the `riding.roster` row stood
  // the engine's own row: no section names it (the delete refuses one), so it is the roster's place
  if (roster) rows.push(ROSTER_ROW);
  if (families.has('server/quest')) rows.push({ host: 'decisions' }, { host: 'commands' });
  if (plan.bake?.read === 'bake') rows.push({ host: 'collision' });
  return rows.map((row, at) => ({ row, at })).sort((a, b) => rank(a.row.host) - rank(b.row.host) || a.at - b.at).map(({ row }) => row);
}
/**
 * FORMAT-PRUNE FP21 (SHARD-COMPAT CP16): where each host a kept plan file names stands now. A writer ships `server/world`
 * and the family sections, never a plan file; a plan file is a kept original's, read only. Each host it names has its home
 * here: a family section (FP16), a host this engine stands with no row (FP16d, FP16d1, FP16e), or the kept home of the chain
 * step that moved it (FP21 s1 to s8, from opus-road's scan of the 20 kept originals that ship a plan, 2026-11-24). A
 * kept-only home is a host no writer names: it stays while a kept original names it, and goes when Jake prunes them.
 */
export function keptHostHome(host: string, plan: Pick<StandingPlan, 'bake' | 'features'>): string | undefined {
  const family = HOST_SECTIONS.find(entry => entry.owns(host));
  if (family !== undefined) return family.name;
  if (host === 'decisions' || host === 'commands') return plan.features.some(row => row.host.startsWith('quest.')) ? 'server/quest plumbing (FP16e)' : 'kept: plumbing';
  if (host === 'collision') return plan.bake?.read === 'bake' ? 'a bake read whole (FP16d)' : 'kept: collision (s6)';
  if (host === 'collision.pieces') return 'kept: collision (s6)';
  if (host === 'day.declared') return 'the forest clock (FP16d1)';
  if (host === 'day.toon' || host === 'day.keyed-sky') return 'kept: day (s2)';
  if (host === 'water.sea' || host === 'water.field') return 'kept: water (s3)';
  if (host === 'weather.native' || host === 'weather.program') return 'kept: weather (s4)';
  if (HELD_HOSTS.has(host)) return 'kept: held (s5)';
  if (host === 'portal.ride' || host === 'grapple') return 'kept: traversal (s7)';
  if (host.startsWith('population.')) return 'kept: population (s1)';
  return undefined;
}
/** A kept plan file's hosts, as stored and in its own order (the order it was proven in), each with its home. */
function keptPlanFile(raw: NativeAssemblyPlan): NativeAssemblyPlan {
  for (const row of raw.features) if (keptHostHome(row.host, raw) === undefined) throw new Error(`${NATIVE_ASSEMBLY_FILE} names ${row.host}, which has no home (FORMAT-PRUNE FP21, CP16)`);
  return raw;
}
/** Put cooked taming at the same installation point as its explicit predecessor. Its joints are the look book's
 *  (readTamingPoses; HA17 deleted `sim/taming-poses`, so `poses` reads nothing). Its pose program is the looks row of
 *  the taming rows' first kind, the species tamed before any upgrade (FORMAT-PRUNE FP42: the engine names no kind). */
async function withSectionTaming(product: ShardFolder, features: readonly NativeAssemblyFeature[]): Promise<readonly NativeAssemblyFeature[]> {
  const mounted = standsDeclaredMount(product.shardfile, features.map(row => row.host));
  if (!product.hasFile(TAMING_FILE) || !mounted ||
    features.some(row => row.host === 'riding.taming')) return features;
  const { kinds } = await product.json(TAMING_FILE) as { kinds?: unknown };
  const kind: unknown = Array.isArray(kinds) ? kinds[0] : undefined;
  if (typeof kind !== 'string') throw new Error(`${TAMING_FILE} names no tamed kind, whose looks row holds its pose`);
  // HOST-AUDIT HA15 (lane ha15-4): the pose is the kind's look book's, the one its species row names (format 0.119 `book`)
  const book = product.shardfile.rows.species.find(row => row.kind === kind)?.book;
  if (book === undefined) throw new Error(`Species ${kind} names no look book, whose row holds its pose`);
  const taming: NativeAssemblyFeature = { host: 'riding.taming', rows: { file: TAMING_FILE },
    poses: { value: null }, pose: { file: book, path: ['poses', kind] } };
  // HOST-AUDIT HA17 (lane ha17-9): no ready row names the place: taming stands after the last host ranked at or before it
  // (the fights), where the deleted `riding.elites-ready` row put it
  const at = lastRankedAtOrBefore(features, 'riding.taming') + 1;
  return [...features.slice(0, at), taming, ...features.slice(at)];
}
/** ONE-FORMAT OF38d4a: where a plan names no held host, the arsenal its `held/slots.json` declares (a blade with its passes,
 *  a bow and a polearm) stands as the `held.arms` host would, at the held hosts' place: before the patrol and the
 *  open arena, else last. Its names come from the slots id's namespace (`<ns>` of `<ns>.arsenal`): the step and save
 *  owner `<ns>.weapons`, the script inputs `<ns>.weapon.attack`, `.swap`, `.aim` and `.pitch` (a room routes its net
 *  commands through them), so a save made under a plan that named the host restores. Its motion is the engine's sprint
 *  speed and its wind the weather owner's rows. */
const HELD_SLOTS_FILE = 'held/slots.json';
function withSectionArms(product: ShardFolder, features: readonly NativeAssemblyFeature[]): Promise<readonly NativeAssemblyFeature[]> {
  // HOST-AUDIT HA14: the items section's `arms` stand the same arsenal (their id gives the namespace, their slot ids the save keys)
  const declared = armsSlots(product.shardfile.items);
  if (declared === undefined || features.some(row => HELD_HOSTS.has(row.host))) return Promise.resolve(features);
  const slots = declared, kind = (name: string) => slots.slots.find(row => row.kind === name);
  const blade = kind('blade');
  if (blade?.kind !== 'blade' || blade.source.kind !== 'passes' || kind('bow') === undefined || kind('polearm') === undefined) return Promise.resolve(features);
  const weather = features.find(row => row.host === 'weather.native');
  if (weather?.host !== 'weather.native') throw new Error('A held arsenal reads its wind from a weather.native owner');
  const ns = slots.id.split('.')[0] ?? slots.id, input = (verb: string): string => `${ns}.weapon.${verb}`;
  const arms: NativeAssemblyFeature = { host: 'held.arms', step: `${ns}.weapons`, slots: HELD_SLOTS_FILE, speed: SPRINT_SPEED, weather: weather.rows,
    input: { attack: input('attack'), swap: input('swap'), aim: input('aim'), pitch: input('pitch') } };
  const at = features.findIndex(row => row.host === 'encounter.patrol' || row.host === 'boss.open-arena');
  return Promise.resolve(at === -1 ? [...features, arms] : [...features.slice(0, at), arms, ...features.slice(at)]);
}
/** HOST-AUDIT HA19: the sections body scripts read to decide whether a world stands them (`standsBodyScripts`). */
function bodyScriptSections(product: ShardFolder): ReadonlyMap<string, unknown> {
  const sections = new Map<string, unknown>();
  for (const name of ['sim/scripts', 'sim/bodies'] as const) if (product.has(name)) sections.set(name, product.section(name));
  return sections;
}
/** True when this product ships a native-assembly plan. */
/** FORMAT-PRUNE FP21: a native world's own settings, the section that replaces the plan file (format `server-world.ts`). */
const WORLD_SECTION = 'server/world';
export function hasNativeAssembly(product: ShardFolder): boolean {
  return product.hasFile(NATIVE_ASSEMBLY_FILE) || (product as unknown as AnySectionProduct).has(WORLD_SECTION);
}
/** HOST-AUDIT HA19 (lane deletes-22, f114-refit): a plan file names no quest host (the quest table is the family's one
 *  home); a product whose quest table stands them (a test's folded plan beside its quest table) adds the table's rows,
 *  admitted as productFamilies admits them, each at its `HOST_ORDER` place. */
function withTableRows(product: ShardFolder, features: readonly NativeAssemblyFeature[]): NativeAssemblyFeature[] {
  const any = product as unknown as AnySectionProduct;
  const quest = any.has(QUEST_TABLE) ? tableQuestHosts(any.section(QUEST_TABLE)) ?? [] : [], rest = quest.filter(row => !isQuestTableOwnRow(row));
  const rows = [...quest.filter(isQuestTableOwnRow), ...rest.length === 0 ? [] : sectionHostRows(QUEST_SECTION, host => host.startsWith('quest.'), { version: 1, hosts: rest })];
  const out = [...features];
  for (const row of rows) { const at = out.findIndex(other => rank(other.host) > rank(row.host)); out.splice(at === -1 ? out.length : at, 0, row); }
  return out;
}
/** HOST-AUDIT D32 (f114-refit): a plan file names no fight host (format 0.121 has none of the four); a product whose
 *  encounters stand them (a test's folded plan beside its encounters) adds the stands' rows, each at its `HOST_ORDER`
 *  place, as productFamilies stands them. */
function withStandRows(product: ShardFolder, features: readonly NativeAssemblyFeature[]): NativeAssemblyFeature[] {
  const out = [...features];
  for (const row of [...standHostRows(product.shardfile.encounters).values()].flat()) {
    if (out.some(other => other.host === row.host)) throw new Error(`${NATIVE_ASSEMBLY_FILE} and the encounters' stands both stand ${row.host}`);
    const at = out.findIndex(other => rank(other.host) > rank(row.host)); out.splice(at === -1 ? out.length : at, 0, row);
  }
  return out;
}
/** HOST-AUDIT HA17 (f114-refit): a plan file names no `riding.roster` (format 0.121 has none); boot rows that carry a
 *  roster stand it at that host's `HOST_ORDER` place, as withHostSections stands it for a world with no plan file. */
function withPlanRoster(roster: boolean, features: readonly NativeAssemblyFeature[]): NativeAssemblyFeature[] {
  if (!roster || features.some(isRosterRow)) return [...features];
  const at = features.findIndex(row => rank(row.host) > rank(ROSTER_ROW.host));
  return at === -1 ? [...features, ROSTER_ROW] : [...features.slice(0, at), ROSTER_ROW, ...features.slice(at)];
}
/** HOST-AUDIT D steps: refuse a world that names a deleted host (`DELETED_HOSTS`), by name, before anything is read. */
function refuseDeletedHosts(features: readonly NativeAssemblyFeature[]): void {
  const row = features.find(deletedHost);
  if (row !== undefined) { const host = (row as { readonly host: string }).host; throw new Error(`A native world names ${host}, ${DELETED_HOSTS[host as keyof typeof DELETED_HOSTS]}`); }
}
/** FORMAT-PRUNE FP21: the world a product writes: its `server/world` section with the hosts its family sections stand, or a
 * kept original's plan file as stored (`keptPlanFile`), never both. */
async function writtenWorld(product: ShardFolder): Promise<StandingPlan> {
  const any = product as unknown as AnySectionProduct, file = product.hasFile(NATIVE_ASSEMBLY_FILE);
  if (file && (any.has(WORLD_SECTION) || HOST_SECTIONS.some(row => any.has(row.name)))) throw new Error(`A native world ships ${NATIVE_ASSEMBLY_FILE} or the server sections, not both (FORMAT-PRUNE FP21)`);
  if (file) { const kept = keptPlanFile(parseNativeAssembly(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await product.file(NATIVE_ASSEMBLY_FILE))))); refuseDeletedHosts(kept.features); return { ...kept, features: withStandRows(product, withPlanRoster(await bootRoster(product, kept), withTableRows(product, kept.features))) }; }
  const { version, ...world } = any.section(WORLD_SECTION) as { readonly version?: unknown } & Readonly<Record<string, unknown>>;
  if (version !== 1) throw new Error(`${WORLD_SECTION} needs version 1`);
  const plan = parseWrittenPlan({ kind: 'native-assembly', ...world, features: [] });
  // HOST-AUDIT HA17 (lane ha15-6, delete): server/riding lost its last host; the boot rows' `roster` stands the roster
  if ((product as unknown as AnySectionProduct).has('server/riding'))
    throw new Error('A native world names server/riding, whose last host riding.roster its boot rows\' roster stands (HOST-AUDIT HA17): drop the section');
  const families = productFamilies(product);
  const features = withHostSections(families, plan, await bootRoster(product, plan));
  refuseDeletedHosts(features);
  return { ...plan, features };
}
/** The hosts a native world stands before its population and taming steps: a kept plan file's as stored, else each family
 *  section's, in install order (FORMAT-PRUNE FP16, FP21; what a test reads where a product ships no plan file). */
/** HA18 (lane elites-3): the elite roster's rows (riding.elites' input), where the world stands one: the wind host's
 *  rows ride there. */
function eliteRosterInput(product: ShardFolder, plan: Awaited<ReturnType<typeof writtenWorld>>): Promise<unknown> {
  // HOST-AUDIT HA17 (lane ha17-9): the plan's `elites` (the deleted row's)
  return plan.elites === undefined ? Promise.resolve(undefined) : readAssemblyInput(product, plan.elites.rows);
}
/** HOST-AUDIT HA17 (lane ha17-9): the elite roster a native world stands, its plan's `elites` (none without): what a test
 *  reads the roster's rows from. */
export async function standingElites(product: ShardFolder): Promise<NativeAssemblyPlan['elites']> {
  return (await writtenWorld(product)).elites;
}
export async function standingHosts(product: ShardFolder): Promise<readonly NativeAssemblyFeature[]> {
  return (await writtenWorld(product)).features;
}
/** HA18 (lane elites-2): the bake's rows a native world reads (its ledges, its spawns), none without a bake: what a test
 *  builds a law's rows from. */
export async function bakeRows(product: ShardFolder): Promise<Readonly<Record<string, unknown>>> {
  const row = (await writtenWorld(product)).bake;
  return row === undefined ? {} : readAssemblyInput<Record<string, unknown>>(product, row.rows);
}
/**
 * Build one native world from a product's `server/native-assembly.json` (P1-E3.1b). Every read happens here, so a bad
 * plan refuses before a host exists; `install` is synchronous, in the plan's order, and restores like a typed plan.
 */
export async function prepareNativeAssembly<C extends NativeAssemblyContext>(input: ShardFolder, assets: ReadonlyMap<string, Uint8Array>, ports: NativeAssemblyPorts<C>): Promise<NativeAssemblyRuntime<C>> {
  const preparation = { product: input, assets }, lendReturns = await prepareReturns(preparation);
  const plan = await writtenWorld(input);
  const patrol = ports.room === true ? plan.features.find(row => row.host === 'encounter.patrol') : undefined;
  const product = patrol === undefined ? input : await withEncounters(input, mergedIntake(await readPatrolIntake(input, patrol), await readSlotIntake(input, patrol), await readWindIntake(input, await eliteRosterInput(input, plan))));
  const shard = product.shardfile, bake = await prepareBake(product, plan.bake), ground = await prepareGround(product, assets, plan, bake);
  const navigation = plan.navigation === 'shard' ? assets.get(need(shard.navigation, 'Missing navigation').file) : await product.file(plan.navigation.file);
  const nav = readNavmesh(navigation, 'Native assembly requires its navigation', () => 0);
  const boot = plan.boot === undefined ? null : await readAssemblyInput(product, plan.boot);
  // HOST-AUDIT HA15: the roster adopts its placements from the bodies the shard stands, its camps' points among them
  const declaredRoster = declaredBootSpawns(plan.features.some(isRosterRow) ? boot : null, campedShard(shard));
  // HOST-AUDIT HA13 (lane ha13): the field is the file the page's grass row names
  const fieldFile = populationFieldFile(product as unknown as PlanSource), meadow = plan.field === undefined && plan.features.some(isRosterRow) && fieldFile !== undefined && product.hasFile(fieldFile);
  const prepared: AssemblyPrepared<C> = { ...ground, ...await prepareField(product, plan, ground.grid, bake, meadow ? fieldFile ?? null : null), product, assets, ports, plan, bake, nav, boot, declaredRoster };
  const features = await withSectionArms(product, await withSectionTaming(product, withSectionWeather(product, withProgramWeather(shard, await withSectionPopulation(product, plan.features)), plan.environment !== undefined)));
  refuseDeletedHosts(features);
  const steps = await Promise.all(features.map(feature => prepareAssemblyFeature(feature, prepared)));
  // HOST-AUDIT HA19: shard-bound body scripts stand where `quest.body-scripts` stood, before the quest composition
  if (standsBodyScripts(bodyScriptSections(product))) {
    let after = -1; features.forEach((row, at) => { const order = HOST_ORDER.indexOf(row.host); if (order !== -1 && order < rank(BODY_SCRIPTS_PLACE)) after = at; });
    steps.splice(after + 1, 0, run => { installBodyScripts(run.host, run.context, preparation); });
  }
  // HOST-AUDIT HA17 (lane ha17-9): the plan's elite roster stands from its `elites`; its readiness stands where the deleted
  // `riding.elites-ready` stood, after the fights and taming (later than every splice below, and before the body scripts'
  // place, spliced above at or after it)
  const elites = await prepareDeclaredElites(prepared);
  if (elites !== null) steps.splice(lastRankedAtOrBefore(features, ELITES_READY_PLACE) + 1, 0, elites.ready);
  // HOST-AUDIT HA17: the declared mount stands after the population's hosts, whose bodies it rides (where the deleted
  // `riding.mounted` host stood)
  // HOST-AUDIT HA17 (lane ha17-9): no population row follows the roster, and the weather an environment brain brings stands
  // right after it: the population's tail (the groups, the elites, the hunt, the mount) stands before the first host ranked
  // after the elites' place, so after that weather
  const tail = firstRankedAfter(features, ELITES_PLACE);
  if (standsDeclaredMount(shard, features.map(row => row.host))) steps.splice(tail, 0, prepareDeclaredMount(prepared));
  // HOST-AUDIT HA17 (lane ha17-8): the plan's hunt stands where the deleted `riding.hunt` host stood: after the elites,
  // before the declared mount (spliced above, at the same place, so this one goes first) and the groups, spliced below
  // before the elites
  const hunt = await prepareDeclaredHunt(prepared, brainHuntTrampleLaw);
  if (hunt !== null) steps.splice(tail, 0, hunt);
  // HOST-AUDIT HA17 (lane ha17-9): the plan's elite roster stands where the deleted `riding.elites` stood: in the
  // population's tail, before the hunt (spliced above at the same place) and after the groups (spliced below, before it)
  if (elites !== null) steps.splice(tail, 0, elites.roster);
  // HOST-AUDIT HA17 (lane ha17-6): the plan's group runner stands where the deleted `riding.groups` host stood: before the
  // elites and the hunt, so after the roster and the weather; the environment and the trail, spliced next, go before it.
  // The splices above stand later, so this place holds.
  const groups = await prepareDeclaredGroups(prepared, plan.groups);
  if (groups !== null) {
    const before = features.findIndex(row => { const order = HOST_ORDER.indexOf(row.host); return order !== -1 && order >= rank(ELITES_PLACE); });
    steps.splice(before === -1 ? features.length : before, 0, groups);
  }
  // HOST-AUDIT HA17 (lane ha17-5): the plan's environment brain stands where the deleted `riding.environment`
  // host stood: after the roster (the trail, spliced next, goes before it), before the weather and the groups
  {
    const environment = await prepareDeclaredEnvironment(prepared, brainEnvironmentLaw);
    if (environment !== null) {
      let after = -1; features.forEach((row, at) => { const order = HOST_ORDER.indexOf(row.host); if (order !== -1 && order <= rank('riding.roster')) after = at; });
      steps.splice(after + 1, 0, environment);
    }
  }
  // HOST-AUDIT HA17: the player's trail stands after the roster, where the deleted `riding.trample` host stood, by the page's own
  // trail rows (spliced after the mount, which stands later, so its place above holds)
  if (standsDeclaredTrail(features.map(row => row.host))) {
    const trail = await declaredTrail(product);
    if (trail !== null) {
      let after = -1; features.forEach((row, at) => { const order = HOST_ORDER.indexOf(row.host); if (order !== -1 && order <= rank('riding.roster')) after = at; });
      steps.splice(after + 1, 0, prepareDeclaredTrail(prepared, trail));
    }
  }
  // HOST-AUDIT HA9: a plain weather row whose climate runs the shard's program stands here, after the plan's hosts (a
  // weather host the plan names keeps publishing the sky)
  const programmed = climateProgramFile(shard.rows);
  const climateProgram = programmed === undefined ? undefined : await readAssemblyInput(product, { file: programmed });
  // OF30: an older pending carcass restores by the declared rows' harvest
  const harvest = declaredHarvest(shard.rows);
  const heightAt = ground.heightAt, speed = plan.level.authorCap === true ? clamp(shard.authorCaps.speed, 0, plan.level.speed) : plan.level.speed;
  // HOST-AUDIT HA29 (G26): the start is `world/waypoints`' start post (the spawn when the shard declares no posts)
  const start = productWaypoints(product).start();
  const level = shardLevel(shard, { at: { x: start.x, y: Math.max(start.y, plan.level.stand ?? heightAt(start.x, start.z) + 0.1), z: start.z }, yaw: start.yaw, speed }, plan.level.ground);
  // OF22b0: the declared spawns stand in the native level as in an ordinary upload's, beside the assembly's hosts, and the
  // declared creature host drives them (`installRuntimeCreatures`, as OF19b0 does beside a runtime plan's keeper)
  // A placement loan belongs to the roster's existing birth point and save adapter.
  // The ordinary creature host only stands the remaining declarations.
  // HOST-AUDIT HA15: a camp's point the roster adopted is the roster's too; a camp left with no point stands nothing here
  const camps = shard.creatures.camps?.flatMap(camp => {
    const points = camp.points?.filter(point => point.id === undefined || !declaredRoster.has(point.id));
    if (points === undefined || points.length === camp.points?.length) return [camp];
    return points.length === 0 ? [] : [{ ...camp, points, count: { min: points.length, max: points.length } }];
  });
  const ordinary = declaredRoster.size === 0 ? shard : { ...shard, creatures: { ...shard.creatures,
    spawns: shard.creatures.spawns.filter(row => !declaredRoster.has(row.id)), ...(camps === undefined ? {} : { camps }) } };
  const counted = countedShard(ordinary), sections = outputDescriptor(shard)?.sections ?? new Map<string, unknown>(), keeper = assemblyKeeper(counted, sections, declaredBossScripts(plan));
  admitRuntimeCreatures(counted, sections, keeper);
  const summoned = new Set((shard.questHost?.stages ?? []).flatMap(stage => stage.row.stages.flatMap(entry => entry.do.flatMap(action => 'spawn' in action ? [action.spawn] : []))));
  const declaredLevel: SimLevel = { ...level, entities: declaredSpawnEntities(counted) };
  const world = sectionWorld(product, plan, meadow ? prepared.field : null);
  // OF22a3: with no collision host the bake lends its ground alone and the shard's prop solids stand beside it
  const ownSolids = standsOwnSolids(plan.features.map(row => row.host)), melee = prepareSectionMelee<C>(product, features.map(row => row.host));
  // OF38d4a: a held host the engine stood from the product's files counts as named
  const ranged = prepareSectionRanged<C>(product, features.map(row => row.host));
  const ownGround = ownSolids && plan.bake !== undefined && plan.collision !== undefined ? { bake, resolution: plan.collision.resolution } : null;
  const hosts = features.map(row => row.host);
  if (meadow && !hosts.some(name => name.startsWith('water.'))) hosts.push('water.field');
  const levelPorts = { ground: false as const, heightAt };
  const walk = (host: SimHost): ReturnType<typeof proveTerrainEntries> => proveTerrainEntries(host.physics, shard.entryways, heightAt, plan.entries.walk as Parameters<typeof proveTerrainEntries>[3]);
  return { level: declaredLevel, ports: levelPorts, proveEntries: host => {
    const { fresh, proven } = plan.entries;
    if (proven !== undefined) return proven;
    if (fresh === undefined) return walk(host);
    const proof = createSimHost(level, { ...levelPorts, rapier: ports.rapier });
    try { installNativeCollision(proof, bake, { ...need(plan.collision, 'A fresh entry walk needs its collision'), omit: fresh.omit } as Parameters<typeof installNativeCollision>[2]); proof.step(); return walk(proof); } finally { proof.dispose(); }
  }, install: (host, context) => {
    lendReturns(host);
    recordPrimitives(host, shard, hosts); // OF17b1: native features name their families until M8
    const run: AssemblyRun<C> = { host, context, input: null, day: world(host) };
    // OF22a3: the ground and prop solids stand first, where a plan's `collision` host stood, before any host reads them
    if (ownSolids) installAssemblySolids(host, shard, assets, ownGround, context.restoring, // HA11: placed library rows too
      { library: product.has('models/library') ? product.section('models/library') : undefined, scenes: product.has('world/scenes') ? product.section('world/scenes') : undefined });
    melee?.(run); // OF22d2: the held/melee section's sword, where a plan names no item.swept host
    ranged?.(run); // OF38d: the held.ranged family from combat/items and held/loadout, where a plan names no held host
    for (const step of steps) step(run);
    if (climateProgram !== undefined) installDeclaredClimate(host, shard.rows, { program: climateProgram,
      sections: name => (product.has as (section: string) => boolean)(name) ? (product.section as (section: string) => unknown)(name) : undefined });
    // The arena finishes a borrowed patrol before installing the fight. A patrol can also own its room alone.
    run.finishPatrol?.();
    run.declared = installRuntimeCreatures(host, counted, assets, sections, { restoring: context.restoring, keeper, summoned,
      ...(context.encounters === undefined ? {} : { encounters: context.encounters }),
      fact: (name, actor) => { need(run.input, 'A declared decision grant needs the commands host').ledger.fact(name, actor); } });
    installNativeHarvest(host, harvest);
  } };
}
