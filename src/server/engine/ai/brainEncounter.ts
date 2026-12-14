/**
 * HOST-AUDIT HA18 (format 0.113): a brain-run encounter on a SimHost, beside `PhaseEncounter`. A `combat/encounters` row
 * with a `brain` and a `floor` runs here: the engine's `BossBrain` (arm, intro, phases, beats, checkpoints, victory) over
 * `brainFight`'s script, the room's contenders and bounty, a `NativeFloor` the fight piles and drains, strike rows for
 * every contact, and the door the fight seals. The zone's module keeps the law and its numbers; nothing here knows a
 * boss by name.
 *
 * It answers the host as the King's own room fight did before it was deleted (HA18, ship-146), so a brain running that
 * law played it tick for tick: a hit on the body is refused only while the brain's shield stands (no
 * grace, guard or phase clamp: the brain's `clamp` entry does that), a death in the fight is the contenders', and each
 * step runs the boss (focus, contenders, `BossBrain.update`), then the floor (seal, publish), then the body's brain
 * (think every `brain.think` seconds, act every step). A room's doors (the host's law) step first in the body's step.
 *
 *   const fight = installBrainEncounter(host, rows, ports);   fight.boss.state;   fight.floor.floor.floorAt(x, z);
 */
import { Vector3 } from 'three';
import * as v from 'valibot';
import type { Brain, Floor } from '@wildshard/format/encounterBrain';
import type { Hazard } from '@wildshard/format/bossArena';
import { BossBrain, type BossDefinition, type BossSaved } from '../../../shared/engine/ai/BossBrain';
import type { AnimalSim } from '../../../shared/engine/entities/AnimalSim';
import { canReach, type ReachActor } from '../../../shared/engine/ai/reach';
import { strikeFromData, type StrikeData } from '../../../shared/engine/ai/strikeRows';
import { StrikeRunner, type StrikeContext } from '../../../shared/engine/ai/strikes';
import type { Material } from '../../../shared/engine/physics/surface';
import type { CombatTag } from '../../../shared/engine/combat/pipeline';
import { actRoutes } from '../../../shared/engine/sim/actRoutes';
import { NO_MOMENTS, publishEncounter, type EncounterReward } from '../../../shared/engine/sim/encounterRows';
import { publishWorldState, sayFightView } from '../../../shared/engine/sim/shardRows';
import type { SimHost } from '../sim';
import type { PlayerSim } from '../sim/playerSim';
import { NativeFloor } from '../physics/nativeFloor';
import { BossBounty } from './bossBounty';
import { BossContenders } from './bossContenders';
import { silentBossPresentation } from './phases';
import { brainFight, type BrainFight, type BrainProgram, type EncounterBody, type EncounterPorts, type EncounterViews } from './encounterBrain';

/** A body a brain encounter drives: a host's animal that strike rows and the reach test can read. */
export type BrainEncounterBody = AnimalSim & EncounterBody & StrikeContext['actor'] & ReachActor;

/** What a brain encounter reads of its row, resolved by the host. */
export interface BrainEncounterRows {
  /** The fixed step; the floor, the body's brain and the publish hang off it. */
  readonly step: string;
  /** The name a page reads this fight's row by. */
  readonly row: string;
  readonly definition: BossDefinition;
  readonly brain: Brain;
  /** The row's hazards; the brain places the driven ones. */
  readonly hazards: readonly Hazard[];
  readonly program: BrainProgram;
  /** The floor the fight piles and drains; absent (a fight on open ground), `centre` and `inArena` say where it is. */
  readonly floor?: Floor;
  readonly material?: Material;
  /** The name the floor's wire rows go out under. */
  readonly wire?: string;
  /** Where a fight without a floor stands (its focus and its echo's point). */
  readonly centre?: readonly [number, number, number];
  /** Whether a beaten fight arms again once its arena stands empty in a served world (SC5); absent: it does. */
  readonly rearm?: boolean;
  /** Contact strikes: the brain's cuts by index, its hazards' strikes by name. */
  readonly strikes: { readonly cuts: readonly StrikeData[]; readonly hazards: Readonly<Record<string, StrikeData>> };
  /** The tag the fight's hurts wear (a hazard wearing it shares as the body's blows do, J104). */
  readonly damageTag: CombatTag;
  /** Where the fight counts a player inside; absent: over the floor's square, 3 m under to 8 m over it. */
  readonly inArena?: (p: Vector3) => boolean;
  /** Where the room counts a contender in (its deaths, shares and returns); absent: `inArena`. An open arena's fight
   *  reads its own threshold while its room counts the ring (titan-5). */
  readonly within?: (p: Vector3) => boolean;
  /** Whom the fight deals with (its player, dashes, hurts and cuts): absent, the player nearest its body (or `centre`);
   *  `contender`, the room's contender, the first player in it, as the open arena's old fight read (titan-6). */
  readonly foe?: 'contender';
  readonly reward: readonly [number, number, number];
  readonly respawn: readonly [number, number, number];
  readonly yaw: number;
}

/** What the host's roster and world lend. */
export interface BrainEncounterPorts<A extends BrainEncounterBody> {
  readonly spawnBody: (x: number, z: number) => A | null;
  readonly spawnAdd: (index: number, x: number, z: number, yaw: number) => A;
  readonly retire: (actor: A) => void;
  /** A body by its entity id, for a restore. */
  readonly find: (id: string) => A | null;
  /** The door's collider. */
  readonly seal: (on: boolean) => void;
  /** A player waiting by the door to come back in: the door stands open for them in a room (J107). */
  readonly waiting?: (p: Vector3) => boolean;
  readonly saved: BossSaved;
  readonly persist: (saved: BossSaved) => void;
  /** The ledger key a player's share of the reward is kept under (`BossBounty`). */
  readonly ledger: (player: string) => string;
  readonly spawnReward?: () => void;
  readonly rewardPoint?: () => EncounterReward | null;
  /** A player the fight just put back: their motor and kit. */
  readonly returned?: (player: PlayerSim) => void;
  readonly feed?: (line: string) => void;
  /** The room's doors, stepped first in the body's step (before the seal), kept in the encounter's continuation. */
  readonly doors?: BrainEncounterDoors;
  /** The body's contact pose, kept in the encounter's continuation (the host advances it). */
  readonly poses?: { readonly snapshot: () => unknown; readonly restore: (saved: unknown) => void };
  /** HA18 (0.114): the pieces a brain's row asks for (mount, weather, posed body, field, movers, prompt, hold, record,
   *  toast, contact), lent by the host; the encounter answers `state` itself. */
  readonly pieces?: BrainEncounterPieces<A>;
  /** The host steps the encounter itself (`BrainEncounter.advance`, at its own point of its step) instead of the
   *  encounter's own steps; the continuation is the same. */
  readonly driven?: boolean;
  /** The fight's views by name; absent, each of the brain's views is said as a fight view word under its own name. */
  readonly views?: EncounterViews;
  /** Whether a skip is held beyond the act routes' (an open arena's skip input, titan-5). */
  readonly skipHeld?: () => boolean;
}
/** HA18 (0.114): the optional pieces of a brain's ports a host lends to its encounter. */
export type BrainEncounterPieces<A extends BrainEncounterBody> = Pick<EncounterPorts<A>, 'mount' | 'weather' | 'posed' | 'field' | 'movers' | 'prompt' | 'hold' | 'record' | 'toast' | 'contact'
  | 'night' | 'focus' | 'touches' | 'shove' | 'decision'>;
/** A room's doors as the encounter steps and saves them; the host owns their law. */
export interface BrainEncounterDoors {
  readonly advance: (dt: number) => void;
  readonly snapshot: () => unknown;
  readonly restore: (saved: unknown) => void;
}

/** What an installed brain encounter answers. */
export interface BrainEncounter<A extends BrainEncounterBody> {
  readonly boss: BossBrain;
  readonly party: BossContenders;
  readonly bounty: BossBounty;
  readonly fight: BrainFight<A>;
  /** The floor, when the row has one. */
  readonly floor: NativeFloor | null;
  readonly locked: () => boolean;
  /** One step of the encounter (the boss, then the floor and the body's brain): a `driven` host calls it. */
  readonly advance: (dt: number) => void;
}

const finite = v.pipe(v.number(), v.finite());
const BossState = v.strictObject({ state: v.picklist(['dormant', 'armed', 'intro', 'fight', 'beat', 'victory']), phase: finite, checkpoint: finite,
  attempts: finite, t: finite, skipT: finite, short: v.boolean(), saved: v.strictObject({ defeated: v.boolean(), rewardTaken: v.boolean(), kills: finite }) });
const Saved = v.strictObject({ version: v.literal(1), boss: BossState, think: finite, sealed: v.boolean(), fight: v.unknown(), floor: v.exactOptional(v.unknown()), doors: v.exactOptional(v.unknown()),
  poses: v.exactOptional(v.unknown()), shown: v.exactOptional(v.boolean()), engaged: v.exactOptional(finite), earners: v.exactOptional(v.array(v.string())) });

/** Install a brain encounter armed, waiting for a player inside. No body stands until the first reset. */
export function installBrainEncounter<A extends BrainEncounterBody>(host: SimHost, rows: BrainEncounterRows, ports: BrainEncounterPorts<A>): BrainEncounter<A> {
  const { step, brain } = rows, at = rows.floor?.at ?? rows.centre, half = rows.floor?.half ?? 0;
  if (at === undefined || (rows.floor === undefined && rows.inArena === undefined)) throw new Error(`Brain encounter ${step} has no floor, nor a centre and an arena`);
  const floor = rows.floor === undefined ? null : new NativeFloor(host, rows.floor, rows.material ?? 'sand', `${step}.floor`, rows.wire ?? `${step}.floor`);
  if (floor !== null) publishWorldState(host, `${step}.floor`, () => floor.wire);
  const inArena = rows.inArena ?? ((p: Vector3): boolean => { const y = p.y - at[1]; return Math.abs(p.x - at[0]) < half && Math.abs(p.z - at[2]) < half && y > -3 && y < 8; });
  const cuts = rows.strikes.cuts.map(strikeFromData), hazards = new Map(Object.entries(rows.strikes.hazards).map(([id, row]) => [id, strikeFromData(row)]));
  const contacts = new StrikeRunner(), stream = host.rng.stream('ai'), centre = new Vector3(at[0], at[1], at[2]);
  const owner: { party: BossContenders | null; fight: BrainFight<A> | null; boss: BossBrain | null } = { party: null, fight: null, boss: null };
  let sealWanted = false, sealShown = false, think = 0, shown = false;
  const posed = ports.pieces?.posed;
  /** The door shuts with the fight, and stands open while anyone waits outside it to come back in (J107). */
  const seal = (): void => {
    const waiting = host.players.size > 1 && ports.waiting !== undefined && [...host.players.values()].some(player => ports.waiting?.(player.position) === true);
    const on = sealWanted && !waiting; if (on !== sealShown) { sealShown = on; ports.seal(on); }
  };
  const target = (): PlayerSim => {
    const { party } = owner, body = owner.fight?.body() ?? null;
    if (party === null) throw new Error('Brain encounter has no room yet');
    const contender = rows.foe === 'contender' ? host.players.get(party.player.id) : undefined;
    return contender ?? party.nearest(body === null ? centre : body.position);
  };
  const fight: BrainFight<A> = brainFight<A>({ brain, hazards: rows.hazards, ground: at[1], strikeShapes: rows.strikes.cuts.map(row => row.shape.kind) }, rows.program, stream, {
    arena: { floorAt: (x, z) => floor?.floor.floorAt(x, z), pile: (x, z, r, dh, cap) => { floor?.floor.pile(x, z, r, dh, cap); },
      clear: () => { floor?.floor.clear(); }, drain: (dt, rate) => { floor?.floor.drain(dt, rate); }, inArena, seal: on => { sealWanted = on; seal(); } },
    body: { spawn: (x, z) => ports.spawnBody(x, z), retire: actor => { ports.retire(actor); },
      bind: (actor, bound) => { actor.combatActor().damageMul = request => bound.damageMul(actor, request.point); },
      ready: (actor, floorY) => { actor.yOffset = floorY - actor.position.y; actor.position.y = floorY; } },
    spawnAdd: ports.spawnAdd,
    player: { get position() { return target().position; }, dash: (x, z, seconds) => { target().dashAt(x, z, seconds); } },
    hurt: (amount, throughWalls = false) => {
      const actor = owner.fight?.body() ?? null, player = target();
      if (actor === null || (!throughWalls && !canReach(actor, player.position, host.physics))) return;
      host.combat.hit({ source: 'env', sourceTags: [rows.damageTag, 'feel.blow', 'cover.checked'], target: player.health, amount,
        point: actor.position, dir: new Vector3(), cause: { kind: actor.kind, label: actor.label } });
    },
    cut: (i, actor, hit) => {
      const strike = cuts[i] ?? cuts[0], { position } = target();
      return strike !== undefined && contacts.contact(strike, { actor, target: position, hit, canReach: () => canReach(actor, position, host.physics) });
    },
    hazard: (id, from, hit, options) => {
      const strike = hazards.get(id); if (strike === undefined) throw new Error(`Brain encounter hazard ${id} has no strike row`);
      const noop = (): void => undefined, { position } = target();
      const actor = { position: from, scale: 1, yaw: 0, alive: true, dims: { bodyY: 1.2, bodyRadius: .1 },
        headWorld: (out: Vector3) => out.copy(from).add(new Vector3(0, 1.2, 0)), startAttack: noop, cancelAttack: noop, setMotion: noop };
      contacts.contact(strike, { actor, target: position, hit, ...options, canReach: () => canReach(actor, position, host.physics) });
    },
    rng: () => stream.next(), feed: line => { ports.feed?.(line); },
    views: ports.views ?? Object.fromEntries(brain.views.map(id => [id, (...args: number[]): void => { sayFightView(host, id, args); }])),
    rewardPoint: () => new Vector3().fromArray(rows.reward),
    respawnPoint: () => ({ pos: new Vector3().fromArray(rows.respawn), yaw: rows.yaw }),
    ...ports.pieces, state: () => owner.boss?.state ?? 'dormant',
    arm: (on, first) => { const { boss: brainOf } = owner; if (brainOf === null) return; if (on) { if (first) brainOf.disarm(); brainOf.arm(); } else brainOf.disarm(); },
    // the posed body's showing, which a dormant encounter's step reads (a shown body is a fight's, fading or not)
    ...(posed === undefined ? {} : { posed: { ...posed, show: on => { shown = on; posed.show(on); } } }),
  });
  const { script } = fight; owner.fight = fight;
  const within = rows.within;
  const party = new BossContenders(host.players, point => within === undefined ? script.inArena(point) : within(point), (player, position, yaw) => {
    const to = host.respawn.settle?.(player.id, position); if (to === undefined) player.position.copy(position); else player.position.set(to.x, to.y, to.z);
    player.yaw = yaw; ports.returned?.(player);
  }, { served: () => host.respawn.served, rearm: rows.rearm ?? true }, host.parked);
  owner.party = party;
  const bounty = new BossBounty(host, () => fight.body(), ports.ledger);
  host.events.on('world.slept', ({ seconds }) => { party.slept(seconds); }, host.scope);
  const boss = new BossBrain(rows.definition, script, { events: host.events, player: party.player,
    lockInput: (on: boolean) => { if (actRoutes(host).introLocks === true) for (const player of host.players.values()) if (!on || script.inArena(player.position)) player.moveScale = on ? 0 : 1; },
    skipHeld: () => actRoutes(host).skipHeld || ports.skipHeld?.() === true, respawn: party.respawn, faceToward: party.faceToward,
    spawnReward: () => { ports.spawnReward?.(); }, persist: ports.persist,
    // the brain's own lines: a phase's name card to the feed, a paid win's line to the toasts (as the fights it replaces)
    feed: line => { ports.feed?.(line); }, toast: line => { ports.pieces?.toast?.(line); } }, silentBossPresentation(), ports.saved);
  owner.boss = boss;
  // a posed body is no creature in the damage book: the fight's own hurts echo from where it stands
  const bodiless = brain.body?.kind === 'posed';
  host.events.answer('damage.modify', request => { const body = fight.body(); return request !== null && body !== null && request.target === body.combatActor() ? script.shielded ? null : party.scaled(request) : request; }, host.scope);
  host.events.on('damage.dealt', ({ req }) => {
    const body = fight.body(), from = body ?? (bodiless ? { position: centre } : null);
    if (from !== null && party.owns(req, body, rows.damageTag)) party.echo(req, from, host.combat);
  }, host.scope);
  host.events.answer('death.checkpoint', value => party.died(boss) || value === true, host.scope);
  host.events.on('player.died', ({ actor }) => { if (host.players.size > 1) party.fell(actor.id, boss); }, host.scope);
  // a brain with a prompt is armed by its press (its `tie` entry), not by standing; HA18 (0.115) a brain with presence
  // arms itself, each fixed step before the encounter's (its `presence` entry)
  const prompted = brain.prompt !== undefined, present = brain.presence === true;
  if (!prompted && !present) boss.arm();
  if (present) host.onStep(`${step}.presence`, dt => { fight.presence(dt); });
  const bossStep = (dt: number): void => {
    const body = fight.body(); if (body !== null) host.focusOn(body.position);
    party.observe(boss, dt);
    // a dormant prompted encounter still steps its law, not fighting (its prompt, its weather, a fading body)
    if (prompted && boss.state === 'dormant' && !shown) fight.script.update(dt, host.clock.now, false); else boss.update(dt, host.clock.now);
  };
  const brainStep = (dt: number): void => {
    ports.doors?.advance(dt); seal(); floor?.advance(dt);
    const body = fight.body(); if (body === null || !body.alive) return;
    const foe = party.nearest(body.position).position;
    think += dt; if (think >= brain.think) { fight.brain.think(body, { dt: think, player: foe }); think = 0; }
    fight.brain.act(body, { player: foe });
  };
  const driven = ports.driven === true;
  host.onStep(step, driven ? () => undefined : bossStep, {
    snapshot: () => {
      const { engaged } = party, { earned } = bounty;
      return JSON.stringify({ version: 1, boss: boss.snapshot(), think, sealed: sealWanted, fight: fight.continuation(actor => actor.entityId), ...(floor === null ? {} : { floor: floor.snapshot() }),
        ...(ports.doors === undefined ? {} : { doors: ports.doors.snapshot() }), ...(ports.poses === undefined ? {} : { poses: ports.poses.snapshot() }), ...(shown ? { shown } : {}),
        ...(engaged === 0 ? {} : { engaged }), ...(earned.length === 0 ? {} : { earners: earned }) });
    },
    restore: value => {
      if (typeof value !== 'string') throw new Error(`Invalid ${step} continuation`);
      // a save the fight this encounter replaced wrote (a world saved before its shard switched) is refused by name: the
      // server opens the world fresh and carries its progress (HOST-AUDIT HA29)
      const parsed = v.safeParse(Saved, JSON.parse(value));
      if (!parsed.success) throw new Error(`${step}: not this brain encounter's continuation`, { cause: new v.ValiError(parsed.issues) });
      const saved = parsed.output;
      if ((saved.doors === undefined) !== (ports.doors === undefined)) throw new Error(`Incompatible ${step} doors continuation`);
      if (saved.poses !== undefined && ports.poses === undefined) throw new Error(`${step} continuation lost its contact pose owner`);
      boss.restore(saved.boss); think = saved.think; sealWanted = saved.sealed; shown = saved.shown === true;
      if (saved.doors !== undefined) ports.doors?.restore(saved.doors);
      if ((saved.floor === undefined) !== (floor === null)) throw new Error(`Incompatible ${step} floor continuation`);
      if (floor !== null) { floor.restore(saved.floor); floor.republish(); }
      fight.restore(saved.fight, ports.find);
      if (saved.poses !== undefined) ports.poses?.restore(saved.poses);
      party.restoreEngaged(saved.engaged ?? 0); bounty.restore(saved.earners ?? []);
    },
  });
  publishEncounter(host, rows.row, () => ({ ...NO_MOMENTS, kind: 'boss', state: boss.state, hp: script.hpFrac, phase: boss.phase, shield: script.shielded || boss.state === 'beat',
    body: fight.body()?.entityId ?? null, skip: boss.skipHeldFor, reward: ports.rewardPoint?.() ?? null }));
  if (!driven) host.onStep(`${step}.brain`, brainStep);
  return { boss, party, bounty, fight, floor, locked: () => boss.state === 'intro', advance: dt => { bossStep(dt); brainStep(dt); } };
}
