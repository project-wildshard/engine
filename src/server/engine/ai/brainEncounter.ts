/**
 * HOST-AUDIT HA18 (format 0.113): a brain-run encounter on a SimHost, beside `PhaseEncounter`. A `combat/encounters` row
 * with a `brain` and a `floor` runs here: the engine's `BossBrain` (arm, intro, phases, beats, checkpoints, victory) over
 * `brainFight`'s script, the room's contenders and bounty, a `NativeFloor` the fight piles and drains, strike rows for
 * every contact, and the door the fight seals. The zone's module keeps the law and its numbers; nothing here knows a
 * boss by name.
 *
 * It answers the host as the King's own room did (`installArenaRoom` over `installBossRow`), so the old fight and a
 * brain running its law play tick for tick: a hit on the body is refused only while the brain's shield stands (no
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
import { brainFight, type BrainFight, type BrainProgram, type EncounterBody } from './encounterBrain';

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
  readonly floor: Floor;
  readonly material: Material;
  /** The name the floor's wire rows go out under. */
  readonly wire: string;
  /** Contact strikes: the brain's cuts by index, its hazards' strikes by name. */
  readonly strikes: { readonly cuts: readonly StrikeData[]; readonly hazards: Readonly<Record<string, StrikeData>> };
  /** The tag the fight's hurts wear (a hazard wearing it shares as the body's blows do, J104). */
  readonly damageTag: CombatTag;
  /** Where the fight counts a player inside; absent: over the floor's square, 3 m under to 8 m over it. */
  readonly inArena?: (p: Vector3) => boolean;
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
}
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
  readonly floor: NativeFloor;
  readonly locked: () => boolean;
}

const finite = v.pipe(v.number(), v.finite());
const BossState = v.strictObject({ state: v.picklist(['dormant', 'armed', 'intro', 'fight', 'beat', 'victory']), phase: finite, checkpoint: finite,
  attempts: finite, t: finite, skipT: finite, short: v.boolean(), saved: v.strictObject({ defeated: v.boolean(), rewardTaken: v.boolean(), kills: finite }) });
const Saved = v.strictObject({ version: v.literal(1), boss: BossState, think: finite, sealed: v.boolean(), fight: v.unknown(), floor: v.unknown(), doors: v.exactOptional(v.unknown()),
  poses: v.exactOptional(v.unknown()), engaged: v.exactOptional(finite), earners: v.exactOptional(v.array(v.string())) });

/** Install a brain encounter armed, waiting for a player inside. No body stands until the first reset. */
export function installBrainEncounter<A extends BrainEncounterBody>(host: SimHost, rows: BrainEncounterRows, ports: BrainEncounterPorts<A>): BrainEncounter<A> {
  const { step, brain } = rows, at = rows.floor.at, half = rows.floor.half;
  const floor = new NativeFloor(host, rows.floor, rows.material, `${step}.floor`, rows.wire);
  publishWorldState(host, `${step}.floor`, () => floor.wire);
  const inArena = rows.inArena ?? ((p: Vector3): boolean => { const y = p.y - at[1]; return Math.abs(p.x - at[0]) < half && Math.abs(p.z - at[2]) < half && y > -3 && y < 8; });
  const cuts = rows.strikes.cuts.map(strikeFromData), hazards = new Map(Object.entries(rows.strikes.hazards).map(([id, row]) => [id, strikeFromData(row)]));
  const contacts = new StrikeRunner(), stream = host.rng.stream('ai'), centre = new Vector3(at[0], at[1], at[2]);
  const owner: { party: BossContenders | null; fight: BrainFight<A> | null } = { party: null, fight: null };
  let sealWanted = false, sealShown = false, think = 0;
  /** The door shuts with the fight, and stands open while anyone waits outside it to come back in (J107). */
  const seal = (): void => {
    const waiting = host.players.size > 1 && ports.waiting !== undefined && [...host.players.values()].some(player => ports.waiting?.(player.position) === true);
    const on = sealWanted && !waiting; if (on !== sealShown) { sealShown = on; ports.seal(on); }
  };
  const target = (): PlayerSim => {
    const { party } = owner, body = owner.fight?.body() ?? null;
    if (party === null) throw new Error('Brain encounter has no room yet');
    return party.nearest(body === null ? centre : body.position);
  };
  const fight: BrainFight<A> = brainFight<A>({ brain, hazards: rows.hazards, ground: at[1] }, rows.program, stream, {
    arena: { floorAt: (x, z) => floor.floor.floorAt(x, z), pile: (x, z, r, dh, cap) => { floor.floor.pile(x, z, r, dh, cap); },
      clear: () => { floor.floor.clear(); }, drain: (dt, rate) => { floor.floor.drain(dt, rate); }, inArena, seal: on => { sealWanted = on; seal(); } },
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
    views: Object.fromEntries(brain.views.map(id => [id, (...args: number[]): void => { sayFightView(host, id, args); }])),
    rewardPoint: () => new Vector3().fromArray(rows.reward),
    respawnPoint: () => ({ pos: new Vector3().fromArray(rows.respawn), yaw: rows.yaw }),
  });
  const { script } = fight; owner.fight = fight;
  const party = new BossContenders(host.players, point => script.inArena(point), (player, position, yaw) => {
    const to = host.respawn.settle?.(player.id, position); if (to === undefined) player.position.copy(position); else player.position.set(to.x, to.y, to.z);
    player.yaw = yaw; ports.returned?.(player);
  }, { served: () => host.respawn.served, rearm: true }, host.parked);
  owner.party = party;
  const bounty = new BossBounty(host, () => fight.body(), ports.ledger);
  host.events.on('world.slept', ({ seconds }) => { party.slept(seconds); }, host.scope);
  const boss = new BossBrain(rows.definition, script, { events: host.events, player: party.player,
    lockInput: (on: boolean) => { if (actRoutes(host).introLocks === true) for (const player of host.players.values()) if (!on || script.inArena(player.position)) player.moveScale = on ? 0 : 1; },
    skipHeld: () => actRoutes(host).skipHeld, respawn: party.respawn, faceToward: party.faceToward,
    spawnReward: () => { ports.spawnReward?.(); }, persist: ports.persist }, silentBossPresentation(), ports.saved);
  host.events.answer('damage.modify', request => { const body = fight.body(); return request !== null && body !== null && request.target === body.combatActor() ? script.shielded ? null : party.scaled(request) : request; }, host.scope);
  host.events.on('damage.dealt', ({ req }) => { const body = fight.body(); if (body !== null && party.owns(req, body, rows.damageTag)) party.echo(req, body, host.combat); }, host.scope);
  host.events.answer('death.checkpoint', value => party.died(boss) || value === true, host.scope);
  host.events.on('player.died', ({ actor }) => { if (host.players.size > 1) party.fell(actor.id, boss); }, host.scope);
  boss.arm();
  host.onStep(step, dt => {
    const body = fight.body(); if (body !== null) host.focusOn(body.position);
    party.observe(boss, dt);
    boss.update(dt, host.clock.now);
  }, {
    snapshot: () => {
      const { engaged } = party, { earned } = bounty;
      return JSON.stringify({ version: 1, boss: boss.snapshot(), think, sealed: sealWanted, fight: fight.continuation(actor => actor.entityId), floor: floor.snapshot(),
        ...(ports.doors === undefined ? {} : { doors: ports.doors.snapshot() }), ...(ports.poses === undefined ? {} : { poses: ports.poses.snapshot() }),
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
      boss.restore(saved.boss); think = saved.think; sealWanted = saved.sealed;
      if (saved.doors !== undefined) ports.doors?.restore(saved.doors);
      floor.restore(saved.floor); floor.republish(); fight.restore(saved.fight, ports.find);
      if (saved.poses !== undefined) ports.poses?.restore(saved.poses);
      party.restoreEngaged(saved.engaged ?? 0); bounty.restore(saved.earners ?? []);
    },
  });
  publishEncounter(host, rows.row, () => ({ ...NO_MOMENTS, kind: 'boss', state: boss.state, hp: script.hpFrac, phase: boss.phase, shield: script.shielded || boss.state === 'beat',
    body: fight.body()?.entityId ?? null, skip: boss.skipHeldFor, reward: ports.rewardPoint?.() ?? null }));
  host.onStep(`${step}.brain`, dt => {
    ports.doors?.advance(dt); seal(); floor.advance(dt);
    const body = fight.body(); if (body === null || !body.alive) return;
    const foe = party.nearest(body.position).position;
    think += dt; if (think >= brain.think) { fight.brain.think(body, { dt: think, player: foe }); think = 0; }
    fight.brain.act(body, { player: foe });
  });
  return { boss, party, bounty, fight, floor, locked: () => boss.state === 'intro' };
}
