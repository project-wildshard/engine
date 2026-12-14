/**
 * HOST-AUDIT HA18 (format 0.115): a fight on open ground run by its brain, the generic piece a ground boss leaves the
 * engine's `boss.ground` host for. The encounter is `installBrainEncounter`'s; the zone's module
 * keeps the law (modes, rings, falling hazards, lane charges, the adds' approach and charge, the opening, the weak point,
 * its seeded streams), and this lends it the world's half: the fight's declared bodies (its spawn group: the boss of
 * its kind, the thralls by spot), the body's own decision row (bound as it stands, driven by `decide`), strike-row
 * contact with the world's cover and reach (`touch`), a body's blow as its own (its creature tags), the target's shove
 * and clamp, the night, the focus point, a reward orb the winner takes, the record's flags and a struck view.
 *
 * The brain arms the encounter itself (`presence`), so a contender counts in its arena only while it is armed; a
 * dormant encounter's law still steps, unfighting, after the reward (the `dormant` step), as the ground host's did.
 *
 *   const fight = installGroundBrain(host, rows, ports);   fight.encounter.boss.state;   fight.takeReward(eye);
 */
import { Vector3 } from 'three';
import * as v from 'valibot';
import type { Brain } from '@wildshard/format/encounterBrain';
import { fnv1a32, Rng } from '@wildshard/format/seededRng';
import type { SpeciesProgramData } from '@wildshard/format/speciesPrograms';
import type { BossDefinition } from '@wildshard/engine/ai/BossBrain';
import type { SimHost } from '@wildshard/engine/sim';
import { canReach } from '@wildshard/engine/ai/reach';
import { strikeFromData, type StrikeData } from '@wildshard/engine/ai/strikeRows';
import { StrikeRunner, type StrikeSpec } from '@wildshard/engine/ai/strikes';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { declareStandingLooks, sayFightView } from '@wildshard/engine/sim/shardRows';
import { itemPickupFloor, ITEM_PICKUP_HOVER } from '@wildshard/engine/world/interact/pickup';
import { pickPrompt } from '@wildshard/engine/world/interact/prompts';
import type { CombatTag } from '@wildshard/engine/combat/pipeline';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import { installBrainEncounter, type BrainEncounter, type BrainEncounterBody } from '@wildshard/engine/ai/brainEncounter';
import { bossFlagRecord, type BossRowFlagNames } from '../../../shared/game/boss/bossRecord';
import { grantNativeInventory } from '../../../shared/game/inventoryLaw';
import { bindSpeciesBody, type BorrowedSpeciesControl, type SpeciesDecisionAuthority } from '../ai/brain';
import { borrowedDecisionControl } from '../shardfile/borrowedDecisions';
import { ABSENT_Y } from '../shardfile/declaredSpawnWhen';
import { claimDeclaredFight, lendDeclaredBodies } from '../shardfile/declaredHerds';
import { bossLedger } from '../shardfile/bossRow';
import type { NativeBossBinding, RoamingEncounterRow } from '@wildshard/format/bossEncounter';
import { brainProgramRow, type BrainProgram } from '@wildshard/engine/ai/encounterBrain';
import { ReturnProgram } from '../../../shared/game/population/returnProgram';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { ROAMING_STANDING, ROAMING_VIEW } from '../../../shared/game/shardfile/wirePrompts';
import { serverReturnRows } from '../shardfile/nativeRuntimeLoans';

/** A body a ground brain drives: a declared spawn's animal, with its ribs when its pose roster publishes them. */
export type GroundBrainBody = BrainEncounterBody & AnimalSim & { readonly ribsWorld?: (out: Vector3) => Vector3 };
/** A declared spawn row as the fight reads it: its id and spawn group. */
export interface GroundSpawn { readonly id: string; readonly group?: string | undefined }

/** What a ground brain reads of its rows, resolved by the host. */
export interface GroundBrainRows {
  /** The fight's step (its spawn group's name); the publish row, the ledger and the reward claim hang off it. */
  readonly step: string;
  /** The encounter's definition; its reward is the trophy the fight pays. */
  readonly definition: Omit<BossDefinition, 'reward'>;
  readonly brain: Brain;
  readonly program: BrainProgram;
  /** The brain's strike rows, by its `strikes` index. */
  readonly strikes: readonly StrikeData[];
  /** Where the fight stands: its body stands here, its arena counts a contender within `entry` of it while armed. */
  readonly origin: { readonly x: number; readonly z: number };
  readonly entry: number;
  /** The boss's kind, and the thralls' kind by the brain's add spot (`spot % kinds.length`), their variant and state. */
  readonly kind: string;
  readonly adds: { readonly kinds: readonly string[]; readonly variant: string; readonly state: string };
  /** The herd the fight's bodies leave for (none: -1). */
  readonly herd: number;
  /** Where the reward stands (its height over the ground there) and where a fallen contender comes back. */
  readonly reward: { readonly x: number; readonly z: number; readonly above: number; readonly hover: number; readonly radius: number;
    readonly inventory: string; readonly grants: readonly { readonly item: string; readonly count: number }[] };
  readonly respawn: { readonly x: number; readonly z: number; readonly yaw: number };
  readonly record: BossRowFlagNames;
  /** The tag the fight's hurts wear in the room's sharing (its body's own blows wear their creature tags). */
  readonly damageTag: CombatTag;
  /** The word the page hears where a blow landed on the body. */
  readonly struck?: string;
}
/** What the world lends a ground brain. */
export interface GroundBrainPorts {
  readonly declared: readonly GroundSpawn[];
  /** The species programme its bodies' decision rows and recipes come from. */
  readonly species: SpeciesProgramData;
  readonly decisions: SpeciesDecisionAuthority;
  readonly grantItem?: (player: string, item: string, count: number) => void;
}

/**
 * The fight's declared bodies, the `creatures.spawns` rows in its spawn group: the one of the boss's kind is the boss,
 * the rest its thralls by kind. Each is out of the world until the fight stands it, a retired one leaves again, and a
 * layer hunt stands aside for them all (scripted). (Moved here from the ground host, `boss/native.ts`, for HA18.)
 */
export function declaredGroundBodies<B extends AnimalSim & { hidden: boolean }>(host: SimHost, group: string, kind: string, thralls: { readonly kinds: readonly string[]; readonly variant: string; readonly lanes: number },
  declared: readonly GroundSpawn[]): {
  readonly boss: B | null; readonly adds: readonly B[]; readonly owns: (id: string) => boolean;
  readonly stand: (body: B, x: number, z: number, yaw: number) => void; readonly leave: (body: B) => void; readonly settle: () => void;
} {
  const bodies = declared.filter(spawn => spawn.group === group).map(spawn => {
    const actor: AnimalSim | undefined = host.entities.get(spawn.id);
    if (actor === undefined) throw new Error(`Declared boss body ${spawn.id} names no declared body`);
    return Object.assign(actor, { hidden: false, sampleTerrain: () => undefined }) as unknown as B;
  });
  const bosses = bodies.filter(body => body.kind === kind), adds = bodies.filter(body => body.kind !== kind);
  if (bosses.length > 1) throw new Error(`Boss ${group} declares more than one ${kind}`);
  if (adds.some(body => !thralls.kinds.includes(body.kind) || body.variant !== thralls.variant)) throw new Error(`Boss ${group} declares a body that is neither it nor its thrall`);
  for (const each of new Set(adds.map(body => body.kind))) if (adds.filter(body => body.kind === each).length < thralls.lanes)
    throw new Error(`Boss ${group} declares fewer ${each} thralls than its ${String(thralls.lanes)} add lanes`);
  lendDeclaredBodies(host, bodies.map(body => body.entityId)); // a boss's group is never a herd
  claimDeclaredFight(host, bosses.map(body => body.entityId)); // his `boss` encounter row is this fight's
  const leave = (body: B): void => {
    body.hidden = true; body.alive = false; body.position.y = ABSENT_Y; body.motor?.resetAt?.(body.position); host.flags.clear(`dead:${body.entityId}`);
  };
  const stand = (body: B, x: number, z: number, yaw: number): void => {
    body.hidden = false; body.place(x, z, yaw); body.revive(); body.motor?.resetAt?.(body.position); host.flags.clear(`dead:${body.entityId}`);
  };
  for (const body of bodies) { body.scripted = true; leave(body); }
  return { boss: bosses[0] ?? null, adds, owns: id => bodies.some(body => body.entityId === id), stand, leave,
    // a save keeps no `hidden`: a body saved out of the world is absent again (the fight's own body takes its saved flag after)
    settle: () => { for (const body of bodies) body.hidden = !body.alive && body.position.y <= ABSENT_Y + 1; } };
}

/** A standing player's eye over their feet, where a press reaches a reward from. */
const REACH_EYE = 1.68;
interface Reward { take: (eye: { x: number; y: number; z: number }) => boolean }
const rewards = new WeakMap<SimHost, Map<string, Reward>>();
/** Book a fight's reward by its step, for the quest's reward action and the act route's claim. */
export function bookBossReward(host: SimHost, step: string, reward: Reward): void {
  const book = rewards.get(host) ?? new Map<string, Reward>();
  if (book.has(step)) throw new Error('Duplicate native boss reward');
  book.set(step, reward); rewards.set(host, book);
  host.scope.onDispose(() => { book.delete(step); });
  actRoutes(host).claims.set(`${step}.reward`, player => {
    const feet = host.players.get(player)?.position;
    if (feet !== undefined) reward.take({ x: feet.x, y: feet.y + REACH_EYE, z: feet.z });
  });
}
/** Resolve a fight's reward by its step. */
export function takeBookedBossReward(host: SimHost, step: string, eye: { x: number; y: number; z: number }): boolean {
  const reward = rewards.get(host)?.get(step); if (reward === undefined) throw new Error('Missing native boss reward'); return reward.take(eye);
}

/** What an installed ground brain answers. */
export interface GroundBrain {
  readonly encounter: BrainEncounter<GroundBrainBody>;
  /** its brain row (the memory's names, by slot) */
  readonly brain: Brain;
  readonly locked: () => boolean;
  readonly rewardPoint: () => { x: number; y: number; z: number } | null;
  readonly takeReward: (eye: { x: number; y: number; z: number }) => boolean;
}

const finite = v.pipe(v.number(), v.finite());
const RewardSchema = v.strictObject({ version: v.literal(1), point: v.nullable(v.strictObject({ x: finite, y: finite, z: finite })) });

/** Install a ground brain from its rows, dormant until its brain arms it. Nothing stands and nothing is drawn. */
export function installGroundBrain(host: SimHost, rows: GroundBrainRows, ports: GroundBrainPorts): GroundBrain {
  const { step, brain, origin } = rows, specs: readonly StrikeSpec[] = rows.strikes.map(strikeFromData);
  const lanes = rows.brain.track ?? 0;
  const lent = declaredGroundBodies<GroundBrainBody>(host, step, rows.kind, { ...rows.adds, lanes }, ports.declared);
  // a save keeps no `hidden`: settle the group before the encounter restores its bodies
  host.onStep(`${step}.bodies`, () => undefined, { snapshot: () => 1, restore: () => { lent.settle(); } });
  const species = ports.species.species.find(candidate => candidate.kind === rows.kind);
  if (species?.brain?.archetype !== 'decision' || species.body === undefined) throw new Error('A ground brain\'s body requires its admitted decision and body recipe');
  const decided = species.brain.data, recipe = species.body, bound = new WeakSet<GroundBrainBody>();
  /** The body's decision row, bound once (a body port: its contact, reach and shove, every claim granted). */
  const decide = (actor: GroundBrainBody): BorrowedSpeciesControl => {
    if (bound.has(actor)) return borrowedDecisionControl(actor);
    const control = ports.decisions.bind(actor, decided, recipe), attacks = recipe.attack === 'keeper' ? { kind: 'keeper' as const, claim: (): boolean => true } : { kind: 'unlimited' as const, limit: Infinity };
    bindSpeciesBody(actor, recipe, { host, stream: new Rng(fnv1a32(`${String(host.level.seed)}:${actor.entityId}`)), attacks }, body => {
      control.observe(body);
      return { think: observation => { control.observe(observation); }, act: observation => { control.observe(observation); }, snapshot: control.snapshot, restore: control.restore };
    });
    bound.add(actor); return control;
  };
  const player = host.playerFocus;
  const reach = (from: GroundBrainBody): boolean => canReach(from, player, host.physics);
  const runner = new StrikeRunner();
  const ribs = (body: GroundBrainBody, out: Vector3): Vector3 => {
    if (body.ribsWorld !== undefined) return body.ribsWorld(out);
    const locks = body.lockPoints; if (locks === undefined) throw new Error('Ground brain body has no focus point'); return locks.point(0, out);
  };
  const record = bossFlagRecord(host.flags, rows.record), saved = record.saved;
  let reward: { x: number; y: number; z: number } | null = null;
  const groundAt = (x: number, z: number): number => host.groundHeightAt(x, z);
  const rewardAt = (): Vector3 => new Vector3(rows.reward.x, groundAt(rows.reward.x, rows.reward.z) + rows.reward.above, rows.reward.z);
  const encounter: BrainEncounter<GroundBrainBody> = installBrainEncounter<GroundBrainBody>(host, {
    // the trophy is the definition's reward, paid by the encounter's brain as the ground host's was
    step, row: step, definition: { ...rows.definition, reward: { trophy: () => { grantNativeInventory(host, rows.reward.inventory, rows.reward.grants); } } }, brain, hazards: [], program: rows.program, centre: [origin.x, groundAt(origin.x, origin.z), origin.z],
    inArena: (p): boolean => encounter.boss.state !== 'dormant' && Math.hypot(p.x - origin.x, p.z - origin.z) < rows.entry, rearm: false,
    strikes: { cuts: rows.strikes, hazards: {} }, damageTag: rows.damageTag,
    reward: rewardAt().toArray(), respawn: [rows.respawn.x, groundAt(rows.respawn.x, rows.respawn.z), rows.respawn.z], yaw: rows.respawn.yaw,
  }, {
    spawnBody: (x, z) => {
      const body = lent.boss; if (body === null) throw new Error(`Ground brain ${step} declares no ${rows.kind}`);
      lent.stand(body, x, z, 0); decide(body); body.herd = rows.herd; return body;
    },
    spawnAdd: (spot, x, z, yaw) => {
      const kind = rows.adds.kinds[spot % rows.adds.kinds.length], free = lent.adds.find(add => add.kind === kind && !add.alive);
      if (free === undefined) throw new Error(`Ground brain ${step} has no free declared ${String(kind)} thrall`);
      // a thrall leaves its herd for the fight (the ground host's `combat/ctx.ts` own)
      lent.stand(free, x, z, yaw); free.herd = -1; free.state = rows.adds.state as GroundBrainBody['state']; free.scripted = true; return free;
    },
    retire: actor => { lent.leave(actor); },
    find: id => { const actor = host.entities.get(id); return actor !== undefined && lent.owns(id) ? actor as GroundBrainBody : null; },
    seal: () => undefined, saved, ledger: bossLedger(step),
    persist: value => { if (!value.defeated) reward = null; record.persist(value); },
    rewardPoint: () => reward === null ? null : { ...reward },
    spawnReward: () => { const at = itemPickupFloor(host.physics, rewardAt()); reward = { x: at.x, y: at.y + ITEM_PICKUP_HOVER + rows.reward.hover, z: at.z }; },
    pieces: {
      night: () => host.dayClock?.night ?? 0,
      focus: (body, out) => ribs(body, out),
      touches: {
        touch: (strike, from, asked, hit) => {
          const spec = specs[strike]; if (spec === undefined) throw new Error(`Ground brain ${step} touched no strike ${strike}`);
          if (asked.lane !== undefined) [runner.x0, runner.z0, runner.x1, runner.z1] = asked.lane;
          const options = { ...(asked.ringRadius === undefined ? {} : { ringRadius: asked.ringRadius }), ...(asked.origin === undefined ? {} : { origin: asked.origin }),
            ...(asked.footing === true ? { airborne: !host.focusedPlayer.fall.grounded } : {}) };
          if (!runner.contains(spec, { actor: { position: from.position, scale: from.scale, yaw: from.yaw }, target: player, ...options }) || (!spec.tags.includes('cover.exempt') && !reach(from))) return false;
          hit(spec.damage); return true;
        },
        // a blow the body deals as its own (its creature tags), unless walls are no bar, only where it reaches
        blow: (from, amount, throughWalls) => {
          if (!throughWalls && !reach(from)) return;
          host.combat.hit({ source: from.combatActor(), sourceTags: [`creature.${from.kind}`, 'feel.blow', 'cover.checked'], target: host.nearestPlayer(from.position).health, amount,
            point: from.position.clone(), dir: new Vector3(), throughWalls, cause: { kind: from.kind, label: from.label } });
        },
      },
      shove: { knock: (x, z, speed) => { host.focusedPlayer.knockBack(x, z, speed); }, clamp: (x, z) => { player.x = x; player.z = z; } },
      decision: {
        restart: actor => { decide(actor).restart(); }, fighting: (actor, on) => { decide(actor).fighting = on; }, phase: (actor, phase) => { decide(actor).phase = phase; },
        snapshot: actor => { const value = decide(actor).snapshot(); if (typeof value !== 'string') throw new Error('Invalid borrowed decision continuation'); return value; },
        restore: (actor, value) => { const state = actor.snapshot(); const control = decide(actor); actor.restore(state); if (value === undefined) control.restart(); else control.restore(value); },
      },
    },
  });
  // where a blow landed on the body: the page judges its weak point off its own rig
  if (rows.struck !== undefined) {
    const word = rows.struck;
    host.events.on('damage.dealt', ({ req }) => {
      const body = encounter.fight.body(); if (body === null || req.target !== body.combatActor()) return;
      sayFightView(host, word, [req.point.x, req.point.y, req.point.z, req.dir.x, req.dir.y, req.dir.z]);
    }, host.scope);
  }
  host.onStep(`${step}.reward`, () => undefined, {
    snapshot: () => ({ version: 1, point: reward === null ? null : { ...reward } }),
    restore: value => { const state = v.parse(RewardSchema, value); if (state.point !== null && (!saved.defeated || saved.rewardTaken)) throw new RangeError('Incompatible boss reward'); reward = state.point; },
  });
  // a dormant encounter's law still steps, unfighting, after the reward (the ground host's order)
  host.onStep(`${step}.dormant`, dt => {
    const body = encounter.fight.body(); if (body !== null) host.focusOn(body.position);
    if (encounter.boss.state === 'dormant') encounter.fight.script.update(dt, host.clock.now, false);
  });
  const takeReward = (eye: { x: number; y: number; z: number }): boolean => {
    if (reward === null || saved.rewardTaken || pickPrompt([{ position: reward, radius: rows.reward.radius }], eye, host.physics) === undefined) return false;
    const { bounty } = encounter;
    if (bounty.room) {
      const taker = host.nearestPlayer(eye).id;
      if (!bounty.take(taker)) return false;
      for (const { item, count } of rows.reward.grants) ports.grantItem?.(taker, item, count);
      if (bounty.owed.length > 0) return true;
    }
    reward = null; saved.rewardTaken = true; record.persist(saved); return true;
  };
  bookBossReward(host, step, { take: takeReward });
  return { encounter, brain: rows.brain, locked: encounter.locked, rewardPoint: () => reward === null ? null : { ...reward }, takeReward };
}

/** HA18 (0.115): what runs a ground fight's law: its brain row and the program the brain names, stood on the fight's host. */
export interface GroundBrainLoan { readonly brain: Brain; readonly program: (host: SimHost) => BrainProgram }
/** What a loan is asked from: the fight's roaming row, its binding and the strike rows its brain names resolve from. */
export interface GroundBrainAsk { readonly row: RoamingEncounterRow; readonly binding: NativeBossBinding; readonly strikes: readonly StrikeData[]; readonly seed: number }
const loans = new Map<string, (ask: GroundBrainAsk) => GroundBrainLoan>();
/** Lend a ground fight (its step) a brain for every install until the returned call takes it back (a test's seam). */
export function lendGroundBrain(step: string, loan: (ask: GroundBrainAsk) => GroundBrainLoan): () => void {
  if (loans.has(step)) throw new Error(`Ground fight ${step} already has a brain lent`);
  loans.set(step, loan);
  return () => { loans.delete(step); };
}

/**
 * HA18 (0.115): the ground fight's brain: a brain a test lent the fight's step first (the reference law, played against
 * the product's own module); else the product's: the `combat/encounters` row whose body is the fight's declared boss (a
 * spawn in its group) and carries a `brain`, and the `actors/return-scripts` module row the brain names; else none.
 */
export function groundBrainLoan(product: Pick<ShardFolder, 'shardfile' | 'has' | 'section'>, row: RoamingEncounterRow, declared: readonly GroundSpawn[]): ((ask: GroundBrainAsk) => GroundBrainLoan) | undefined {
  const lent = loans.get(row.steps.fight);
  if (lent !== undefined) return lent;
  const group = new Set(declared.filter(spawn => spawn.group === row.steps.fight).map(spawn => spawn.id));
  const encounter = product.shardfile.encounters.find(entry => entry.brain !== undefined && group.has(entry.entity)), brain = encounter?.brain;
  if (encounter === undefined || brain === undefined) return undefined;
  const modules = product.has('actors/return-scripts') ? serverReturnRows(product.section('actors/return-scripts')) : [];
  const module = modules.find(entry => entry.id === brain.program);
  if (module?.abi !== 2 || module.lane !== 'project') throw new Error(`Ground brain ${encounter.id} names no project module ${brain.program}`);
  const program = brainProgramRow(brain, module);
  return () => ({ brain, program: host => ReturnProgram.framed(host, program) });
}

const installed = new WeakMap<SimHost, Map<string, GroundBrain>>();
/** The ground brain installed for a fight's step, as tests and the quest's reward read it. */
export function groundBrainOf(host: SimHost, step: string): GroundBrain | undefined { return installed.get(host)?.get(step); }

/**
 * HA18 (0.115): a `boss.ground` row's fight run by its brain. The roaming row keeps the world's half (the fight's place,
 * its arena's entry, its bodies' kinds, the reward, the respawn, the record); the brain keeps the law.
 */
export function installGroundBrainRow(host: SimHost, row: RoamingEncounterRow, binding: NativeBossBinding, program: SpeciesProgramData,
  loan: (ask: GroundBrainAsk) => GroundBrainLoan, ports: Omit<GroundBrainPorts, 'species'>): GroundBrain {
  const steps = row.steps, step = steps.fight;
  if (steps.presence !== `${step}.presence` || steps.reward !== `${step}.reward` || steps.dormant !== `${step}.dormant`)
    throw new Error(`Ground brain ${step} names its steps after its fight's`);
  declareStandingLooks(host, ROAMING_STANDING);
  const { brain, program: stand } = loan({ row, binding, strikes: program.strikes, seed: host.level.seed });
  const strikes = brain.strikes.map(id => { const strike = program.strikes.find(entry => entry.id === id); if (strike === undefined) throw new Error(`Ground brain ${step} names no strike ${id}`); return strike; });
  const fight = row.profile.fight, { origin, points } = fight;
  const ground = installGroundBrain(host, {
    step, definition: row.definition, brain, program: stand(host), strikes, origin, entry: fight.arena.entry, kind: row.kind,
    adds: { kinds: fight.adds.kinds, variant: row.adds.variant, state: row.adds.state }, herd: fight.reset.herd,
    reward: { x: origin.x, z: origin.z + points.rewardZ, above: points.rewardY, hover: row.reward.hover, radius: row.reward.radius, inventory: binding.reward.inventory, grants: binding.reward.grants },
    respawn: { x: origin.x, z: origin.z + points.respawnZ, yaw: points.respawnYaw }, record: row.record, damageTag: `boss.${row.kind}`, struck: ROAMING_VIEW.struck,
  }, { ...ports, species: program });
  const book = installed.get(host) ?? new Map<string, GroundBrain>();
  book.set(step, ground); installed.set(host, book); host.scope.onDispose(() => { book.delete(step); });
  return ground;
}
