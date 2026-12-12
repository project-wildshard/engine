import * as v from 'valibot';
import { Euler, Quaternion, Vector3 } from 'three';
import { BossBrain, type BossSaved, type BossPresentation } from '../../../shared/engine/ai/BossBrain';
import type { AnimalSim } from '../../../shared/engine/entities/AnimalSim';
import type { SimHost, SimStrike, SimValue } from '../sim';
import type { DamageRequest } from '../../../shared/engine/combat/pipeline';
import { BossContenders } from './bossContenders';
import { sameSavedContract, savedEncounterRow } from '../../../shared/engine/sim/encounterSaveContract';
import { NO_MOMENTS, publishEncounter } from '../../../shared/engine/sim/encounterRows';
import type { ArenaPlace, EncounterFight, Modifier, PhaseFight } from '@wildshard/format/bossArena';
import { fnv1a32 } from '@wildshard/format/seededRng';
import { FIXED_STEP } from '../../../shared/engine/core/fixedStep';

/** One ordered phase: health threshold, steering and a presentation caption, authored without callbacks. */
export interface EncounterPhase extends PhaseFight { at: number; name: string; caption: string; speed: number; stopDistance: number; turnRate: number }
/** Elite and boss fights share this data table; zero intro and one phase describes the simple elite. */
export interface PhaseEncounterSpec extends EncounterFight {
  id: string; entity: string; kind: 'elite' | 'boss'; panel: string | null; name: string; title: string; retry: string;
  arena: { at: readonly [number, number, number]; radius: number; bounds?: EncounterBounds } & ArenaPlace; intro: number; introShort: number;
  respawn: { at: readonly [number, number, number]; yaw: number }; phases: readonly EncounterPhase[];
  /** OF34b: how the fight starts (absent: `placed`), and whether the boss's blows skip the fight cap. */
  start?: EncounterStart; capExempt?: true;
  /** HOST-AUDIT HA18 (format 0.110, read loosely until the pin): the world flags the fight reads and writes. `wake`: it
   *  waits dormant (a spawned boss out of the world) until the flag holds, then arms, on that very step; `won`: raised as it
   *  is won, cleared once its body stands again. */
  flags?: EncounterFlags;
}
/** HA18: an encounter's own world flags (`PhaseEncounterSpec.flags`). */
export interface EncounterFlags { readonly wake?: string; readonly won?: string }
/** ONE-FORMAT OF34a/OF34b (J420 (1)): `placed` stands from load (as before); `spawned` has no body until a player enters the
 *  arena; `resident` fights from the first player blow, wherever it stands. */
export type EncounterStart = 'placed' | 'spawned' | 'resident';
/** `room`: the fight resets once every contender has left the arena; `open`: once the boss is drawn past its radius. */
export type EncounterBounds = 'room' | 'open';
/** Where a spawned boss waits before its fight: under every floor, as an absent declared spawn does (`declaredSpawnWhen`). */
const ABSENT_Y = -1e4;
/** Profile/instance persistence and rewards arrive through explicit platform ports. No shard save is imported. */
export interface PhaseEncounterPorts { saved: BossSaved; persist: (saved: BossSaved) => void; reward: () => void; presentation?: BossPresentation;
  /** OF19c0: a quest page summons this fight: it waits dormant (a spawned boss out of the world) until `summon` arms it. */
  summoned?: boolean;
  /** OF20c: the fight's own victory, each win, before its record persists and its first reward (a runtime plan's owner row
   *  files its flag and fact here). */
  victory?: () => void;
  /** HOST-AUDIT HA18: the declared strike rows (a phase's `moves`, a hazard's strike), a tag volume test (a `volume` hazard)
   *  and the platform's reset period for a `daily` or `weekly` modifier key (absent: period 0). */
  fight?: { readonly strike: (id: string) => SimStrike | undefined; readonly inTags?: (tags: readonly string[], x: number, y: number, z: number) => boolean;
    readonly period?: (key: 'daily' | 'weekly') => number;
    /** Whether a point stands in a `world/pages` page (an `interior` arena). */
    readonly inPage?: (page: string, x: number, y: number, z: number) => boolean;
    /** A `world/tags` point's place now (a `route` arena's points). */
    readonly point?: (id: string) => readonly [number, number, number] | undefined;
    /** A native `world/movers` row's pose now (a `mover` arena rides it; its `at` is in the mover's frame). */
    readonly mover?: (id: string) => { readonly position: { x: number; y: number; z: number }; readonly euler: { x: number; y: number; z: number } } | undefined };
  /** HOST-AUDIT HA18 `persist`: what the world's save kept of this fight and where it keeps it now. Lent only for a row that
   *  declares `persist`; `read` is absent on a restore (the continuation holds the fight). */
  kept?: EncounterKeptPort }
/** What the world's save keeps of a fight between restarts (HA18 `persist`): its wounds (health share and phase) and where its
 *  body stood. */
export interface EncounterKept { readonly wounds?: { readonly hp: number; readonly phase: number }; readonly place?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } }
export interface EncounterKeptPort { readonly read?: EncounterKept; readonly keep: (kept: EncounterKept) => void }
/** Ticks between looks at what a fight keeps (a write only when it changed). */
const KEEP_EVERY = 60;
const hundredth = (value: number): number => Math.round(value * 100) / 100;
/** A clocked hazard's period; format 0.113 leaves it out only on a brain-driven hazard, which no phase starts. */
const clockOf = (row: { readonly every?: number }): number | undefined => row.every;
const finite = v.pipe(v.number(), v.finite(), v.minValue(0));
const natural = v.pipe(finite, v.integer());
const continuation = v.strictObject({ state: v.picklist(['dormant', 'armed', 'intro', 'fight', 'beat', 'victory']), phase: natural, checkpoint: natural, attempts: natural, t: finite, skipT: finite, short: v.boolean(), saved: v.strictObject({ defeated: v.boolean(), rewardTaken: v.boolean(), kills: natural }) });
const checkpointSchema = v.strictObject({ contract: v.string(), boss: continuation, shield: v.boolean(), engaged: v.exactOptional(natural), guard: v.exactOptional(v.picklist([1, 2, 3])),
  fight: v.exactOptional(v.strictObject({ since: v.number(), runs: natural, keep: v.nullable(v.number()), hazards: v.record(v.string(), v.number()) })) });
/** TE-ENG1: an encounter's damage window, set by its decision as `Do.encounter(ENCOUNTER_GUARD_VERB, guard)`. Which hits on
 *  the body land: `open` every hit (the default), `shut` none, `melee` only melee hits (`dmg.melee`: sword, spear),
 *  `ranged` only the others (shots, arrows). Reset to `open` at every checkpoint reset and at victory. */
export const ENCOUNTER_GUARD: Readonly<{ open: 0; shut: 1; melee: 2; ranged: 3 }> = Object.freeze({ open: 0, shut: 1, melee: 2, ranged: 3 });
export const ENCOUNTER_GUARD_VERB = 4;
/** HOST-AUDIT HA18: `Do.encounter(ENCOUNTER_BEGIN_VERB, 0)` begins a `scripted` fight (format 0.98): it arms if dormant and its
 *  intro starts on the next step, wherever the players stand. A scripted fight never begins any other way; after a wipe
 *  or a reset it waits, armed, for its row to begin it again. On a fight that isn't scripted, or one already on, it does
 *  nothing. */
export const ENCOUNTER_BEGIN_VERB = 5;
function guardAdmits(guard: number, request: DamageRequest): boolean {
  if (guard === ENCOUNTER_GUARD.open) return true;
  if (guard === ENCOUNTER_GUARD.shut) return false;
  return request.sourceTags.includes('dmg.melee') === (guard === ENCOUNTER_GUARD.melee);
}
/** Renderer-free boss presentation records; the real declared panel can implement exactly the same ports. */
export function silentBossPresentation(): BossPresentation {
  let shown = false;
  return { update: () => undefined, get barShown() { return shown; }, hideBar: () => { shown = false; }, hideNameCard: () => undefined, hideReward: () => undefined,
    showRetry: () => undefined, showNameCard: () => undefined, setSkip: () => undefined, showBar: () => { shown = true; }, setHp: () => undefined, setShield: () => undefined, setPhase: () => undefined };
}
/** Data-driven encounter over today's phase/checkpoint/retry machinery and the real damage pipeline. */
export class PhaseEncounter {
  readonly boss: BossBrain;
  private shield = false;
  private guard = 0;
  private readonly spec: PhaseEncounterSpec;
  private readonly contract: string;
  private readonly actor: AnimalSim;
  private readonly presentation: BossPresentation;
  private readonly party: BossContenders;
  private readonly sim: SimHost;
  /** OF34b: a resident boss was struck while armed; a spawned boss is out of the world. */
  private struck = false;
  /** HA18: a scripted fight's begin verb has run since it last armed. */
  private begun = false;
  private absent = false;
  private readonly settleSpawn: (restoring?: boolean) => void;
  /** HA18: the tick the fight began (grace), the runs it has had (a `run` modifier's pick), when a `keep` resume's held wounds
   *  lapse, and each started hazard's start tick. */
  /** HA18: the fight's state at its last step (a reset from a fight a death ended is a wipe, `resume`). */
  private was = 'dormant';
  private fight = { since: 0, runs: 0, keep: null as number | null, hazards: new Map<string, number>() };
  constructor(sim: SimHost, spec: PhaseEncounterSpec, ports: PhaseEncounterPorts, decisionOwned = false) {
    const actor = sim.entities.get(spec.entity);
    if (![ports.saved.defeated, ports.saved.rewardTaken].every((n) => typeof n === 'boolean') || !Number.isSafeInteger(ports.saved.kills) || ports.saved.kills < 0) throw new Error('Invalid encounter persistence');
    if (!actor || spec.phases.length === 0 || spec.phases[0]?.at !== 1 || spec.phases.some((p, i) => ![p.at, p.speed, p.stopDistance, p.turnRate].every(Number.isFinite) || p.at <= 0 || p.at > 1 || p.speed < 0 || p.speed > 15 || p.stopDistance < 0 || p.turnRate < 0 || (i > 0 && p.at >= (spec.phases[i - 1]?.at ?? 0)))
      || !Number.isFinite(spec.arena.radius) || spec.arena.radius <= 0 || spec.arena.radius > 500 || ![...spec.arena.at, ...spec.respawn.at, spec.respawn.yaw, spec.intro, spec.introShort].every(Number.isFinite) || spec.intro < 0 || spec.introShort < 0) throw new Error('Invalid phase encounter');
    this.sim = sim; this.actor = actor; this.spec = structuredClone(spec); this.contract = JSON.stringify(this.spec); this.presentation = ports.presentation ?? silentBossPresentation();
    const focus = new Vector3(...spec.arena.at), saved = { ...ports.saved };
    const start = spec.start ?? 'placed', home = actor.position.clone(), homeYaw = actor.yaw;
    // HA18: `reset` is the leash (`left` is the old `room`, `drawn` the old `open`, past `leash` metres or the radius)
    const bounds: EncounterBounds | undefined = spec.arena.reset === 'left' ? 'room' : spec.arena.reset === 'drawn' ? 'open' : spec.arena.bounds;
    const leash = spec.arena.leash ?? spec.arena.radius;
    // HA18: the modifiers this run carries, picked by their key's period (or the run), and what they multiply
    const picked = (): readonly Modifier[] => {
      const mods = spec.modifiers; if (mods === undefined) return [];
      const period = mods.key === 'run' ? this.fight.runs : ports.fight?.period?.(mods.key) ?? 0;
      return mods.rows.map((row, at) => ({ row, key: fnv1a32(`${spec.id}:${mods.key}:${String(period)}:${String(at)}`) })).sort((a, b) => a.key - b.key).slice(0, mods.pick).map(entry => entry.row);
    };
    const scale = (part: 'hp' | 'damage' | 'speed' | 'windup'): number => picked().reduce((product, row) => product * (row[part] ?? 1), 1);
    const baseMaxHp = actor.maxHp;
    // HA18: a phase's moves (the strikes it uses from then on), floored at this fight's wind-up and never shortened by a modifier
    const floor = spec.windup ?? 0, strikes = ports.fight?.strike;
    const moveIds = [...new Set(spec.phases.flatMap(row => row.moves ?? []))];
    if (moveIds.length > 0 && strikes === undefined) throw new Error('Encounter phase moves need the strike rows');
    const moveRows = moveIds.map(id => { const row = strikes?.(id); if (row === undefined) throw new Error(`Missing encounter move strike ${id}`); return row; });
    const withFloor = (row: SimStrike): SimStrike => ({ ...row, windup: Math.max(row.windup, floor) * Math.max(1, scale('windup')) });
    if (moveRows.length > 0 && !decisionOwned) sim.bindStrikeCatalogue(actor.entityId, moveRows.map(withFloor));
    if (floor > 0 || scale('windup') > 1) sim.floorWindup(actor.entityId, floor, scale('windup')); // the body's own strike too
    let moveTurn = 0;

    if (spec.capExempt === true) actor.capExempt = true; // OF34b: the boss's blows skip the fight cap
    // A resident or open-ground boss fights wherever it stands: its contenders are the players near its body.
    const nearBody = start === 'resident' || bounds === 'open';
    // HA18 arena kinds: an `interior` arena is its `world/pages` page; a `volume` with tags is those tag volumes; else the sphere
    const kind = spec.arena.kind ?? 'volume', inPage = ports.fight?.inPage, inTags = ports.fight?.inTags;
    if (kind === 'interior' && (inPage === undefined || spec.arena.page === undefined)) throw new Error('An interior arena needs its page read');
    // a `mover` arena rides its native mover: its `at` is in the mover's frame, posed each step (YXZ, as the mover's body)
    const riding = kind === 'mover' ? ports.fight?.mover : undefined, ridden = spec.arena.mover;
    if (kind === 'mover' && (riding === undefined || ridden === undefined || riding(ridden) === undefined)) throw new Error(`A mover arena needs its mover read: ${ridden ?? '(none)'}`);
    const local = new Vector3(...spec.arena.at), turn = new Quaternion(), angles = new Euler();
    const stepMover = (): void => {
      const pose = riding === undefined || ridden === undefined ? undefined : riding(ridden); if (pose === undefined) return;
      focus.copy(local).applyQuaternion(turn.setFromEuler(angles.set(pose.euler.x, pose.euler.y, pose.euler.z, 'YXZ'))).add(pose.position);
    };
    stepMover();
    // a `route` arena's centre travels its points at its speed while the fight is on, and stands at the first between fights
    const route = kind === 'route' ? (spec.arena.route?.points ?? []).map(id => { const at = ports.fight?.point?.(id); if (at === undefined) throw new Error(`Missing arena route point ${id}`); return new Vector3(...at); }) : [];
    if (kind === 'route' && route.length < 2) throw new Error('A route arena needs its points');
    const stepRoute = (): void => {
      const first = route[0]; if (first === undefined) return;
      const on = this.boss.state === 'fight' || this.boss.state === 'beat';
      const path = spec.arena.route?.loop === true ? [...route, first] : route;
      let left = on ? (sim.state.tick - this.fight.since) * FIXED_STEP * (spec.arena.route?.speed ?? 0) : 0;
      const legs = path.slice(1).map((to, at) => ({ from: path[at] ?? first, to }));
      const total = legs.reduce((sum, leg) => sum + leg.from.distanceTo(leg.to), 0);
      if (spec.arena.route?.loop === true && total > 0) left %= total;
      focus.copy(first);
      for (const leg of legs) {
        const length = leg.from.distanceTo(leg.to);
        if (left <= length) { focus.lerpVectors(leg.from, leg.to, length === 0 ? 1 : left / length); return; }
        left -= length; focus.copy(leg.to);
      }
    };
    const inPlace = (point: Vector3): boolean => kind === 'interior' ? inPage?.(spec.arena.page ?? '', point.x, point.y, point.z) ?? false
      : spec.arena.tags !== undefined && inTags !== undefined ? inTags(spec.arena.tags, point.x, point.y, point.z) : point.distanceTo(focus) < spec.arena.radius;
    const inside = (point: Vector3): boolean => nearBody ? point.distanceTo(actor.position) < spec.arena.radius : inPlace(point);
    const party = this.party = new BossContenders(sim.players, inside, (player, position, yaw) => {
      const to = sim.respawn.settle?.(player.id, position); // HA29: a retry settles on open ground where the room places so
      if (to === undefined) player.position.copy(position); else player.position.set(to.x, to.y, to.z); player.yaw = yaw; player.health.attributes.health = player.health.attributes.maxHealth;
    }, { served: () => sim.respawn.served, rearm: true }, sim.parked);
    // AC6: a form a script's `despawn` holds out of the world (hidden, not alive) is neither beaten nor revived by its fight
    const held = (): boolean => 'hidden' in actor && actor.hidden === true;
    const phase = (): EncounterPhase => { const value = this.spec.phases[this.boss.phase]; if (!value) throw new Error('Missing encounter phase'); return value; };
    this.boss = new BossBrain({ id: spec.id, name: spec.name, title: spec.title, retryTitle: spec.retry, intro: spec.intro, introShort: spec.introShort,
      phases: spec.phases.map((p) => ({ at: p.at, name: p.name, caption: p.caption })), reward: {} }, {
      // OF34b: a resident boss's fight starts at the first player blow, never by standing in its arena
      // HA18: a scripted fight starts only on its decision row's begin verb
      inArena: (point) => spec.scripted === true ? this.begun : start === 'resident' ? this.struck : inPlace(point),
      reset: (checkpoint) => {
        // HA18 resume after a wipe: `full` back to the first phase, `keep` the wounds held a while, `phase` (the default) the checkpoint
        const wounds = actor.hp, wiped = (this.was === 'fight' || this.was === 'beat') && this.boss.attempts > 1, mode = spec.resume?.mode ?? 'phase', index = wiped && mode === 'full' ? 0 : checkpoint;
        if (index !== checkpoint) this.boss.checkpoint = 0;
        actor.maxHp = baseMaxHp * scale('hp');
        const value = spec.phases[index]; if (!value) throw new Error('Missing checkpoint'); this.struck = false; this.begun = false; actor.hp = actor.maxHp * value.at;
        if (wiped && mode === 'keep' && actor.alive) { actor.hp = Math.min(actor.hp, wounds); this.fight.keep = sim.state.tick + Math.round((spec.resume?.keep ?? 0) / FIXED_STEP); } actor.alive = !held(); actor.cancelAttack(); sim.strikes.get(actor.entityId)?.cancel(); actor.setMotion(actor.yaw, 0, 4); this.guard = ENCOUNTER_GUARD.open; },
      seal: () => undefined, intro: () => focus, begin: () => undefined, enterPhase: () => undefined,
      update: (_dt, _t, fighting) => {
        if (decisionOwned) return;
        const foe = sim.nearestPlayer(actor.position), player = foe.position, tune = phase(), dx = player.x - actor.position.x, dz = player.z - actor.position.z;
        actor.setMotion(Math.atan2(dx, dz), fighting && actor.alive && Math.hypot(dx, dz) > tune.stopDistance ? Math.min(15, tune.speed * scale('speed')) : 0, tune.turnRate);
        if (!fighting || !actor.alive || !foe.health.alive) return;
        // HA18: the latest phase that names moves picks them in turn; before any, the body's own strike
        const moves = this.spec.phases.slice(0, this.boss.phase + 1).reverse().find(row => (row.moves ?? []).length > 0)?.moves;
        if (moves === undefined) { sim.startStrike(actor.entityId, foe.id); return; }
        if (sim.startDeclaredStrike(actor.entityId, foe.id, moves[moveTurn % moves.length] ?? '')) moveTurn++;
      }, get hpFrac() { return actor.hp / actor.maxHp; }, get shielded() { return false; }, get dead() { return !actor.alive && !held(); },
      clampHp: (fraction) => { actor.hp = actor.maxHp * fraction; }, setInvulnerable: (on) => { this.shield = on; },
      victory: () => { actor.setMotion(actor.yaw, 0, 4); this.guard = ENCOUNTER_GUARD.open; ports.victory?.(); }, rewardPoint: () => focus,
      respawnPoint: () => ({ pos: new Vector3(...spec.respawn.at), yaw: spec.respawn.yaw }),
    }, { events: sim.events, player: party.player, lockInput: () => undefined, respawn: party.respawn,
      skipHeld: () => false, faceToward: () => undefined, spawnReward: ports.reward, persist: (value) => { ports.persist({ ...value }); },
    }, this.presentation, saved);
    sim.events.answer('damage.modify', (request) => {
      if (request === null) return null;
      if (this.boss.state === 'intro' && request.source !== 'env' && sim.players.has(request.source.id)) return null;
      if (request.target !== actor.combatActor()) return request;
      if (start === 'resident' && this.boss.state === 'armed' && request.source !== 'env' && sim.players.has(request.source.id)) this.struck = true;
      if (this.shield || this.boss.state !== 'fight' || !guardAdmits(this.guard, request)) return null;
      // HA18: the fight's grace, its first seconds, in which the boss takes no damage
      if (spec.grace !== undefined && (sim.state.tick - this.fight.since) * FIXED_STEP < spec.grace) return null;
      const next = this.spec.phases[this.boss.phase + 1];
      // A large hit cannot skip a checkpoint or kill through the next phase threshold.
      const scaled = party.scaled(request);
      return next ? { ...scaled, amount: Math.min(scaled.amount, Math.max(0, actor.hp - actor.maxHp * next.at)) } : scaled;
    }, sim.scope, { order: 100 });
    // HA18: a damage modifier scales the boss's own blows
    if (spec.modifiers?.rows.some(row => row.damage !== undefined) === true) sim.events.answer('damage.modify', (request) => {
      if (request === null || request.source !== actor.combatActor() || !this.boss.engaged) return request;
      return { ...request, amount: request.amount * scale('damage') };
    }, sim.scope, { order: 90 });
    sim.events.on('damage.dealt', ({ req }) => { if (req.source === actor.combatActor()) party.echo(req, actor, sim.combat); }, sim.scope);
    sim.events.on('actor.died', ({ actor: dead }) => { if (sim.players.size > 1) party.fell(dead.id, this.boss); else if (sim.players.has(dead.id)) this.boss.onPlayerDeath(); }, sim.scope);
    // OF19d: a room's death the engaged fight owns is the fight's to place (`fell`, at `respawn`), as a boss row's is; unanswered,
    // the room's J107 respawn put the fallen at their last place or the shard's spawn instead (Dunes: 150 m from the basin).
    sim.events.answer('death.checkpoint', (value) => value === true || (sim.players.size > 1 && this.boss.engaged), sim.scope);
    // SB51: a beaten fight whose body its spawn row brought back (`respawn`) stands again with it: a body that stands is a fight
    // a newcomer can damage and win, never a victory waiting on an empty arena. A cell's sleep spends that empty wait (SC10).
    sim.events.on('world.slept', ({ seconds }) => { party.slept(seconds); }, sim.scope);
    /** OF34b: a spawned boss is out of the world while its fight waits (armed or dormant) and stands at home once it begins. */
    this.settleSpawn = (restoring = false): void => {
      if (start !== 'spawned') return;
      const waiting = this.boss.state === 'armed' || this.boss.state === 'dormant';
      if (waiting && !this.absent) {
        this.absent = true; Object.assign(actor, { hidden: true }); actor.alive = false; actor.position.y = ABSENT_Y; actor.motor?.resetAt?.(actor.position);
      } else if (this.boss.engaged && this.absent) {
        this.absent = false; Object.assign(actor, { hidden: false });
        if (!restoring) actor.place(home.x, home.z, homeYaw, home.y); // a restored body keeps its saved place
        actor.alive = true; actor.motor?.resetAt?.(actor.position);
      }
    };
    const reset = (): void => { this.boss.disarm(); this.boss.arm(); };
    const hazards = new Map((spec.hazards ?? []).map(row => [row.id, row]));
    const hazardStrikes = new Map([...hazards.values()].map(row => { const strike = strikes?.(row.strike); if (strike === undefined) throw new Error(`Missing hazard strike ${row.strike}`); return [row.id, strike]; }));
    const stepFight = (): void => {
      const now = sim.state.tick, state = this.boss.state;
      if (state === 'fight' && this.was !== 'fight' && this.was !== 'beat') { this.fight.since = now; this.fight.runs++; this.fight.hazards.clear(); }
      if (state !== 'fight' && state !== 'beat') this.fight.hazards.clear();
      if (state === 'armed' && this.fight.keep !== null && now >= this.fight.keep) { this.fight.keep = null; this.boss.checkpoint = 0; this.boss.phase = 0; actor.hp = actor.maxHp; }
      if (state === 'fight' || state === 'beat') this.fight.keep = null;
      this.was = state;
      if (state !== 'fight') return;
      // HA18: a phase starts its hazards; each strikes the players in its shape every `every` seconds until `lasts` or the end
      for (const id of this.spec.phases[this.boss.phase]?.hazards ?? []) if (!this.fight.hazards.has(id)) this.fight.hazards.set(id, now);
      for (const [id, began] of this.fight.hazards) {
        const row = hazards.get(id), strike = hazardStrikes.get(id), period = row === undefined ? undefined : clockOf(row);
        if (row === undefined || strike === undefined || period === undefined) continue;
        const ticks = now - began, every = Math.max(1, Math.round(period / FIXED_STEP));
        if (row.lasts !== undefined && ticks * FIXED_STEP > row.lasts) continue;
        if (ticks === 0 || ticks % every !== 0) continue;
        const [cx, , cz] = row.at ?? spec.arena.at;
        for (const player of sim.players.values()) {
          if (!player.health.alive) continue;
          const { x, y, z } = player.position, d = Math.hypot(x - cx, z - cz);
          const struck = row.shape === 'volume' ? ports.fight?.inTags?.(row.tags ?? [], x, y, z) ?? false : row.shape === 'ring' ? d <= (row.radius ?? 0) && d >= (row.inner ?? 0) : d <= (row.radius ?? 0);
          if (struck) sim.combat.hit({ source: 'env', sourceTags: [...strike.tags, `hazard.${id}`, 'feel.blow'], target: player.health, amount: strike.damage * scale('damage'), point: player.position.clone(), dir: new Vector3(), cause: { kind: 'hazard', label: spec.name } });
        }
      }
    };
    // HA18 `persist`: a fight comes back with what the world's save kept (its wounds, where its body stood), then keeps them
    const parts = new Set(spec.persist), kept = parts.size > 0 ? ports.kept : undefined;
    const keptNow = (): EncounterKept => {
      const standing = actor.alive && !held() && !this.absent;
      const wounds = parts.has('wounds') && standing && this.boss.state !== 'victory' && actor.hp < actor.maxHp ? { hp: Math.min(1, Math.max(0.01, hundredth(actor.hp / actor.maxHp))), phase: this.boss.phase } : undefined;
      const place = parts.has('place') && standing ? { x: hundredth(actor.position.x), y: hundredth(actor.position.y), z: hundredth(actor.position.z), yaw: hundredth(actor.yaw) } : undefined;
      return { ...(wounds === undefined ? {} : { wounds }), ...(place === undefined ? {} : { place }) };
    };
    let keptText = JSON.stringify(kept?.read ?? {});
    const keepStep = (): void => {
      if (kept === undefined || sim.state.tick % KEEP_EVERY !== 0) return;
      const now = keptNow(), text = JSON.stringify(now);
      if (text !== keptText) { keptText = text; kept.keep(now); }
    };
    // HA18 `flags`: the fight's own wake and win flags, where a chapter's wake cue and death flag were
    const wakeFlag = spec.flags?.wake, wonFlag = spec.flags?.won;
    if (wonFlag !== undefined) sim.events.on('boss.attempt', ({ boss, outcome }) => { if (boss === spec.id && outcome === 'won') sim.flags.set(wonFlag); }, sim.scope);
    sim.onStep(`encounter.${spec.id}`, (_dt) => {
      if (wonFlag !== undefined && actor.alive && sim.flags.has(wonFlag)) sim.flags.clear(wonFlag);
      if (wakeFlag !== undefined && this.boss.state === 'dormant' && sim.flags.has(wakeFlag)) this.boss.arm();
      if (this.boss.state === 'victory' && actor.alive) { this.boss.returnBeaten(); this.boss.arm(); }
      party.observe(this.boss);
      // OF34b bounds: `room` once nobody is inside (a room of several already resets in `observe`), `open` once the boss is drawn out
      if (this.boss.engaged && bounds === 'room' && ![...sim.players.values()].some(player => inside(player.position))) reset();
      if (this.boss.engaged && bounds === 'open' && actor.position.distanceTo(focus) > leash) {
        reset(); actor.place(home.x, home.z, homeYaw, home.y); actor.motor?.resetAt?.(actor.position);
      }
      this.boss.update(1 / 60, sim.clock.now);
      stepFight();
      stepRoute(); stepMover();
      this.settleSpawn();
      keepStep();
    }, { snapshot: () => this.snapshot(), restore: (value) => { this.restore(value); } });
    sim.scope.onDispose(() => { this.boss.disarm(); }); if (ports.summoned !== true && wakeFlag === undefined) this.boss.arm(); this.settleSpawn();
    if (kept?.read !== undefined) this.takeKept(kept.read, parts);
    publishEncounter(sim, spec.id, () => ({ ...NO_MOMENTS, kind: spec.kind === 'boss' ? 'boss' : 'elite', state: this.boss.state, hp: actor.hp / actor.maxHp, phase: this.boss.phase, shield: this.shield, body: actor.entityId }));
  }
  /** HA18 `persist`: a fresh fight takes what the world's save kept. Wounds come back on a waiting fight as its checkpoint (its
   *  phase, the health share held to that phase's threshold); a place comes back on a body that stands in the world. */
  private takeKept(read: EncounterKept, parts: ReadonlySet<string>): void {
    const { actor, spec } = this, wounds = read.wounds, place = read.place;
    if (parts.has('wounds') && wounds !== undefined && (this.boss.state === 'armed' || this.boss.state === 'dormant') && actor.alive) {
      const phase = Math.min(spec.phases.length - 1, Math.max(0, Math.trunc(wounds.phase))), top = spec.phases[phase]?.at ?? 1;
      this.boss.checkpoint = phase; this.boss.phase = phase;
      actor.hp = actor.maxHp * Math.min(top, Math.max(0.01, wounds.hp));
    }
    if (parts.has('place') && place !== undefined && actor.alive && !this.absent && [place.x, place.y, place.z, place.yaw].every(Number.isFinite)) {
      actor.place(place.x, place.z, place.yaw, place.y); actor.motor?.resetAt?.(actor.position);
    }
  }
  /** Damage modification and phase transitions use the existing shared combat/clock; no raw health callback is authored. */
  snapshot(): SimValue {
    const { engaged } = this.party, { since, runs, keep, hazards } = this.fight, now = this.sim.state.tick;
    const fight = runs === 0 && keep === null && hazards.size === 0 ? {} : { fight: { since: since - now, runs, keep: keep === null ? null : keep - now, hazards: Object.fromEntries([...hazards].map(([id, at]) => [id, at - now])) } };
    return JSON.stringify({ contract: this.contract, boss: this.boss.snapshot(), shield: this.shield, ...(engaged === 0 ? {} : { engaged }), ...(this.guard === 0 ? {} : { guard: this.guard }), ...fight });
  }
  /** Restore does not grant rewards or persist again; presentation is refreshed from the recovered phase. */
  restore(value: SimValue): void {
    if (typeof value !== 'string') throw new Error('Invalid encounter snapshot');
    const input: unknown = JSON.parse(value), saved = v.parse(checkpointSchema, input);
    if (!sameSavedContract(saved.contract, this.contract, savedEncounterRow)) throw new Error('Incompatible encounter snapshot');
    this.boss.restore(saved.boss); this.settleSpawn(true); this.was = saved.boss.state;
    const now = this.sim.state.tick, fight = saved.fight;
    this.fight.since = now + (fight?.since ?? 0); this.fight.runs = fight?.runs ?? 0; this.fight.keep = fight?.keep === undefined || fight.keep === null ? null : now + fight.keep;
    this.fight = { ...this.fight, hazards: new Map(Object.entries(fight?.hazards ?? {}).map(([id, at]) => [id, now + at])) };
    this.shield = saved.shield; this.guard = saved.guard ?? ENCOUNTER_GUARD.open; this.party.restoreEngaged(saved.engaged ?? 0);
    this.presentation.hideBar(); this.presentation.hideNameCard(); this.presentation.hideReward();
    if (this.boss.state === 'fight' || this.boss.state === 'beat') {
      const phase = this.spec.phases[this.boss.phase];
      this.presentation.showBar(this.spec.name, this.spec.phases.slice(1).map((p) => p.at)); this.presentation.setHp(this.actor.hp / this.actor.maxHp);
      this.presentation.setShield(this.shield); if (phase) this.presentation.setPhase(this.boss.phase, phase.caption);
    } else if (this.boss.state === 'intro') this.presentation.showNameCard(this.spec.name, this.spec.title, saved.boss.short);
  }
  /** OF19c0: the quest page's summon arms a fight that waits for it (a no-op once it is armed or fought). */
  summon(): void {
    // HA18 `flags.wake` (Codex r2): a fight that waits on its wake flag arms only once the flag holds, summoned or not
    const wake = this.spec.flags?.wake; if (wake !== undefined && !this.sim.flags.has(wake)) return;
    if (this.boss.state === 'dormant') this.boss.arm();
  }
  /** Explicit death/checkpoint hook for a host that resolves death before its queued notification. */
  retry(): boolean { return this.boss.onPlayerDeath(); }
  /** Read-only batch validation; the DecisionHost commits only after every command passes. */
  validateDecision(verb: number, value: number): void {
    if (verb === ENCOUNTER_BEGIN_VERB) { if (value !== 0) throw new Error('Invalid encounter begin'); return; }
    if (verb !== ENCOUNTER_GUARD_VERB) { this.boss.validateDecision(verb, value); return; }
    if (!Number.isSafeInteger(value) || value < ENCOUNTER_GUARD.open || value > ENCOUNTER_GUARD.ranged) throw new Error('Invalid encounter guard');
  }
  /** Apply on the next fixed step through the current checkpoint/reward owner; the guard and the begin are this encounter's own. */
  applyDecision(verb: number, value: number): void {
    this.validateDecision(verb, value);
    if (verb === ENCOUNTER_BEGIN_VERB) { this.begin(); return; }
    if (verb === ENCOUNTER_GUARD_VERB) this.guard = value; else this.boss.applyDecision(verb, value);
  }
  /** HA18: begin a scripted fight that waits (dormant or armed); its intro starts on the next step. */
  private begin(): void {
    if (this.spec.scripted !== true || (this.boss.state !== 'dormant' && this.boss.state !== 'armed')) return;
    // HA18 `flags.wake` (Codex r1): a fight that waits on its wake flag begins only once the flag holds
    const wake = this.spec.flags?.wake; if (wake !== undefined && !this.sim.flags.has(wake)) return;
    this.boss.arm(); this.begun = true;
  }
}
