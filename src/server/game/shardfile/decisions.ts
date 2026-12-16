import type { DecisionPublication } from '@wildshard/format/decisionPublication';
import { nativeRuntimeActorIds } from '@wildshard/format/nativeRuntimePlan';
import * as v from 'valibot';
import { decisionScriptContract, actorDecisionRows, parseDecisionScripts, type DecisionScriptRow } from '@wildshard/format/decisionScripts';
import { buildDecisionRegistries, decisionBindingMap, decisionSpawnGroups, DECISION_PLAYER_HANDLE, type DecisionRegistries } from '@wildshard/format/decisionBindings';
import { parseActorMoves, actorMoveRules, type ActorMove } from '@wildshard/format/actorMoves';
import { readCreatureStrikes } from '@wildshard/format/creatures';
import { parseWorldTargets, worldTargetSpots } from '@wildshard/format/worldTargets';
import { worldLight } from './worldSenses';
import { hostDay } from './declaredClimate';
import { worldNight } from '../../../shared/game/looks/worldDay';
import { hostWeatherChannel, hostWeatherShare } from '../weather/wire';
import { WEATHER_CHANNELS } from '@wildshard/format/weatherClimate';
import { installCampGoals } from './campGoals';
import { campOf } from '../../../shared/game/shardfile/creatureCamps';
import { campBodyRows } from '@wildshard/format/campParts';
import { SCRIPT_COMMANDS, SCRIPT_EVENTS, SCRIPT_READS, SCRIPT_LISTS, type ScriptEvent, type ScriptCommand, type ScriptReadName, type ScriptListName } from '@wildshard/format/scriptAbiIds';
import type { DeclaredBodyOps } from '../quest/bodyOps';
import { admitScriptContract } from '@wildshard/format/scriptContract';
import { decisionContract } from '@wildshard/format/decisionFrameV2';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { DecisionHost, simDecisionRow, type DecisionWorld, type DecisionContext, type DecisionSnapshot, type DecisionScript } from '@wildshard/engine/script/decision';
import { ActorMoveRunner } from '@wildshard/engine/ai/moves';
import { canReach } from '@wildshard/engine/ai/reach';
import type { PhaseEncounter } from '@wildshard/engine/ai/phases';
import { sameSavedContract, savedQuestFoldContract } from '@wildshard/engine/sim/encounterSaveContract';
import type { SimHost, SimStrike, SimValue, SimStateAdapter, SimTickCommand } from '@wildshard/engine/sim';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import type { StrikeRunner, StrikeSpec, StrikePhase } from '@wildshard/engine/ai/strikes';
import type { Navmesh } from '@wildshard/engine/physics/navmesh';
import type { DeclaredQuests, QuestDataPorts } from '../../../shared/game/quest/declared';
import type { MoverRuntime } from '../movers/mover';
import { simStrikes } from '../ai/brain';
import type { ShardScriptPorts } from './scripts';
import type { PlayerSim } from '@wildshard/engine/sim/playerSim';
import { SCRIPT_INPUT_ACTIONS_V2, SCRIPT_SEATS_V2, ScriptSeatEdgesV2, nearestSeatsV2, type ScriptEdgeV2 } from '@wildshard/engine/script/scriptSeatsV2';
import type { Actor } from '@wildshard/engine/combat/pipeline';
import { installStatusEffects } from './statusEffects';
import { ABSENT_Y } from './declaredSpawnWhen';
import type { EncounterAdds } from './encounterAdds';
import { SCRIPT_LIMITS } from '@wildshard/format/scriptLimits';
import { declareStandingLooks, sayFightView } from '@wildshard/engine/sim/shardRows';
import { decisionChannelWord, decisionCueWord } from '../../../shared/game/shardfile/wirePrompts';
import { abilityPush } from './abilityPush';

interface Motion { move: number; target: number; runner: ActorMoveRunner; binding: number }
interface Strike { strike: number; target: number; binding: number; hit: boolean }
/** The decision binding variants this reader keeps. */
const DECISION_BINDINGS = ['encounter', 'quest', 'happening', 'zone', 'shard', 'spawnGroup', 'brain'] as const;
/** AC6: a scripted strike its species also lists as an ability keeps that ability's knockback and projectile, as the same
 * strike does under a brain (`brainRuntime` `prepareAbilities`). */
function abilityStrikes(strikes: ReadonlyMap<string, SimStrike>, abilities: Shardfile['rows']['species'][number]['abilities']): SimStrike[] {
  const rows: SimStrike[] = [];
  for (const spec of strikes.values()) {
    const ability = abilities?.find(row => row.use === spec.id);
    if (ability === undefined) { rows.push(spec); continue; }
    const row: SimStrike = structuredClone(spec);
    Object.assign(row, abilityPush(ability));
    if (ability.projectile !== undefined) row.projectile = ability.projectile;
    rows.push(row);
  }
  return rows;
}
/** Actual game-owned authorities lent to a decision binding. The default SimHost implements this directly.
 * A retained-body adapter lends the existing bodies, strike runners and fixed-step registrations; it must not
 * spawn or step another body, or advance another clock. This is an internal game port, never a shard callback API.
 */

export interface DecisionRuntime extends Pick<SimHost, 'scope' | 'events' | 'physics' | 'groundHeightAt'
  | 'registerStrikeCatalogue' | 'startDeclaredStrike'> {
  readonly flags: Pick<SimHost['flags'], 'has' | 'set' | 'onChange'>;
  /** The player a script deals with where no creature names one (the host's focused player). */
  readonly player: Pick<PlayerSim, 'id' | 'position' | 'yaw' | 'health' | 'motor'>;
  /** OF25a: the player nearest `point`; a binding's script deals with the one nearest its creature. Absent: `player`. */
  readonly nearestPlayer?: (point: { readonly x: number; readonly y: number; readonly z: number }) => DecisionRuntime['player'];
  /** OF25a: whether `id` is any player of this host: each one's blows reach a script as the one player handle. */
  readonly isPlayer?: (id: string) => boolean;
  /** WASM-HOST H8 (W28): every seat of the cell but parked ones, and the command each stepped this tick. Absent: no seats. */
  readonly seats?: () => readonly Pick<PlayerSim, 'id' | 'position' | 'yaw'>[];
  readonly seatInput?: (id: string) => SimTickCommand | undefined;
  readonly state: Pick<SimHost['state'], 'tick'>;
  readonly slots: Pick<SimHost['slots'], 'ledgerDedupe'>;
  readonly entities: ReadonlyMap<string, AnimalSim>;
  readonly strikes: ReadonlyMap<string, StrikeRunner>;
  /** Explicit controller handover for already-live runtime.spawns, admitted against the same product ids.
   * Public numeric fields for these actors are their existing AnimalSim.mem entries, named by state.shared.
   */
  readonly borrowedActors?: ReadonlySet<string>;
  /** Existing encounter state of borrowed bodies, read without creating an encounter. */
  readonly borrowedControls?: ReadonlyMap<string, { readonly fighting: boolean; readonly phase: number; readonly calm?: boolean; readonly leanField?: string }>;
  onStep: (id: string, run: () => void, adapter?: SimStateAdapter, phase?: 'beforeBodies' | 'afterBodies') => () => void;
  /** TE-ENG1: the scene lane's public shared fields. `field` on target 0 writes one, so a decision (a boss's windup,
   *  its open core) drives the panels and colliders that read it. Absent without a scene lane: the command refuses. */
  readonly scene?: { readonly write: (field: number, value: number) => void };
  /** CC32: a decision's pull and root on a player this host moves. Absent where the page owns the player's motion
   *  (an embedded host): there the commands refuse. */
  /** CC59c: the encounter adds a decision's `spawn` may call out early; absent when no phase lists adds. */
  readonly adds?: EncounterAdds;
  /** WASM-HOST H22: tell the pages a view call (a cue, a channel's value); `standing` names the calls a late page still hears. */
  readonly say?: (name: string, args: readonly number[]) => void;
  readonly standing?: (names: readonly string[]) => void;
  /** HOST-AUDIT HA18: what a fight or a quest reads of the world it stands in. Absent: light 1, no water, no weather, day. */
  readonly world?: {
    /** The light at a point, 0 to 1 (an interior's own, else the day's phase). */
    readonly light: (at: { readonly x: number; readonly y: number; readonly z: number }) => number;
    /** The world water's level in metres (a tide), 0 with no water. */
    readonly waterLevel: () => number;
    /** How much of a declared weather holds now, 0 to 1. */
    readonly weatherShare: (weather: string) => number;
    /** Whether the day clock calls it night. */
    readonly night: () => boolean;
    /** HOST-AUDIT HA15: a weather channel's value now, 0 to 1 (a sky with none reads 0). */
    readonly weatherChannel?: (channel: string) => number;
  };
  /** HOST-AUDIT HA15: what a row says to a camp (`camp.goal`, `camp.centre`). Absent: those commands refuse. */
  readonly camps?: ReturnType<typeof installCampGoals>;
  readonly playerVerbs?: {
    /** Draw `player` up to `metres` toward (x, z), never past it: a knockback aimed at the creature. */
    readonly pull: (player: string, x: number, z: number, metres: number) => void;
    /** Hold `player` still for `seconds`, as the `effect.root` status (its HUD icon and line). */
    readonly root: (player: string, seconds: number, source: Actor) => void;
  };
}
/** The player a host's scripts deal with: the one its body turned to. Its id stays the script's one player handle. */
export function focusPlayer(host: SimHost): DecisionRuntime['player'] {
  const { id } = host.focusedPlayer;
  return { id, position: host.playerFocus, get yaw() { return host.focusedPlayer.yaw; }, get health() { return host.focusedPlayer.health; }, get motor() { return host.focusedPlayer.motor; } };
}
/** A host's decision runtime: its scripts deal with the player nearest the body that runs them. */
export function decisionRuntime(host: SimHost, scene?: DecisionRuntime['scene'], adds?: EncounterAdds,
  camps?: { readonly shard: Pick<Shardfile, 'creatures'>; readonly rows: readonly { readonly commands: readonly string[] }[] }): DecisionRuntime {
  // HOST-AUDIT HA15: the camp goals stand (and save) only where a row says something to a camp
  const campOwner = camps !== undefined && camps.rows.some(row => row.commands.some(name => name === 'camp.goal' || name === 'camp.centre'))
    ? installCampGoals(host, camps.shard) : undefined;
  const playerVerbs: DecisionRuntime['playerVerbs'] = host.embedded ? undefined : {
    pull: (id, x, z, metres) => { host.players.get(id)?.pullToward(x, z, metres); },
    root: (id, seconds, source) => { const player = host.players.get(id); if (player !== undefined) installStatusEffects(host).apply(player.health, 'effect.root', source, seconds); },
  };
  return { ...(scene === undefined ? {} : { scene }), ...(playerVerbs === undefined ? {} : { playerVerbs }), ...(campOwner === undefined ? {} : { camps: campOwner }), ...(adds === undefined ? {} : { adds }), scope: host.scope, events: host.events, flags: host.flags, get physics() { return host.physics; }, groundHeightAt: (x, z) => host.groundHeightAt(x, z), player: focusPlayer(host),
    nearestPlayer: point => host.nearestPlayer(point), isPlayer: id => host.players.has(id),
    seats: () => [...host.players.values()].filter(row => !host.parked.has(row.id)), seatInput: id => host.tickInput(id),
    state: host.state, slots: host.slots, entities: host.entities, strikes: host.strikes,
    registerStrikeCatalogue: (id, specs) => { host.registerStrikeCatalogue(id, specs); }, startDeclaredStrike: (source, target, strike) => host.startDeclaredStrike(source, target, strike),
    onStep: (id, run, adapter, phase) => host.onStep(id, run, adapter, phase),
    say: (name, args) => { sayFightView(host, name, args); }, standing: names => { declareStandingLooks(host, names.map(name => ({ name }))); },
    world: {
      light: at => worldLight(host, at),
      waterLevel: () => { const at = host.playerFocus; return host.water?.surfaceAt(at.x, at.z) ?? host.water?.surfaceAt(0, 0) ?? 0; },
      weatherShare: weather => hostWeatherShare(host, weather),
      night: () => worldNight(hostDay(host), ['dusk', 'night']),
      weatherChannel: channel => hostWeatherChannel(host, channel),
    } };
}
/** Existing encounter authority; a retained encounter can lend its real BossBrain without a replacement encounter. */
export type DecisionEncounter = Pick<PhaseEncounter, 'boss' | 'retry' | 'validateDecision' | 'applyDecision'>;
/** Live read-only presentation of the actual strike runner, never a second contact clock. */
export interface DecisionStrikeObservation {
  readonly current: Readonly<Pick<StrikeSpec, 'id' | 'range' | 'windup' | 'active' | 'recover' | 'cooldown'>> | null;
  readonly state: StrikePhase;
  readonly windup: number; readonly aim: number;
}
const finite = v.pipe(v.number(), v.finite());
const natural = v.pipe(finite, v.integer(), v.minValue(0));
const pointFields = v.array(v.tuple([natural, natural, finite]));
const continuation = v.strictObject({ contract: v.string(), decision: v.custom<DecisionSnapshot>(value => typeof value === 'object' && value !== null),
  enabled: v.array(v.tuple([natural, v.boolean()])), fields: pointFields, channels: v.array(v.tuple([natural, finite])),
  playerFlags: v.array(natural), zones: v.array(v.string()), phases: v.array(v.tuple([v.string(), natural])),
  moves: v.array(v.strictObject({ actor: natural, move: natural, target: natural, binding: natural, state: v.unknown() })),
  strikes: v.array(v.strictObject({ actor: natural, strike: natural, target: natural, binding: natural, hit: v.boolean() })),
  // CC32: `Do.lockable` answers; absent in a save that never set one.
  locks: v.optional(v.array(v.tuple([natural, v.boolean()])), []),
  // CC28: `actorChannel` values (actor handle, channel index, value); absent in a save that never set one.
  actorChannels: v.optional(v.array(v.tuple([natural, v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(3)), v.pipe(v.number(), v.minValue(0), v.maxValue(1))])), []),
  // CC59: a brain hook's pending `ability` (actor handle, strike handle); absent in a save without one.
  abilities: v.optional(v.array(v.tuple([natural, natural])), []),
  // AC6: the forms a `despawn` holds out of the world (actor handles); absent in a save that never despawned one.
  absent: v.optional(v.array(natural), []),
  // HOST-AUDIT HA18: the rows running only while their scripted fight waits for them (binding ids); absent when none does.
  waiting: v.optional(v.array(natural), []),
});
function requireValue<T>(value: T | undefined, reason: string): T { if (value === undefined) throw new Error(`Decision world: ${reason}`); return value; }
/** HOST-AUDIT HA15: the stood bodies no guest can name (a drawn camp's), as actors after `registries`' own, sorted. */
function withStoodBodies(registries: DecisionRegistries, stood: readonly string[]): DecisionRegistries {
  if (stood.length === 0) return registries;
  const actors = new Map(registries.actors), base = actors.size;
  for (const [index, id] of [...stood].sort().entries()) {
    if (actors.has(id) || base + index + 1 >= DECISION_PLAYER_HANDLE) throw new Error('Duplicate decision catalogue identity');
    actors.set(id, base + index + 1);
  }
  return { ...registries, actors };
}
function inverse(registry: ReadonlyMap<string, number> | undefined): ReadonlyMap<number, string> { return new Map([...registry ?? []].map(([name, id]) => [id, name])); }
function readName(name: string): name is ScriptReadName { return Object.hasOwn(SCRIPT_READS, name); }
function listName(name: string): name is ScriptListName { return Object.hasOwn(SCRIPT_LISTS, name); }

/** HOST-AUDIT HA18 (lane enc-home, format 0.120): an encounter's `stand` is how its host is installed, never executable
 *  state, so never in the decision contract: a save made before a zone moved its fight host onto the row stands after. */
function executableEncounter<Row extends { readonly stand?: unknown }>(row: Row): Omit<Row, 'stand'> {
  const { stand: _stand, ...fight } = row; return fight;
}
/** HOST-AUDIT HA19: the quest table's rows that are never executable state, so never in the decision contract. */
const PAGE_ROWS: ReadonlySet<string> = new Set(['placeGuides', 'spots', 'spawns', 'contracts', 'stepRules', 'deaths', 'readings', 'leads', 'interactions',
  'stalls', 'serviceActions', 'directors', 'stories', 'pageInteractions', 'pages', 'interactionSources', 'discoveries', 'hintSets']);
/** One renderer-free v1 decision owner over the existing simulation, move and strike mechanics.
 * Only verified platform section payloads reach this installer. No shard callbacks or author module imports.
 */
export class ShardDecisions {
  readonly host: DecisionHost;
  readonly registries: DecisionRegistries;
  private readonly sim: DecisionRuntime;
  private readonly source: Shardfile;
  private readonly rows: readonly DecisionScriptRow[];
  private readonly spawnGroups: ReadonlyMap<string, readonly string[]>;
  private readonly moves: readonly ActorMove[];
  private readonly spots: ReturnType<typeof worldTargetSpots>;
  private readonly actors: ReadonlyMap<number, string>;
  private readonly names: ReadonlyMap<string, number>;
  /** Private actor registry order is fixed at admission; reuse its scalar handles while polling regions. */
  private readonly actorHandles: readonly number[];
  private readonly enabled = new Map<number, boolean>();
  /** HOST-AUDIT HA18: the bindings enabled only because their `scripted` fight waits for their begin verb. */
  private readonly waiting = new Set<number>();
  private readonly motions = new Map<number, Motion>();
  private readonly striking = new Map<number, Strike>();
  private readonly strikeViews = new Map<string, DecisionStrikeObservation>();
  private readonly fieldActors = new Set<number>();
  private readonly fields = new Map<number, Map<number, number>>();
  private readonly channels = new Map<number, number>();
  /** CC32: each creature's `Do.lockable` answer, by actor handle. */
  private readonly locks = new Map<number, boolean>();
  /** AC6: the actors a `despawn` holds out of the world. */
  private readonly absent = new Set<number>();
  /** CC28: each creature's `actorChannel` values, by actor handle then channel index. */
  private readonly actorChannels = new Map<number, Map<number, number>>();
  private readonly playerFlags = new Set<number>();
  /** OF25a: the player nearest the running binding's creature (`enter`), cleared around each step and restore. */
  private dealing: DecisionRuntime['player'] | undefined;
  /** WASM-HOST H8 (W28): the bindings of `inputs` rows, each seat's held buttons, and the handle each non-target seat
   *  keeps while it stays (the target is the player handle). */
  private readonly inputBindings: { readonly id: number; readonly self: number; readonly actors: readonly number[] }[] = [];
  private readonly seatEdges = new ScriptSeatEdgesV2();
  private readonly seatHandles = new Map<string, number>();
  private readonly zones = new Set<string>();
  // Keys contain only private scalar handles, never a live actor or host.
  // Weak source ownership drops retired trigger rows; a renamed zone refreshes
  // its strings while positions and entry/leave membership remain live.
  private readonly regionKeys = new WeakMap<Shardfile['quests']['triggers'][number], {
    zone: number; actors: readonly { actor: number; key: string }[];
  }>();
  private readonly phases = new Map<string, number>();
  private readonly encounters: ReadonlyMap<string, DecisionEncounter>;
  private readonly quest: DeclaredQuests | undefined;
  private readonly movers: MoverRuntime | undefined;
  private readonly fact: QuestDataPorts['fact'];
  private readonly navigation: Pick<Navmesh, 'closestWalkable' | 'findPath'> | undefined;
  private readonly contract: string;
  private events: DecisionPublication['events'][number][] = [];
  private readonly strikes;
  /** G566: the lent declared body authority (body reads 20..26, the declared floor list, body commands 17..22) */
  private readonly bodies: DeclaredBodyOps | undefined;
  constructor(sim: DecisionRuntime, source: Shardfile, assets: ReadonlyMap<string, Uint8Array>, sections: ReadonlyMap<string, unknown>,
    encounters: ReadonlyMap<string, DecisionEncounter>, quest: DeclaredQuests | undefined, movers?: MoverRuntime, facts?: QuestDataPorts['fact'], restoring = false,
    navigation?: Pick<Navmesh, 'closestWalkable' | 'findPath'>, onDisabled?: ShardScriptPorts['onDisabled'], bodyOps?: DeclaredBodyOps) {
    this.sim = sim; this.bodies = bodyOps; this.source = source; this.encounters = encounters; this.quest = quest; this.movers = movers; this.fact = facts; this.navigation = navigation;
    const declared = parseDecisionScripts(sections.get('sim/scripts') ?? []);
    this.rows = declared.flatMap(actorDecisionRows); this.spawnGroups = decisionSpawnGroups(source, declared);
    this.moves = parseActorMoves(sections.get('actors/moves') ?? []);
    const nativeStrikes = readCreatureStrikes(sections.get('actors/strikes') ?? []);
    const targets = sections.has('world/targets') ? parseWorldTargets(sections.get('world/targets')) : undefined;
    this.spots = targets === undefined ? new Map() : worldTargetSpots(targets);
    const nativePlan = sections.get('sim/runtime-plan');
    const nativeActors = source.runtime === null && nativePlan !== undefined ? nativeRuntimeActorIds(nativePlan) : [];
    // OF19b0: a converted species program keeps its exact strikes in `actors/strikes` beside the plain rows of the same ids
    // (OF11b1). The catalogue names each id once; `this.strikes` below still runs the exact one.
    const rootStrikes = new Set(source.rows.strikes.map(row => row.id));
    // HOST-AUDIT HA15: the sdk and the sim number a row's handles from one roster: the shard's own rows plus the bodies
    // its camps with points always stand (format `campBodyRows`, a point's id kept), so a port that moves rows onto camps
    // keeps every handle. `campedShard` stands the bodies ahead of the shard's rows, so they are taken out of `source` and
    // named this way; a body a camp draws a number of is never named by a guest, so it is numbered after (a camp-bound
    // row's self). Codex round 1 on the 0.109 pin: the camped roster had moved every handle the sdk compiled.
    const stood = source.creatures.spawns.filter(row => campOf(source, row.id) !== undefined).map(row => row.id);
    const named = campBodyRows(source.creatures.camps ?? []).map(row => row.id), namedSet = new Set(named);
    const authored = stood.length === 0 ? source
      : { ...source, creatures: { ...source.creatures, spawns: source.creatures.spawns.filter(row => campOf(source, row.id) === undefined) } };
    const registries = withStoodBodies(buildDecisionRegistries(authored, this.moves, targets, nativeStrikes.filter(row => !rootStrikes.has(row.id)), declared,
      [...nativeActors, ...named]), stood.filter(id => !namedSet.has(id)));
    this.registries = bodyOps === undefined ? registries : { ...registries, bodies: bodyOps.registries.bodies, colliders: bodyOps.registries.colliders };
    this.names = new Map([...this.registries.actors ?? [], [sim.player.id, DECISION_PLAYER_HANDLE] as const]); this.actors = inverse(this.names);
    this.actorHandles = [...this.names.values()];
    // H22: a global channel's last value stands, so a page that joins later hears it
    if (this.rows.some(row => row.commands.includes('channel'))) sim.standing?.([...this.registries.channels?.keys() ?? []].map(decisionChannelWord));
    this.strikes = new Map(simStrikes(source.rows));
    for (const { weight: _weight, ...row } of nativeStrikes) this.strikes.set(row.id, { ...row, range: row.range ?? Infinity });
    const moveErrors = actorMoveRules(this.moves, { spots: new Set(this.registries.spots?.keys()), fields: new Set(this.registries.fields?.keys()), strikes: new Set(this.strikes.keys()) });
    if (moveErrors.length > 0) throw new Error(moveErrors.join('; '));
    // Display and admission provenance never change the executable continuation.
    // HOST-AUDIT HA19: nor a quest table's place guides, each page's own pointer toward a place (never a server's state),
    // nor its spots (0.116), where a composition's things stand, nor its spawns and contract board (0.117), the page's
    // hearing of a spawn script and the board's catalogue, nor the runtime parts (0.117: step rules, deaths, readings,
    // the lead and the interactables), nor a quest page's files (0.117: the stall, service actions, director, story, page
    // programs and the page composition), which named files held until then
    const { achievements: _achievements, ...questRows } = source.quests;
    const quests = Object.fromEntries(Object.entries(questRows).filter(([key]) => !PAGE_ROWS.has(key)));
    this.contract = JSON.stringify({ rows: this.rows.map(decisionScriptContract), moves: this.moves, ...(this.spots.size === 0 ? {} : { spots: [...this.spots] }), actors: [...this.names], state: source.state,
      ...(this.spawnGroups.size === 0 ? {} : { spawnGroups: [...this.spawnGroups] }),
      ...(sim.borrowedActors === undefined ? {} : { borrowed: [...sim.borrowedActors].sort() }),
      strikes: source.rows.strikes, ...(nativeStrikes.length === 0 ? {} : { nativeStrikes }), quests, encounters: source.encounters.map(executableEncounter), ledger: source.ledger, cues: source.audio.cues, channels: source.clientChannels, movers: source.movers,
      ...((this.registries.weather?.size ?? 0) === 0 ? {} : { weather: [...this.registries.weather ?? []] }) });
    const modules = new Map<string, Uint8Array>(), scripts: DecisionScript[] = [], owners = new Set<string>(), bodies = new Set<AnimalSim>();
    const bindings = this.rows.map((row, index) => {
      const map = decisionBindingMap(row, this.registries), actorIds = Object.values(map.ids.actors ?? {});
      for (const handle of actorIds) {
        const name = requireValue(this.actors.get(handle), 'binding actor');
        const spawn = source.creatures.spawns.find(value => value.id === name);
        const borrowed = sim.borrowedActors?.has(name) === true;
        const runtime = source.runtime?.spawns;
        if ('brain' in row.binding) {
          // CC59: a brain hook rides a creature its brain still drives (a spawn brain or its species' temperament).
          const brained = spawn !== undefined && (spawn.brain !== null || source.rows.species.find(value => value.id === spawn.species)?.temperament?.brain !== undefined);
          if (owners.has(name) || name !== row.binding.brain || !brained) throw new Error('Decision brain hook needs its brain-owned creature');
          const body = requireValue(sim.entities.get(name), 'absent actor');
          if (bodies.has(body)) throw new Error('Decision body has two controllers');
          bodies.add(body); owners.add(name); this.fieldActors.add(handle);
          continue;
        }
        // OF23d: a borrowed body may be a declared spawn with no brain of its own (a boss fight's declared body)
        if (owners.has(name) || (borrowed ? spawn !== undefined ? spawn.brain !== null : !nativeActors.includes(name) && ![...runtime?.homes ?? [], ...runtime?.bosses ?? [], ...runtime?.actors ?? []].some(value => value.id === name)
          : spawn?.brain !== null)) throw new Error('Decision actor has two controllers');
        const body = requireValue(sim.entities.get(name), 'absent actor');
        if (bodies.has(body)) throw new Error('Decision body has two controllers');
        bodies.add(body);
        owners.add(name); this.fieldActors.add(handle); sim.registerStrikeCatalogue(name, abilityStrikes(this.strikes, source.rows.species.find(value => value.id === spawn?.species)?.abilities));
      }
      if (row.commands.some(name => ['impulse', 'weather'].includes(name)) || (row.commands.includes('spawn') && sim.adds === undefined)) throw new Error('Decision mechanic has no admitted platform row owner');
      if ((Object.keys(row.bodies ?? {}).length > 0 || Object.keys(row.colliders ?? {}).length > 0) && bodyOps === undefined) throw new Error('Decision body requires its body authority');
      if (row.commands.some(name => name === 'grant' || name === 'reward') && facts === undefined) throw new Error('Decision grant requires the authoritative ledger fact port');
      const binding = row.binding;
      // a binding variant this reader does not know (a newer format's) is refused, never read as another
      if (!DECISION_BINDINGS.some(kind => kind in binding)) throw new Error(`Decision binding ${Object.keys(binding).join(', ')} has no reader`);
      const encounter = 'encounter' in binding ? requireValue(source.encounters.find(value => value.id === binding.encounter), 'encounter binding') : undefined;
      if ('quest' in binding && !quest?.quests.some(value => value.def.id === binding.quest)) throw new Error('Decision quest binding missing');
      if ('zone' in binding && !this.registries.zones?.has(binding.zone)) throw new Error('Decision zone binding missing');
      if ('happening' in binding && quest?.declaresHappening(binding.happening) !== true) throw new Error(`Decision happening binding missing: ${binding.happening}`);
      const self = encounter === undefined ? ('spawnGroup' in binding ? actorIds[0] ?? 0 : 'brain' in binding ? requireValue(this.names.get(binding.brain), 'brain hook actor') : 0)
        : requireValue(this.names.get(encounter.entity), 'encounter actor');
      if (self > 0 && !actorIds.includes(self)) throw new Error('Decision encounter does not own its actor');
      const bytes = requireValue(assets.get(row.module.slice('blobs/wasm/'.length, -'.wasm'.length)), 'module bytes');
      admitScriptContract(bytes, decisionContract(row)); modules.set(row.module, bytes);
      scripts.push({ ...simDecisionRow(row), state: [...row.state], ids: map.ids, reads: row.reads.filter(readName), lists: row.reads.filter(listName) });
      if (row.inputs === true) this.inputBindings.push({ id: index + 1, self, actors: actorIds });
      return { id: index + 1, script: row.id, self, actors: actorIds, instance: 0 };
    });
    const world: DecisionWorld = { player: DECISION_PLAYER_HANDLE, enter: context => { this.enter(context); }, read: (op, a, b, context) => this.read(op, a, b, context), list: (op, a, b, out) => this.list(op, a, b, out),
      prepare: (commands, context) => this.prepare(commands, context), failed: (mode, context, reason) => {
        onDisabled?.({ module: context.script.module, entity: `binding:${context.binding.id}`, reason, failures: 3 });
        if (mode === 'hold') return;
        const binding = this.rows.find(row => row.id === context.script.id)?.binding;
        // A brain hook never held the body: its brain keeps driving it.
        if (binding === undefined || !('brain' in binding)) for (const actor of context.binding.actors) this.stop(actor, true);
        if (mode === 'reset' && binding !== undefined && 'encounter' in binding) this.encounters.get(binding.encounter)?.retry();
      } };
    // CC59: the platform fuel ceilings; a guest past them is refused, and after three refusals stopped and reported.
    this.host = new DecisionHost({ scripts, bindings, modules, seed: [source.identity.seed >>> 0, 0], world,
      limits: { fuelPerCall: SCRIPT_LIMITS.fuelPerCall, fuelPerTick: SCRIPT_LIMITS.fuelPerTick } });
    for (const binding of bindings) { this.enabled.set(binding.id, false); this.host.setEnabled(binding.id, false); }
    for (const row of source.state.shared.filter(field => field.type !== 'string' && field.privacy === 'public')) for (const actor of this.fieldActors) {
      const body = requireValue(this.actor(actor), 'field actor'), borrowed = sim.borrowedActors?.has(requireValue(this.actors.get(actor), 'field actor')) === true;
      const value = borrowed ? body.mem[row.name] ?? Number(row.default) : Number(row.default);
      this.validateField(row.id, value);
      const values = this.fields.get(actor) ?? new Map<number, number>(); values.set(row.id, value); this.fields.set(actor, values);
      if (borrowed) body.mem[row.name] = value;
    }
    sim.scope.onDispose(sim.flags.onChange((name, on) => { const flag = this.registries.flags?.get(name); if (flag !== undefined) this.publish([12, flag, Number(on), 0, 0, 0]); }));
    sim.events.on('damage.dealt', ({ req, dealt }) => {
      const actor = this.combatHandle(req.target.id); if (actor === undefined) return;
      const by = req.source === 'env' ? 0 : this.combatHandle(req.source.id) ?? 0;
      this.publish([7, actor, by, dealt, this.read(5, actor, 0), 0], req.sourceTags);
      if (by > 0) { const strike = this.striking.get(by); if (strike !== undefined) strike.hit = true; }
    }, sim.scope);
    sim.events.on('creature.part-broken', ({ actor, index }) => { const handle = this.combatHandle(actor.id); if (handle !== undefined) this.publish([19, handle, index, 0, 0, 0]); }, sim.scope);
    // H25 (W27): a cell that slept tells every decision how long, once; timers keep counting sim ticks
    sim.events.on('world.slept', ({ seconds }) => { this.host.wake(seconds); }, sim.scope);
    // HOST-AUDIT HA20: a foe noticed, saw or lost a player (`actors/senses`): [actor, player seat] to the rows subscribed
    for (const [name, kind] of [['senses.noticed', SCRIPT_EVENTS['senses.noticed']], ['senses.seen', SCRIPT_EVENTS['senses.seen']], ['senses.lost', SCRIPT_EVENTS['senses.lost']]] as const) {
      sim.events.on(name, ({ actor, player }) => { const handle = this.combatHandle(actor); if (handle !== undefined) this.publish([kind, handle, this.combatHandle(player) ?? 0, 0, 0, 0]); }, sim.scope);
    }
    // HOST-AUDIT HA9: the climate's state turns and strikes, by the weather catalogue's handles (a row's states, cells and
    // strikes follow its rows): [row, state, cell or 0] and [row, strike, x, z] to the rows subscribed
    const weather = (name: string): number | undefined => this.registries.weather?.get(name);
    sim.events.on('weather:state', ({ row, state, cell }) => {
      const at = weather(row), to = weather(state), inside = cell === undefined ? 0 : weather(cell);
      if (at !== undefined && to !== undefined && inside !== undefined) this.publish([SCRIPT_EVENTS['weather:state'], at, to, inside, 0, 0]);
    }, sim.scope);
    sim.events.on('weather:strike', ({ row, strike, at: [x, z] }) => {
      const at = weather(row), what = weather(strike);
      if (at !== undefined && what !== undefined) this.publish([SCRIPT_EVENTS['weather:strike'], at, what, x, z, 0]);
    }, sim.scope);
    sim.events.on('actor.died', ({ actor, req }) => { const handle = this.combatHandle(actor.id); if (handle !== undefined) this.publish([9, handle, req.source === 'env' ? 0 : this.combatHandle(req.source.id) ?? 0, 0, 0, 0]); }, sim.scope);
    sim.onStep('decision.declared', () => { this.events = []; this.dealing = undefined; this.lifecycle(); this.seatInputs(sim.state.tick); this.host.step(sim.state.tick); this.dealing = undefined; this.stepMoves(); }, {
      snapshot: () => this.snapshot(), restore: value => this.restore(value),
    });
    sim.onStep('decision.observations', () => this.observe(), undefined, 'afterBodies');
    if (!restoring) this.lifecycle();
  }
  /** WASM-HOST H8 (W28): before a step, each active `inputs` binding sees up to eight seats nearest its body, the nearest
   *  first as its target (the player handle), and their input edges this tick; a seat that left keeps no handle. */
  private seatInputs(tick: number): void {
    if (this.inputBindings.length === 0) return;
    const players = this.sim.seats?.() ?? [], present = new Set(players.map(row => row.id)), edges = new Map<string, ScriptEdgeV2[]>();
    for (const id of this.seatHandles.keys()) if (!present.has(id)) this.seatHandles.delete(id);
    this.seatEdges.keep(present);
    for (const row of players) { const out: ScriptEdgeV2[] = []; this.seatEdges.read(tick, row.id, this.sim.seatInput?.(row.id), out); edges.set(row.id, out); }
    for (const binding of this.inputBindings) {
      if (this.enabled.get(binding.id) !== true) continue;
      const handle = binding.self > 0 ? binding.self : binding.actors[0], at = handle === undefined || handle === DECISION_PLAYER_HANDLE ? this.sim.player.position : this.position(handle);
      const seen = nearestSeatsV2(players, at, SCRIPT_SEATS_V2), handles = new Map<string, number>();
      for (const [index, seat] of seen.entries()) handles.set(seat.identity, index === 0 ? DECISION_PLAYER_HANDLE : this.seatHandle(seat.identity));
      const seats: Parameters<DecisionHost['seat']>[1][number][] = seen.map(seat => ({ handle: handles.get(seat.identity) ?? 0, x: seat.position.x, y: seat.position.y, z: seat.position.z, yaw: seat.yaw, atTick: tick }));
      const rows: Parameters<DecisionHost['input']>[1][number][] = seen.flatMap(seat => (edges.get(seat.identity) ?? []).map(edge => ({ player: handles.get(seat.identity) ?? 0,
        action: SCRIPT_INPUT_ACTIONS_V2[edge.action], phase: edge.phase, x: edge.x, y: edge.y, atTick: edge.claimedTick })));
      this.host.seat(binding.id, seats);
      if (rows.length > 0) this.host.input(binding.id, rows);
    }
  }
  /** A non-target seat's handle, below the player handle, kept while the seat stays. */
  private seatHandle(id: string): number {
    const held = this.seatHandles.get(id); if (held !== undefined) return held;
    const used = new Set(this.seatHandles.values());
    let handle = DECISION_PLAYER_HANDLE - 1; while (used.has(handle) || this.actors.has(handle)) handle--;
    this.seatHandles.set(id, handle); return handle;
  }
  private actor(handle: number) { const name = requireValue(this.actors.get(handle), 'unknown actor'); return handle === DECISION_PLAYER_HANDLE ? undefined : requireValue(this.sim.entities.get(name), 'absent actor'); }
  /** OF25a: a binding's script deals with the player nearest its own creature (an encounter's boss, else its first actor). */
  private enter(context: DecisionContext): void {
    this.dealing = undefined;
    const nearest = this.sim.nearestPlayer; if (nearest === undefined) return;
    const { self, actors } = context.binding, handle = self > 0 ? self : actors[0];
    if (handle === undefined || handle === DECISION_PLAYER_HANDLE) return;
    const name = this.actors.get(handle), body = name === undefined ? undefined : this.sim.entities.get(name);
    if (body !== undefined) this.dealing = nearest(body.position);
  }
  /** The player the running binding deals with; between bindings, the host's. */
  private get player(): DecisionRuntime['player'] { return this.dealing ?? this.sim.player; }
  /** MZ20: who a strike at `handle` lands on. The player handle is the player this binding deals with
   *  (OF25a: nearest its creature, or nearest `near` for a move's strike outside the script's call), never the id the
   *  handle table took at install: on a server of two that was always the first player, so a boss struck only at them. */
  private targetId(handle: number, near?: { x: number; y: number; z: number }): string {
    if (handle !== DECISION_PLAYER_HANDLE) return requireValue(this.actors.get(handle), 'strike target');
    const nearest = near === undefined ? undefined : this.sim.nearestPlayer?.(near);
    return (nearest ?? this.player).id;
  }
  private combatHandle(id: string): number | undefined {
    for (const [handle, name] of this.actors) if (this.sim.borrowedActors?.has(name) === true && this.sim.entities.get(name)?.combatActor().id === id) return handle;
    // A retained-body binding shares the world's events but lends only its own body.
    // A catalogue identity alone is not authority to sample another binding's actor.
    if (id === this.sim.player.id || this.sim.isPlayer?.(id) === true) return DECISION_PLAYER_HANDLE;
    return this.sim.entities.has(id) ? this.names.get(id) : undefined;
  }
  private position(handle: number) { return handle === DECISION_PLAYER_HANDLE ? this.player.position : requireValue(this.actor(handle), 'actor position').position; }
  private name(kind: keyof DecisionRegistries, id: number): string { return requireValue(inverse(this.registries[kind]).get(id), `undeclared ${kind}`); }
  private inside(zone: string, actor: number): boolean {
    const rows = this.source.quests.triggers, count = rows.length;
    let row: Shardfile['quests']['triggers'][number] | undefined;
    for (let index = 0; index < count; index++) {
      const candidate = requireValue(rows[index], 'decision zone row');
      if (candidate.kind === 'region' && candidate.id === zone) { row = candidate; break; }
    }
    if (row?.kind !== 'region') throw new Error('Missing decision zone');
    // A declared body that is not standing (a camp body not stood, or retired until it returns) is outside every
    // region: it has no place, and asking for one threw out of the whole step.
    if (actor !== DECISION_PLAYER_HANDLE && !this.sim.entities.has(requireValue(this.actors.get(actor), 'unknown actor'))) return false;
    const point = this.position(actor); return Math.hypot(point.x - row.x, point.z - row.z) <= row.radius;
  }
  private read(op: number, a: number, b: number, _context?: DecisionContext): number {
    if (op >= SCRIPT_READS.bodyX && op <= SCRIPT_READS.playerIntent) return requireValue(this.bodies, 'body authority').read(op, a, b);
    if (op === 10) return Number(this.sim.flags.has(this.name('flags', a)));
    if (op === 17) { if (a !== DECISION_PLAYER_HANDLE) throw new Error('Decision player kind'); this.name('flags', b); return Number(this.playerFlags.has(b)); }
    if (op === 14) return Number(this.inside(this.name('zones', a), DECISION_PLAYER_HANDLE));
    if (op === SCRIPT_READS.worldLight) return this.sim.world?.light(this.position(a)) ?? 1;
    if (op === SCRIPT_READS.waterLevel) return this.sim.world?.waterLevel() ?? 0;
    if (op === SCRIPT_READS.weatherShare) {
      // HA9: the share is of a sky's state; a handle that names only a row, a cell or a strike is refused, not read as 0
      const name = this.name('weather', a);
      if (!this.source.rows.weather.some(row => 'states' in row && Array.isArray(row.states) && row.states.some((state: { readonly id: string }) => state.id === name))) throw new Error(`weatherShare reads a weather state, and ${name} is none`);
      return this.sim.world?.weatherShare(name) ?? 0;
    }
    if (op === SCRIPT_READS.night) return Number(this.sim.world?.night() ?? false);
    if (op === SCRIPT_READS.weatherChannel) return this.sim.world?.weatherChannel?.(requireValue(WEATHER_CHANNELS[a], 'weather channel')) ?? 0;
    if (op === 18) {
      const name = this.name('spawns', a), members = this.spawnGroups.get(name) ?? [name];
      return members.reduce((count, id) => count + Number(this.sim.entities.get(id)?.alive === true), 0);
    }
    if (op === 9) {
      this.position(a); const binding = this.rows.find(row => row.id === _context?.script.id)?.binding;
      if (_context !== undefined && this.sim.borrowedControls?.get(_context.script.id)?.calm === true) return 0;
      if (binding !== undefined && 'encounter' in binding) {
        const arena = requireValue(this.source.encounters.find(row => row.id === binding.encounter), 'encounter').arena;
        const player = this.player.position;
        if (Math.hypot(player.x - arena.at[0], player.y - arena.at[1], player.z - arena.at[2]) > arena.radius) return 0;
      }
      return this.player.health.alive ? DECISION_PLAYER_HANDLE : 0;
    }
    if (op === 8 || op === 19) { const from = this.position(a), to = this.position(b); return op === 8 ? Math.hypot(to.x - from.x, to.z - from.z) : Math.atan2(to.x - from.x, to.z - from.z); }
    if (op === 13) return Number(this.inside(this.name('zones', b), a));
    const actor = this.actor(a), point = this.position(a);
    if (op === 1) return point.x; if (op === 2) return point.y; if (op === 3) return point.z;
    if (op === 4) return actor?.yaw ?? this.player.yaw;
    if (op === 5) return actor === undefined ? this.player.health.attributes.health / this.player.health.attributes.maxHealth : actor.hp / actor.maxHp;
    if (op === 6) return Number(actor?.alive ?? this.player.health.alive);
    if (op === 7) return this.fieldValue(a, b);
    if (op === 15) return Number(this.motions.has(a));
    if (op === 16) return ['idle', 'windup', 'active', 'recover', 'cooldown'].indexOf(this.sim.strikes.get(requireValue(this.actors.get(a), 'strike actor'))?.state ?? 'idle');
    throw new Error('Decision read has no authoritative mechanic');
  }
  private list(op: number, a: number, b: number, output: Float64Array): number {
    if (op === SCRIPT_LISTS.declaredFloor) return requireValue(this.bodies, 'body authority').list(op, a, b, output);
    if (op === 6) {
      if (b < 0 || b > 10000) throw new Error('Radial query bounds');
      if (output.length < 2) return 0;
      output[0] = Math.sin(a) * b; output[1] = Math.cos(a) * b; return 2;
    }
    if (op === 3 || op === 4) {
      if (Math.abs(a) > 250 || Math.abs(b) > 250) throw new Error('Decision query outside cell');
      const y = this.sim.groundHeightAt(a, b);
      if (op === 3) { if (output.length === 0) return 0; output[0] = y; return 1; }
      const nav = requireValue(this.navigation, 'navigation owner'), point = nav.closestWalkable({ x: a, y, z: b });
      if (point === null || output.length < 3) return 0;
      output.set([point.x, point.y, point.z]); return 3;
    }
    if (op === 5) {
      const nav = requireValue(this.navigation, 'navigation owner'), points = nav.findPath(this.position(a), this.position(b), this.actor(a)?.dims.bodyRadius ?? this.player.motor.opts.radius, [], 128) ?? [];
      const count = Math.min(points.length, Math.floor(output.length / 3), 32);
      for (let i = 0; i < count; i++) { const point = points[i]; if (point !== undefined) output.set([point.x, point.y, point.z], i * 3); }
      return count * 3;
    }
    let handles: number[];
    if (op === 1) handles = [...this.actors.keys()].filter(actor => actor !== DECISION_PLAYER_HANDLE && this.inside(this.name('zones', a), actor));
    else if (op === 2) { if (b < 0) throw new Error('Invalid player radius'); handles = this.player.health.alive && this.position(a).distanceTo(this.player.position) <= b ? [DECISION_PLAYER_HANDLE] : []; }
    else throw new Error('Decision navigation requires an admitted navigation owner');
    handles.sort((left, right) => left - right); const count = Math.min(output.length, handles.length); for (let i = 0; i < count; i++) output[i] = handles[i] ?? 0; return count;
  }
  private owned(actor: number, context: DecisionContext): string {
    if (actor === DECISION_PLAYER_HANDLE || !context.binding.actors.includes(actor)) throw new Error('Decision actor ownership');
    const name = requireValue(this.actors.get(actor), 'missing actor'); requireValue(this.sim.entities.get(name), 'absent actor'); return name;
  }
  private validateField(field: number, value: number): void {
    const row = requireValue(this.source.state.shared.find(entry => entry.id === field && entry.privacy === 'public' && entry.type !== 'string'), 'public field');
    const low = row.min ?? (row.type === 'bool' ? 0 : row.type === 'i32' ? -2147483648 : -Number.MAX_VALUE);
    const high = row.max ?? (row.type === 'bool' ? 1 : row.type === 'i32' ? 2147483647 : Number.MAX_VALUE);
    if (!Number.isFinite(value) || value < low || value > high || (row.type !== 'f64' && !Number.isInteger(value))) throw new Error('Decision field bounds');
  }
  private fieldValue(actor: number, field: number): number {
    const body = this.actor(actor);
    const value = body !== undefined && this.sim.borrowedActors?.has(requireValue(this.actors.get(actor), 'field actor')) === true
      ? body.mem[requireValue(this.source.state.shared.find(row => row.id === field && row.privacy === 'public' && row.type !== 'string'), 'public field').name]
      : this.fields.get(actor)?.get(field);
    const result = requireValue(value, 'unavailable public field'); this.validateField(field, result); return result;
  }
  private writeField(actor: number, field: number, value: number): void {
    this.fields.get(actor)?.set(field, value);
    const body = this.actor(actor);
    if (body !== undefined && this.sim.borrowedActors?.has(requireValue(this.actors.get(actor), 'field actor')) === true)
      body.mem[requireValue(this.source.state.shared.find(row => row.id === field), 'public field').name] = value;
  }
  private moveStrike(actor: number, binding: number, move?: ActorMove) {
    if (move?.kind === 'dive' && move.strike !== undefined) return requireValue(this.strikes.get(move.strike), 'dive move strike');
    if (move?.kind === 'stalk' && move.ready.kind === 'range' && move.ready.strike !== undefined)
      return requireValue(this.strikes.get(move.ready.strike), 'range move strike');
    const active = this.striking.get(actor)?.strike;
    if (active !== undefined) return this.strikes.get(this.name('strikes', active));
    const name = this.actors.get(actor), initial = this.source.creatures.spawns.find(row => row.id === name)?.strike;
    if (initial !== null && initial !== undefined) return this.strikes.get(initial);
    const row = requireValue(this.rows[binding - 1], 'move binding'), names = Object.values(row.strikes);
    return names.length === 1 ? this.strikes.get(names[0] ?? '') : undefined;
  }
  private prepare(commands: readonly ScriptCommand[], context: DecisionContext) {
    const apply: (() => void)[] = [], bodyCommands: ScriptCommand[] = [];
    for (const command of commands) if (command[0] >= SCRIPT_COMMANDS['body.spawn'] && command[0] <= SCRIPT_COMMANDS['body.retire']) bodyCommands.push(command);
    // G566: one transaction; declared body commands validate before anything here commits, and apply in order with the rest
    const body = bodyCommands.length === 0 ? null : requireValue(this.bodies, 'body authority').prepare(bodyCommands);
    if (body !== null) apply.push(() => { body.commit(); });
    for (const [op, target, a, b, c] of commands) {
      if (op === 8 || (op >= SCRIPT_COMMANDS['body.spawn'] && op <= SCRIPT_COMMANDS['body.retire'])) continue; // Timers are the DecisionHost's transaction, not another clock.
      if (op === 4 && target === 0) {
        const scene = requireValue(this.sim.scene, 'scene field owner'); this.validateField(a, b);
        apply.push(() => { scene.write(a, b); }); continue;
      }
      if (op === 1 || op === 2 || op === 3 || op === 4) {
        const name = this.owned(target, context), actor = requireValue(this.sim.entities.get(name), 'actor');
        if (op === 3) { apply.push(() => this.stop(target)); continue; }
        if (op === 4) {
          this.validateField(a, b);
          apply.push(() => { this.writeField(target, a, b); }); continue;
        }
        if (b > 0) this.position(b);
        if (op === 1) {
          const row = requireValue(this.moves.find(value => value.id === this.name('moves', a)), 'move');
          if (('ground' in row && !row.ground && !actor.flying) || ((row.kind === 'stalk' || row.kind === 'dive' || row.kind === 'takeoff' || row.kind === 'ring-run') && b === 0)) throw new Error('Decision move body/target');
          if (row.kind === 'dive' && row.strike !== undefined && (!context.script.commands.includes('strike')
            || !Object.values(context.script.ids.strikes ?? {}).includes(requireValue(this.registries.strikes?.get(row.strike), 'dive strike')))) throw new Error('Dive strike is outside the binding capability');
          if (row.kind === 'stalk' && row.ready.kind === 'range' && this.moveStrike(target, context.binding.id, row) === undefined) throw new Error('Decision range move needs an unambiguous admitted strike');
          if (row.kind === 'burrow' || row.kind === 'surface') {
            const field = requireValue(this.source.state.shared.find(value => value.name === row.field && value.type === 'f64' && value.privacy === 'public'), 'move field');
            this.validateField(field.id, 0); this.validateField(field.id, 1);
          }
          if (![actor.position.x, actor.position.y, actor.position.z, actor.yaw].every(Number.isFinite)) throw new Error('Nonfinite move body');
          // Capture the starting pose on the commit step, not during validation one body step earlier.
          apply.push(() => { const runner = new ActorMoveRunner(row, actor); this.motions.set(target, { move: a, target: b, runner, binding: context.binding.id }); this.events.push({ kind: 'move', actor: target, id: a, target: b }); });
        } else {
          this.name('strikes', a); if (b === 0) throw new Error('Decision strike requires a target');
          const struck = this.targetId(b);
          apply.push(() => { if (this.sim.startDeclaredStrike(name, struck, this.name('strikes', a))) {
            this.striking.set(target, { strike: a, target: b, binding: context.binding.id, hit: false }); this.events.push({ kind: 'strike', actor: target, id: a, target: b });
          } else this.host.enqueue(context.binding.id, [11, target, a, 0, 0, 0]); });
        }
      } else if (op === 7) {
        const flag = this.name('flags', a); if (b !== 0 && b !== 1) throw new Error('Decision flag bounds');
        if (target !== 0 && (target !== DECISION_PLAYER_HANDLE || !context.observed.has(target))) throw new Error('Decision player flag authority');
        apply.push(() => { if (target === 0) this.sim.flags.set(flag, b === 1); else if (b === 1) this.playerFlags.add(a); else this.playerFlags.delete(a); });
      } else if (op === 9) {
        // HOST-AUDIT HA19: a signal is also the named event an `event` goal counts, for each player in the room
        const signal = this.name('signals', a); apply.push(() => { this.publish([13, a, b, context.binding.self, 0, 0]); this.quest?.goal(undefined, 'event', signal); });
      } else if (op === 10 || op === 11) {
        const fact = this.name(op === 10 ? 'facts' : 'rewards', a), grant = requireValue(this.fact, 'ledger authority');
        if (target !== 0 && (target !== DECISION_PLAYER_HANDLE || !context.observed.has(target))) throw new Error('Decision ledger player authority');
        const player = this.player.id;
        apply.push(() => { const key = `decision:${context.binding.id}:${target}:${fact}`; if (!this.sim.slots.ledgerDedupe.includes(key)) { this.sim.slots.ledgerDedupe.push(key); grant(fact, player); } });
      } else if (op === 12) {
        const cue = this.name('cues', a); if (target > 0) this.position(target);
        // H22: the cue reaches the pages as a view call where its actor stands (nowhere for 0)
        apply.push(() => { this.events.push({ kind: 'cue', actor: target, id: a, target: 0 }); const at = target > 0 ? this.position(target) : null; this.sim.say?.(decisionCueWord(cue), at === null ? [] : [at.x, at.y, at.z]); });
      } else if (op === 13) {
        const channel = this.name('channels', a); apply.push(() => { this.channels.set(a, b); this.sim.say?.(decisionChannelWord(channel), [b]); });
      } else if (op === SCRIPT_COMMANDS.lockable) {
        const actor = requireValue(this.sim.entities.get(this.owned(target, context)), 'lockable actor');
        apply.push(() => { this.locks.set(target, a === 1); actor.lockOverride = a === 1; });
      } else if (op === SCRIPT_COMMANDS.actorChannel) {
        const actor = requireValue(this.sim.entities.get(this.owned(target, context)), 'channel actor');
        if (a >= actor.channelCount) throw new Error('Decision actor channel is not declared');
        apply.push(() => { const values = this.actorChannels.get(target) ?? new Map<number, number>(); values.set(a, b); this.actorChannels.set(target, values); actor.channels[a] = b; });
      } else if (op === SCRIPT_COMMANDS.spawn) {
        // CC59c: `spawn` calls a phase's adds (one row, or every member of a group) out before their phase
        const adds = requireValue(this.sim.adds, 'encounter adds'), name = this.name('spawns', a), members = this.spawnGroups.get(name) ?? [name];
        if (!members.every(id => adds.has(id))) throw new Error('Decision spawn names only encounter adds');
        apply.push(() => { for (const id of members) adds.call(id); });
      } else if (op === SCRIPT_COMMANDS.ability) {
        const actor = requireValue(this.sim.entities.get(this.owned(target, context)), 'ability actor'), strike = this.name('strikes', a);
        apply.push(() => { actor.nextAbility = strike; });
      } else if (op === SCRIPT_COMMANDS.despawn) {
        // AC6 (Q-CC48): `despawn` [own actor, the owned actor that takes its place or 0]; the arrival keeps the hp %
        const form = requireValue(this.sim.entities.get(this.owned(target, context)), 'despawn actor');
        const next = a === 0 ? undefined : requireValue(this.sim.entities.get(this.owned(a, context)), 'despawn form');
        if (next === form) throw new Error('Decision despawn names its own form');
        apply.push(() => { this.despawn(target, form, a, next); });
      } else if (op === SCRIPT_COMMANDS.heal) {
        const actor = requireValue(this.sim.entities.get(this.owned(target, context)), 'heal actor');
        apply.push(() => { if (actor.alive) actor.hp = Math.min(actor.maxHp, actor.hp + a); });
      } else if (op === SCRIPT_COMMANDS.pull || op === SCRIPT_COMMANDS.root) {
        const verbs = requireValue(this.sim.playerVerbs, 'player motion owner');
        if (target !== DECISION_PLAYER_HANDLE || !context.observed.has(target)) throw new Error('Decision player verb authority');
        const player = this.player.id;
        if (op === SCRIPT_COMMANDS.pull) {
          const actor = requireValue(this.sim.entities.get(this.owned(b, context)), 'pull actor');
          apply.push(() => { verbs.pull(player, actor.position.x, actor.position.z, a); });
        } else {
          const self = context.binding.self > 0 ? this.actor(context.binding.self) : undefined;
          const source = self?.combatActor() ?? this.player.health;
          apply.push(() => { verbs.root(player, a, source); });
        }
      } else if (op === SCRIPT_COMMANDS['camp.goal'] || op === SCRIPT_COMMANDS['camp.centre']) {
        // HOST-AUDIT HA15: a camp is named among the row's spawns; neither command moves a body or holds its brain
        const camps = requireValue(this.sim.camps, 'camp owner'), name = this.name('spawns', target);
        const camp = requireValue(this.source.creatures.camps?.find(row => row.id === name), 'decision camp');
        if (!Number.isFinite(a) || !Number.isFinite(b) || (op === SCRIPT_COMMANDS['camp.goal'] && !(c >= 0 && Number.isFinite(c)))) throw new Error('Decision camp place');
        if (op === SCRIPT_COMMANDS['camp.goal']) apply.push(() => { camps.goal(camp.id, c === 0 ? null : { x: a, z: b, r: c }); });
        // the herd is resolved while the batch is checked, so a camp standing none refuses the batch before anything applies
        else { if (camp.group === undefined) throw new Error(`Decision camp ${camp.id} has no group to centre`); const centre = camps.centre(camp.id); apply.push(() => { centre(a, b); }); }
      } else if (op === 15) {
        const binding = requireValue(this.rows.find(row => row.id === context.script.id), 'binding').binding;
        if (!('encounter' in binding)) throw new Error('Decision encounter ownership');
        const encounter = requireValue(this.encounters.get(binding.encounter), 'encounter');
        encounter.validateDecision(a, b); apply.push(() => { encounter.applyDecision(a, b); });
      } else throw new Error('Decision command has no admitted mechanic');
    }
    return { commit: () => { for (const commit of apply) commit(); } };
  }
  /** AC6: `body` leaves the world (no death, credit or loot, as an absent spawn); `next`, when named, stands where it
   *  stood, facing its way, at the same share of its own max hp. A body already out, or dead, swaps nothing. */
  private despawn(handle: number, body: AnimalSim, nextHandle: number, next: AnimalSim | undefined): void {
    if (this.absent.has(handle) || !body.alive) return;
    if (next !== undefined) {
      const share = body.hp / body.maxHp;
      next.place(body.position.x, body.position.z, body.yaw, body.position.y); next.alive = false; next.revive();
      next.hp = Math.max(1, Math.round(share * next.maxHp)); Object.assign(next, { hidden: false }); next.airborne = false; next.motor?.resetAt?.(next.position);
      this.absent.delete(nextHandle);
    }
    this.stop(handle, true);
    // airborne: no ground follow draws a held form back up into the world
    Object.assign(body, { hidden: true }); body.alive = false; body.place(body.position.x, body.position.z, body.yaw, ABSENT_Y); body.airborne = true; body.motor?.resetAt?.(body.position);
    this.absent.add(handle);
  }
  private stop(actor: number, reset = false): void {
    this.motions.delete(actor);
    const name = this.actors.get(actor), body = name === undefined ? undefined : this.sim.entities.get(name);
    body?.setMotion(body.yaw, 0);
    if (body !== undefined) body.airborne = false;
    const runner = name === undefined ? undefined : this.sim.strikes.get(name);
    if (reset || runner?.state === 'windup') { this.striking.delete(actor); body?.cancelAttack(); runner?.cancel(); }
  }
  private lifecycle(): void {
    for (let index = 0; index < this.rows.length; index++) {
      const row = requireValue(this.rows[index], 'decision row');
      const binding = row.binding;
      const control = this.sim.borrowedControls?.get(row.id);
      const active = control === undefined ? 'shard' in binding || 'spawnGroup' in binding || 'brain' in binding || ('encounter' in binding ? this.encounters.get(binding.encounter)?.boss.state === 'fight'
        : 'quest' in binding ? (this.quest?.quests.some(value => value.def.id === binding.quest && value.isStarted && !value.isComplete) ?? false)
        : 'happening' in binding ? (this.quest?.happening(binding.happening) ?? false)
        : 'zone' in binding ? this.inside(binding.zone, DECISION_PLAYER_HANDLE) : false) : control.fighting;
      const id = index + 1;
      // HOST-AUDIT HA18: a `scripted` fight's row also runs while its fight waits (armed or dormant), so its begin verb can
      // start it; it hears `start` when the fight begins and `stop` when it ends, as any encounter row does
      const waits = !active && control === undefined && 'encounter' in binding && this.waitsForRow(binding.encounter);
      const on = active || waits, wasOn = this.enabled.get(id) ?? false, wasActive = wasOn && !this.waiting.has(id);
      if (waits) this.waiting.add(id); else this.waiting.delete(id);
      if (wasActive === active) { if (wasOn !== on) { this.enabled.set(id, on); this.host.setEnabled(id, on); } continue; }
      // a fight's end cancels the row's uncommitted work and timers as before, even when it waits again at once
      this.enabled.set(id, on); this.host.setEnabled(id, active); if (on && !active) this.host.setEnabled(id, true);
      if (!active) for (const handle of Object.values(decisionBindingMap(row, this.registries).ids.actors ?? {})) this.stop(handle, true);
      if (active) this.host.enqueue(id, [1, 0, 0, 0, 0, 0]);
      this.host.enqueue(id, [active ? 15 : 16, DECISION_PLAYER_HANDLE, 0, 0, 0, 0]);
      if (!active) this.host.enqueue(id, [18, 0, 0, 0, 0, 0]);
    }
  }
  /** HOST-AUDIT HA18: a `scripted` encounter whose fight waits (armed or dormant) for its decision row's begin verb. */
  private waitsForRow(id: string): boolean {
    if (this.source.encounters.find(row => row.id === id)?.scripted !== true) return false;
    const state = this.encounters.get(id)?.boss.state;
    return state === 'armed' || state === 'dormant';
  }
  private stepMoves(): void {
    for (const [handle, motion] of this.motions) {
      const actor = this.actor(handle); if (actor === undefined || !actor.alive) { this.stop(handle, true); continue; }
      const target = motion.target === 0 ? undefined : this.position(motion.target);
      const row = requireValue(this.moves.find(value => value.id === this.name('moves', motion.move)), 'move');
      const strike = this.moveStrike(handle, motion.binding, row);
      const perch = row.kind === 'takeoff' || row.kind === 'perch' ? requireValue(this.spots.get(row.perch), 'move perch') : undefined;
      const field = row.kind === 'burrow' || row.kind === 'surface' ? this.registries.fields?.get(row.field) : undefined;
      const destination = row.kind === 'leap' ? (row.to.kind === 'spot' ? requireValue(this.spots.get(row.to.spot), 'leap spot') : undefined)
        : row.kind !== 'relocate' ? undefined : row.point.kind === 'spot'
        ? requireValue(this.spots.get(row.point.spot), 'move location')
        : { x: this.fieldValue(handle, requireValue(this.registries.fields?.get(row.point.x), 'move x field')),
          z: this.fieldValue(handle, requireValue(this.registries.fields?.get(row.point.z), 'move z field')) };
      const controls = row.kind !== 'steer' ? undefined : {
        yaw: this.fieldValue(handle, requireValue(this.registries.fields?.get(row.fields.yaw), 'move yaw field')),
        speed: this.fieldValue(handle, requireValue(this.registries.fields?.get(row.fields.speed), 'move speed field')),
        turn: this.fieldValue(handle, requireValue(this.registries.fields?.get(row.fields.turn), 'move turn field')),
      };
      const result = motion.runner.step({ body: actor, ...(perch === undefined ? {} : { perch }), ...(target === undefined ? {} : { target, reach: canReach(actor, target, this.sim.physics) }), ...(strike === undefined ? {} : { range: strike.range }),
        ...(field === undefined ? {} : { field: this.fieldValue(handle, field) }), ...(destination === undefined ? {} : { destination }), ...(controls === undefined ? {} : { controls }) });
      if (result.placement !== undefined) { const placement = result.placement; actor.place(placement.x, placement.z, placement.yaw, placement.y); }
      // CC17b: a leap owns the body's height while it flies; its landing hands it back to the ground follow
      if (row.kind === 'leap') actor.airborne = result.placement !== undefined && result.done === undefined;
      if (result.steering !== undefined) { const steer = result.steering; if (steer.ground) actor.setMotion(steer.yaw, steer.speed, steer.turn); else actor.fly(steer.yaw, steer.speed, steer.altitude, steer.turn); }
      const control = this.sim.borrowedControls?.get(requireValue(this.rows[motion.binding - 1], 'move binding').id);
      if (control?.leanField !== undefined) actor.mem[control.leanField] = result.bank ?? 0;
      if (result.field !== undefined) { const id = requireValue(this.registries.fields?.get(result.field.id), 'move field'); this.writeField(handle, id, result.field.value); }
      if (result.strike !== undefined && motion.target > 0) {
        const strikeId = requireValue(this.registries.strikes?.get(result.strike), 'dive strike');
        if (this.sim.startDeclaredStrike(requireValue(this.actors.get(handle), 'move strike actor'), this.targetId(motion.target, actor.position), result.strike))
          this.striking.set(handle, { strike: strikeId, target: motion.target, binding: motion.binding, hit: false });
        else this.host.enqueue(motion.binding, [11, handle, strikeId, 0, 0, 0]);
      }
      if (result.done !== undefined) { actor.setMotion(actor.yaw, 0); this.motions.delete(handle); this.host.enqueue(motion.binding, [10, handle, motion.move, Number(result.done), 0, 0]); }
    }
  }
  // Native map visitors retain insertion/deletion order without allocating
  // entry tuples on every fixed tick. Each owner installs its callbacks once.
  private readonly observeStrike = (strike: Strike, handle: number): void => {
    const runner = this.sim.strikes.get(requireValue(this.actors.get(handle), 'strike actor'));
    if (runner?.busy === true) return;
    this.striking.delete(handle); this.host.enqueue(strike.binding, [11, handle, strike.strike, Number(strike.hit), 0, 0]);
  };
  private readonly observeEncounter = (encounter: DecisionEncounter, id: string): void => {
    const before = this.phases.get(id) ?? 0, phase = encounter.boss.phase;
    this.phases.set(id, phase); if (phase !== before) { const row = requireValue(this.source.encounters.find(value => value.id === id), 'encounter'); this.publish([8, requireValue(this.names.get(row.entity), 'encounter actor'), phase, 0, 0, 0]); }
  };
  private observe(): void {
    this.striking.forEach(this.observeStrike);
    for (const region of this.source.quests.triggers) {
      if (region.kind !== 'region') continue;
      const zone = requireValue(this.registries.zones?.get(region.id), 'zone');
      let keys = this.regionKeys.get(region);
      if (keys === undefined || keys.zone !== zone) {
        keys = { zone, actors: this.actorHandles.map(actor => ({ actor, key: `${zone}:${actor}` })) };
        this.regionKeys.set(region, keys);
      }
      for (const { actor, key } of keys.actors) {
        const inside = this.inside(region.id, actor), before = this.zones.has(key);
        if (before === inside) continue;
        if (inside) this.zones.add(key); else this.zones.delete(key);
        this.publish([inside ? 4 : 5, zone, actor, 0, 0, 0]);
      }
    }
    for (let index = 0; index < this.rows.length; index++) {
      const row = requireValue(this.rows[index], 'decision row');
      const control = this.sim.borrowedControls?.get(row.id);
      if (control === undefined) continue;
      const before = this.phases.get(row.id) ?? 0; this.phases.set(row.id, control.phase);
      if (control.phase !== before) for (const name of Object.values(row.actors))
        this.host.enqueue(index + 1, [8, requireValue(this.names.get(name), 'threshold actor'), control.phase, 0, 0, 0]);
    }
    this.encounters.forEach(this.observeEncounter);
    if (this.movers !== undefined) for (const event of this.movers.drainEndEvents()) { const signal = this.registries.signals?.get(event.mover); if (signal !== undefined) this.publish([13, signal, Number(event.atEnd), 0, 0, 0]); }
  }
  /** Existing combat/interactions feed this queue; events never execute Wasm synchronously. */
  publish(event: ScriptEvent, tags?: readonly string[]): void {
    for (const [id, active] of this.enabled) {
      const row = this.rows[id - 1];
      if (row !== undefined && ('spawnGroup' in row.binding || 'brain' in row.binding) && [7, 8, 9, 19].includes(event[0])
        && !Object.values(decisionBindingMap(row, this.registries).ids.actors ?? {}).includes(event[1])) continue;
      if (!active) continue;
      // CC59: a hit's last slot is the mask of this row's `tags` the hit carried, bit i for the i-th alias in order.
      if (event[0] === 7 && tags !== undefined && row?.tags !== undefined) {
        const declared = row.tags, mask = Object.keys(declared).sort().reduce((bits, alias, bit) => tags.includes(declared[alias] ?? '') ? bits | (1 << bit) : bits, 0);
        this.host.enqueue(id, [event[0], event[1], event[2], event[3], event[4], mask]);
      } else this.host.enqueue(id, event);
    }
  }
  /** A home replacement starts only its own logical stream; pack mates continue unchanged. */
  restartActor(actor: string): void {
    const handle = requireValue(this.names.get(actor), 'replacement actor');
    const index = this.rows.findIndex(row => 'spawnGroup' in row.binding && Object.values(row.actors).includes(actor));
    if (index === -1) throw new Error('Actor has no spawn-group binding');
    this.stop(handle, true); this.host.restart(index + 1); this.enabled.set(index + 1, false);
    for (const field of this.source.state.shared.filter(row => row.privacy === 'public' && row.type !== 'string')) this.writeField(handle, field.id, Number(field.default));
  }
  /** Borrowed views observe the same runner the fixed-step combat owner updates. A view cannot start/cancel a strike. */
  strikeObservation(actor: string): DecisionStrikeObservation {
    const handle = requireValue(this.names.get(actor), 'strike observation actor');
    if (!this.fieldActors.has(handle)) throw new Error('Decision strike observation needs its owned actor');
    let view = this.strikeViews.get(actor);
    if (view === undefined) {
      const runner = (): StrikeRunner => requireValue(this.sim.strikes.get(actor), 'strike observation runner');
      view = { get current() { return runner().spec; }, get state() { return runner().state; }, get aim() { return runner().yaw; },
        get windup() { return runner().through; } };
      this.strikeViews.set(actor, view);
    }
    return view;
  }
  /** Only the native picker may call this after verifying distance and LOS. */
  interact(id: string): boolean {
    const target = requireValue(this.registries.targets?.get(id), 'interaction target'); let routed = false;
    for (const [index, row] of this.rows.entries()) if (row.on.includes('interact') && Object.values(row.targets).includes(id) && this.enabled.get(index + 1) === true) {
      this.host.enqueue(index + 1, [6, target, DECISION_PLAYER_HANDLE, 0, 0, 0]); routed = true;
    }
    return routed;
  }
  publication(): DecisionPublication { return { tick: this.sim.state.tick,
    fields: [...this.fields].flatMap(([actor, rows]) => [...rows.keys()].map(field => ({ actor, field, value: this.fieldValue(actor, field) }))),
    channels: [...this.channels].map(([channel, value]) => ({ channel, value })), events: structuredClone(this.events) }; }
  private savedStrikes(): { actor: number; strike: number; target: number; binding: number; hit: boolean }[] {
    const rows: { actor: number; strike: number; target: number; binding: number; hit: boolean }[] = [];
    for (const [actor, strike] of this.striking) rows.push({ actor, ...strike });
    return rows;
  }
  /** Logical continuation only. Body, encounter and strike snapshots stay with their existing owners. */
  snapshot(): string { return JSON.stringify({ contract: this.contract, decision: this.host.snapshot(), enabled: [...this.enabled],
    fields: [...this.fields].flatMap(([actor, values]) => [...values.keys()].map(field => [actor, field, this.fieldValue(actor, field)])), channels: [...this.channels], playerFlags: [...this.playerFlags], zones: [...this.zones], phases: [...this.phases],
    moves: [...this.motions].map(([actor, motion]) => ({ actor, move: motion.move, target: motion.target, binding: motion.binding, state: motion.runner.snapshot() })),
    strikes: this.savedStrikes(), ...(this.locks.size === 0 ? {} : { locks: [...this.locks] }),
    ...(this.actorChannels.size === 0 ? {} : { actorChannels: [...this.actorChannels].flatMap(([actor, values]) => [...values].map(([index, value]) => [actor, index, value])) }),
    ...this.pendingAbilities(), ...(this.absent.size === 0 ? {} : { absent: [...this.absent].sort((x, y) => x - y) }),
    ...(this.waiting.size === 0 ? {} : { waiting: [...this.waiting].sort((x, y) => x - y) }) }); }
  private pendingAbilities(): { abilities?: [number, number][] } {
    const rows: [number, number][] = [];
    for (const handle of this.fieldActors) {
      const next = this.actor(handle)?.nextAbility;
      if (next !== null && next !== undefined) rows.push([handle, requireValue(this.registries.strikes?.get(next), 'pending ability')]);
    }
    return rows.length === 0 ? {} : { abilities: rows };
  }
  /** HOST-AUDIT HA19 (`questWasm`): the signal and observation names the quest table's step decisions fold into a module. */
  private foldedNames(): ReadonlySet<string> {
    const names = new Set<string>();
    for (const { decision } of this.source.quests.stepRules ?? []) if (decision !== undefined) for (const name of [...Object.keys(decision.signals), ...Object.keys(decision.observations)]) names.add(name);
    return names;
  }
  /** View-only channel programs may change without invalidating a retained body's logical save.
   * Registry identities and every mechanical declaration remain exact. Guests with channel/signal
   * capabilities, and owners with actual mover authority, retain the complete original contract. */
  private matchesContract(saved: string): boolean {
    // HOST-AUDIT HA18, HA29: an encounter's `flags` and `respawn` are no part of a decision save (encounterSaveContract.ts);
    // HA19 (`questWasm`): nor the quest table's servers row, nor the names a step decision folds into a brain's module
    if (sameSavedContract(saved, this.contract, savedQuestFoldContract(this.foldedNames()))) return true;
    if (this.sim.borrowedActors === undefined || this.movers !== undefined || this.rows.some(row =>
      Object.keys(row.channels).length > 0 || Object.keys(row.signals).length > 0
      || row.commands.some(command => command === 'channel' || command === 'signal')
      || row.on.some(event => event === 'channel' || event === 'signal'))) return false;
    const record = v.record(v.string(), v.unknown()), channels = v.optional(v.array(v.object({ id: v.string() })), []);
    const { channels: previousChannels, movers: _previousMovers, ...previous } = v.parse(record, JSON.parse(saved));
    const { channels: currentChannels, movers: _currentMovers, ...current } = v.parse(record, JSON.parse(this.contract));
    const previousIds = v.parse(channels, previousChannels).map(row => row.id), currentIds = v.parse(channels, currentChannels).map(row => row.id);
    return JSON.stringify(previousIds) === JSON.stringify(currentIds) && JSON.stringify(previous) === JSON.stringify(current);
  }
  /** A logical restore resumes the simulation's clock at its saved tick but carries no decision state (it is not
   *  portable progress): the fresh guests continue from that tick, so the next fixed step is consecutive. */
  continueAt(tick: number): void { this.host.restore({ ...this.host.snapshot(), tick }); this.dealing = undefined; }
  /** Validate the whole logical record before mutation; loading invokes no Wasm or gameplay edge. */
  restore(input: SimValue): void {
    if (typeof input !== 'string') throw new Error('Invalid decision continuation');
    const saved = v.parse(continuation, JSON.parse(input)); if (!this.matchesContract(saved.contract)) throw new Error('Incompatible decision continuation');
    const fields = new Map<number, Map<number, number>>();
    for (const [actor, field, value] of saved.fields) { this.position(actor); if (!this.fieldActors.has(actor)) throw new Error('Invalid public field owner'); this.validateField(field, value); const values = fields.get(actor) ?? new Map<number, number>(); if (values.has(field)) throw new Error('Duplicate decision field'); values.set(field, value); fields.set(actor, values); }
    const expectedFields = this.source.state.shared.filter(row => row.privacy === 'public' && row.type !== 'string').length;
    if (saved.fields.length !== this.fieldActors.size * expectedFields || [...fields.values()].some(values => values.size !== expectedFields)) throw new Error('Incomplete decision fields');
    if (new Set(saved.enabled.map(([id]) => id)).size !== this.rows.length || saved.enabled.length !== this.rows.length
      || saved.enabled.some(([id, on]) => id < 1 || id > this.rows.length || saved.decision.bindings.find(row => row.id === id)?.enabled !== on)
      || saved.waiting.some(id => !saved.enabled.some(([at, on]) => at === id && on))) throw new Error('Decision binding lifetime restore');
    if (new Set(saved.channels.map(([id]) => id)).size !== saved.channels.length || new Set(saved.playerFlags).size !== saved.playerFlags.length) throw new Error('Duplicate decision scalar');
    for (const [id] of saved.channels) this.name('channels', id);
    for (const id of saved.playerFlags) this.name('flags', id);
    if (new Set(saved.zones).size !== saved.zones.length || new Set(saved.phases.map(([id]) => id)).size !== saved.phases.length) throw new Error('Duplicate decision observation');
    const zoneKeys = new Set([...this.registries.zones?.values() ?? []].flatMap(zone => [...this.names.values()].map(actor => `${zone}:${actor}`)));
    if (saved.zones.some(key => !zoneKeys.has(key))) throw new Error('Invalid decision zone observation');
    for (const [id, phase] of saved.phases) {
      const borrowed = this.sim.borrowedControls?.has(id) === true;
      const encounter = this.source.encounters.find(row => row.id === id);
      if (borrowed ? phase > 255 : encounter === undefined || phase >= encounter.phases.length) throw new Error('Invalid decision phase observation');
    }
    const motions = new Map<number, Motion>();
    for (const motion of saved.moves) { const actor = requireValue(this.actor(motion.actor), 'move actor'), row = requireValue(this.moves.find(value => value.id === this.name('moves', motion.move)), 'move');
      const binding = requireValue(this.rows[motion.binding - 1], 'move binding'), ids = decisionBindingMap(binding, this.registries).ids;
      if (!Object.values(ids.actors ?? {}).includes(motion.actor) || !Object.values(ids.moves ?? {}).includes(motion.move) || motions.has(motion.actor)) throw new Error('Invalid decision move ownership');
      if (motion.target !== 0) this.position(motion.target);
      const runner = new ActorMoveRunner(row, actor); runner.restore(motion.state); motions.set(motion.actor, { ...motion, runner }); }
    if (new Set(saved.strikes.map(row => row.actor)).size !== saved.strikes.length) throw new Error('Duplicate decision strike');
    for (const [actor, strike] of saved.abilities) { if (!this.fieldActors.has(actor)) throw new Error('Invalid decision ability'); this.name('strikes', strike); }
    if (new Set(saved.absent).size !== saved.absent.length || saved.absent.some(actor => !this.fieldActors.has(actor))) throw new Error('Invalid decision absent form');
    if (new Set(saved.locks.map(([actor]) => actor)).size !== saved.locks.length || saved.locks.some(([actor]) => !this.fieldActors.has(actor))) throw new Error('Invalid decision lock');
    if (new Set(saved.actorChannels.map(([actor, index]) => `${actor}:${index}`)).size !== saved.actorChannels.length || saved.actorChannels.some(([actor]) => !this.fieldActors.has(actor))) throw new Error('Invalid decision actor channel');
    for (const strike of saved.strikes) {
      const binding = requireValue(this.rows[strike.binding - 1], 'strike binding'), ids = decisionBindingMap(binding, this.registries).ids;
      if (!Object.values(ids.actors ?? {}).includes(strike.actor) || !Object.values(ids.strikes ?? {}).includes(strike.strike)) throw new Error('Invalid decision strike ownership');
      this.position(strike.target);
    }
    this.host.restore(saved.decision); this.dealing = undefined;
    this.enabled.clear(); for (const [id, on] of saved.enabled) this.enabled.set(id, on);
    this.waiting.clear(); for (const id of saved.waiting) this.waiting.add(id);
    this.fields.clear(); for (const [id, values] of fields) this.fields.set(id, values);
    for (const [actor, values] of fields) for (const [field, value] of values) this.writeField(actor, field, value);
    this.channels.clear(); for (const [id, value] of saved.channels) this.channels.set(id, value);
    this.playerFlags.clear(); for (const id of saved.playerFlags) this.playerFlags.add(id);
    this.zones.clear(); for (const zone of saved.zones) this.zones.add(zone);
    this.phases.clear(); for (const [id, phase] of saved.phases) this.phases.set(id, phase);
    this.motions.clear(); for (const [actor, motion] of motions) this.motions.set(actor, motion);
    this.striking.clear(); for (const { actor, ...strike } of saved.strikes) this.striking.set(actor, strike);
    for (const handle of this.locks.keys()) { const body = this.actor(handle); if (body !== undefined) body.lockOverride = null; }
    this.locks.clear(); for (const [actor, on] of saved.locks) { this.locks.set(actor, on); const body = this.actor(actor); if (body !== undefined) body.lockOverride = on; }
    for (const handle of this.actorChannels.keys()) this.actor(handle)?.resetChannels();
    this.actorChannels.clear();
    for (const [actor, index, value] of saved.actorChannels) {
      const values = this.actorChannels.get(actor) ?? new Map<number, number>(); values.set(index, value); this.actorChannels.set(actor, values);
      const body = this.actor(actor); if (body !== undefined) body.channels[index] = value;
    }
    for (const handle of this.fieldActors) { const body = this.actor(handle); if (body !== undefined) body.nextAbility = null; }
    for (const [actor, strike] of saved.abilities) { const body = this.actor(actor); if (body !== undefined) body.nextAbility = this.name('strikes', strike); }
    for (const handle of this.absent) { const body = this.actor(handle); if (body !== undefined) Object.assign(body, { hidden: false }); }
    this.absent.clear(); for (const handle of saved.absent) { this.absent.add(handle); const body = this.actor(handle); if (body !== undefined) { Object.assign(body, { hidden: true }); body.airborne = true; } }
  }
}
