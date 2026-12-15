/**
 * HOST-AUDIT HA18 (lane elites-2): an elite of the roster run by an in-step encounter brain (format 0.116 `elite`) in
 * place of its native kernel. The roster keeps the lair (EliteCore: rules, records, leash, phase two), the body (stood
 * or adopted at its lair, retired), the save envelope and the bindings; this host keeps the contact (the kernel's strike
 * rows, chosen by the law's index), the throw (`dash`), the tell's ring and the moments; the module keeps the law, its
 * clocks in its memory. The roster's calls are the brain's entries: `begin` the body stood, `reset` the leash, `phase`
 * phase two, `update` its tick (`arg` the clock, `flag` 1 engaged + 2 leashing), `think` its decision, `act` its body
 * step, `hit` the weak point. Aqbars (the pouncer) is the first.
 */
import * as v from 'valibot';
import { Vector3 } from 'three';
import { BRAIN_ENTRIES, type Brain } from '@wildshard/format/encounterBrain';
import type { SimHost, SimValue } from '@wildshard/engine/sim';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import type { StrikeRunner, StrikeSpec } from '@wildshard/engine/ai/strikes';
import type { PouncerContext } from '@wildshard/engine/ai/stalker';
import type { HuntBody } from '@wildshard/engine/ai/hunt';
import type { PackBrain } from '@wildshard/engine/ai/pack';
import type { V2EnvironmentColumns } from '@wildshard/engine/script/observationColumnsV2';
import { canReach } from '@wildshard/engine/ai/reach';
import { nearestOnGround } from '@wildshard/engine/sim/nearPlayer';
import { ELITE_MOMENTS, eliteGroundWord, eliteMomentWord, sayFightView } from '@wildshard/engine/sim/shardRows';
import { brainFight, brainProgramRow, type BrainFight, type BrainFightContinuation, type BrainProgram, type EncounterPorts } from '@wildshard/engine/ai/encounterBrain';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { ReturnProgram } from '../../../shared/game/population/returnProgram';
import { serverReturnRows } from '../shardfile/nativeRuntimeLoans';

/** An elite's brain: its row and the program a host stands from it. */
export interface EliteBrainLoan { readonly brain: Brain; readonly program: (host: SimHost) => BrainProgram }
const loans = new Map<string, () => EliteBrainLoan>();
/** Lend the elite `id` its brain (a test's, until the shard's own rows carry one); the unlend. */
export function lendEliteBrain(id: string, loan: () => EliteBrainLoan): () => void {
  if (loans.has(id)) throw new Error(`Elite ${id} already has a lent brain`);
  loans.set(id, loan);
  return () => { loans.delete(id); };
}
/** The elites' own brains a product names: an encounter whose brain is an `elite` one, its entity the elite's id, its
 *  law the project module it names (a fold rides that module's `shares`). */
export function productEliteBrains(product: Partial<Pick<ShardFolder, 'shardfile' | 'has' | 'section'>>): (id: string) => (() => EliteBrainLoan) | undefined {
  return id => {
    const encounter = product.shardfile?.encounters.find(entry => entry.brain?.elite === true && entry.entity === id), brain = encounter?.brain;
    if (encounter === undefined || brain === undefined) return undefined;
    const modules = product.has?.('actors/return-scripts') === true && product.section !== undefined ? serverReturnRows(product.section('actors/return-scripts')) : [];
    const module = modules.find(entry => entry.id === brain.program);
    if (module?.abi !== 2 || module.lane !== 'project') throw new Error(`Elite brain ${encounter.id} names no project module ${brain.program}`);
    const program = brainProgramRow(brain, module);
    return () => ({ brain, program: host => ReturnProgram.framed(host, program) });
  };
}
/** The brain an elite flies by: a lent one (a test's) wins over the product's own. */
export function eliteBrainLoan(id: string, own?: (id: string) => (() => EliteBrainLoan) | undefined): EliteBrainLoan | undefined {
  return (loans.get(id) ?? own?.(id))?.();
}

/** The views a pouncer's brain names: the tell's ring and its hide, and the moments. */
export const POUNCER_VIEWS = ['ring', 'hide', 'opened', 'growl', 'signature'] as const;
/** The pouncer's states, as its old continuation names them (a memory column holds the index). */
export const POUNCER_STATES = ['lurk', 'stalk', 'tell', 'leap', 'open', 'swipe', 'perch', 'home'] as const;
/** The pouncer's memory, by its slots' names (`p.<name>`). */
export const POUNCER_MEMORY = ['st', 'stT', 'cd', 'hit', 'fx', 'fy', 'fz', 'tx', 'ty', 'tz', 'goal', 'p2'] as const;
const finite = v.pipe(v.number(), v.finite()), triple = v.tuple([finite, finite, finite]);
/** The old kernel's continuation (StalkerBrain's pouncer save), which a room saved before the switch carries. */
const OldPouncer = v.strictObject({ st: v.picklist(POUNCER_STATES), stT: finite, cd: finite, from: triple, to: triple,
  goal: v.nullable(v.strictObject({ x: finite, z: finite, y: finite })), hitDone: v.picklist([0, 1, 2]) });
const Saved = v.strictObject({ brain: v.unknown() });

/** A roster member's controller as its lifecycle, kernels and continuation call it (the native kernel's surface). */
export interface EliteBrainController {
  readonly spawned: (a?: AnimalSim) => void;
  readonly disposeTell: () => void;
  readonly reset: (a: AnimalSim | null) => void;
  readonly advance: (a: AnimalSim | null, dt: number, t: number, engaged: boolean, leashing: boolean) => void;
  readonly snapshot: () => SimValue;
  readonly prepareRestore: (value: unknown) => () => void;
  /** phase two (the kernel's enterPhase2) */
  readonly phase: () => void;
  /** the body bound to the brain (spawned, adopted or restored), its brain and damage rule set */
  readonly bind: (actor: AnimalSim) => void;
}
/** What the roster's kernels lend a brain-run member. */
export interface EliteBrainPieces {
  readonly host: SimHost; readonly id: string; readonly lair: { readonly x: number; readonly z: number };
  readonly loan: EliteBrainLoan; readonly state: { readonly animal: AnimalSim | null; readonly phase2: boolean; readonly pack?: PackBrain<AnimalSim> | null };
  readonly contacts: StrikeRunner; readonly strikes: readonly StrikeSpec[];
  readonly heightAt: (x: number, z: number) => number;
  readonly signature: (id: string) => void;
  readonly brains: Map<AnimalSim, { readonly think: (body: AnimalSim, context: PouncerContext<AnimalSim>) => void; readonly act: (body: AnimalSim) => void }>;
  readonly live: () => boolean;
}

/** A roster law's own parts: its name, its views, its old kernel's continuation as memory columns, its own views' host
 *  effects and (a howler's) its frame. */
interface RosterLaw {
  readonly name: string; readonly views: readonly string[];
  readonly old: v.GenericSchema; readonly memory: (old: never) => Readonly<Record<string, number>>;
  readonly own: (moment: (name: typeof ELITE_MOMENTS[number], at?: { readonly x: number; readonly y: number; readonly z: number }) => void) => Record<string, (...numbers: number[]) => void>;
  readonly howler?: EncounterPorts<HuntBody>['howler'];
}

/** HA18 (lane elites-2): a pouncer (Aqbars) run by its brain over the body its roster stands. */
export function pouncerBrainController(pieces: EliteBrainPieces): EliteBrainController {
  return rosterBrainController(pieces, { name: 'pouncer', views: POUNCER_VIEWS, old: OldPouncer,
    memory: (old: v.InferOutput<typeof OldPouncer>) => ({ st: POUNCER_STATES.indexOf(old.st), stT: old.stT, cd: old.cd, hit: old.hitDone,
      fx: old.from[0], fy: old.from[1], fz: old.from[2], tx: old.to[0], ty: old.to[1], tz: old.to[2], goal: old.goal === null ? 0 : 1, p2: 0 }),
    own: moment => ({ opened: () => { moment('opened'); }, growl: (x = 0, y = 0, z = 0) => { moment('growl', { x, y, z }); } }) });
}

/** The views a howler's brain names: the howl's rings and their hide, the moments, the signature, and the host's own
 *  effects on the pack she leads (its regroup, scare and encircle) and on her body (a broken howl's stagger). */
export const HOWLER_VIEWS = ['ring', 'hide', 'regrouped', 'interrupted', 'closed', 'howl', 'signature', 'regroup', 'scare', 'encircle', 'stagger'] as const;
/** The howler's states, as her old continuation names them (a memory column holds the index). */
export const HOWLER_STATES = ['den', 'hold', 'howl', 'hunt', 'home'] as const;
/** The howler's memory (`k.<name>`): her state and clocks, the last hit before her howl (-1: none), her bite, her phase. */
export const HOWLER_MEMORY = ['st', 'howlT', 'stT', 'howlHit', 'cd', 'bit', 'p2'] as const;
const OldHowler = v.strictObject({ st: v.picklist(HOWLER_STATES), howlT: finite, stT: finite, howlHit: v.union([finite, v.literal(-Infinity)]), cd: finite, bit: v.boolean() });

/** HA18 (lane elites-3): a howler (Kokbori) run by her brain over the body her roster stands; the pack she leads is the
 *  roster's, her effects on it are views. */
export function howlerBrainController(pieces: EliteBrainPieces & { readonly environment: () => V2EnvironmentColumns }): EliteBrainController {
  const { state } = pieces, back = new Vector3();
  return rosterBrainController(pieces, { name: 'howler', views: HOWLER_VIEWS, old: OldHowler,
    memory: (old: v.InferOutput<typeof OldHowler>) => ({ st: HOWLER_STATES.indexOf(old.st), howlT: old.howlT, stT: old.stT,
      howlHit: old.howlHit === -Infinity ? -1 : old.howlHit, cd: old.cd, bit: old.bit ? 1 : 0, p2: 0 }),
    own: moment => ({
      regrouped: () => { moment('regrouped'); }, interrupted: () => { moment('interrupted'); }, closed: () => { moment('closed'); },
      howl: (x = 0, y = 0, z = 0) => { moment('howl', { x, y, z }); },
      regroup: (x = 0, z = 0) => { const pack = state.pack; if (pack !== null && pack !== undefined) { pack.homeX = x; pack.homeZ = z; pack.phase = 'regroup'; } },
      scare: (x = 0, z = 0, amount = 0) => { state.pack?.scare(x, z, amount); },
      encircle: () => { const pack = state.pack; if (pack !== null && pack !== undefined) { pack.awareness = 1; pack.phase = 'encircle'; } },
      stagger: (amount = 0) => { const a = state.animal; if (a !== null) { back.set(Math.sin(a.yaw), 0, Math.cos(a.yaw)).negate(); a.stagger(back, amount); } },
    }),
    howler: body => {
      const env = pieces.environment(), at = nearestOnGround(pieces.host.players, body.position.x, body.position.z).position;
      return { lookX: env.playerFwdX, lookZ: env.playerFwdZ, crouched: env.playerCrouched, grass: env.grassHeightAt(at.x, at.z),
        struck: (body as unknown as AnimalSim).lastHitT === -Infinity ? -1 : (body as unknown as AnimalSim).lastHitT };
    } });
}

/** An elite of the roster run by its brain (HA18): every roster law's one host. */
function rosterBrainController(pieces: EliteBrainPieces, law: RosterLaw): EliteBrainController {
  const { host, id, lair, loan: { brain }, state, contacts, brains, live } = pieces, kind = law.name;
  if (brain.elite !== true || brain.body !== undefined || !law.views.every(name => brain.views.includes(name))) throw new Error(`A ${kind} brain is an elite one over a creature body, with its views`);
  const strikes = brain.strikes.map(name => { const row = pieces.strikes.find(strike => strike.id === name); if (row === undefined) throw new Error(`${kind} brain names no strike ${name}`); return row; });
  const ground = eliteGroundWord(id), word = eliteMomentWord(id), tags = [`elite.${id}`, 'feel.blow', 'cover.checked'] as `${string}.${string}`[];
  const foe = () => { const at = state.animal?.position ?? lair; return nearestOnGround(host.players, at.x, at.z); };
  let telling = false, thinking: PouncerContext<AnimalSim> | null = null;
  const hide = (): void => { if (telling) sayFightView(host, ground, []); telling = false; };
  const moment = (name: typeof ELITE_MOMENTS[number], at?: { readonly x: number; readonly y: number; readonly z: number }): void => { sayFightView(host, word, [ELITE_MOMENTS.indexOf(name), at?.x ?? 0, at?.y ?? 0, at?.z ?? 0]); };
  // the old kernel's contact: one blow it fills in as it strikes, its reach asked before the strike row and as it lands
  let striking: AnimalSim | null = null, physics = host.physics, struck = foe();
  const head = new Vector3(), direction = new Vector3();
  const hit = { source: 'env' as const, sourceTags: tags, target: struck.health, amount: 0, point: head, dir: direction, cause: { kind: '', label: '' } };
  const reach = (): boolean => striking !== null && canReach(striking, struck.position, physics);
  const held = {} as { fight: BrainFight<HuntBody> };
  const hunted = (actor: AnimalSim): HuntBody => actor as HuntBody;
  const bindBrain = (actor: AnimalSim): void => {
    brains.set(actor, {
      think: (body, context) => { if (!live()) return; if (body !== actor) throw new Error('Foreign elite body'); thinking = context; try { held.fight.brain.think(hunted(body), context); } finally { thinking = null; } },
      act: body => { if (!live()) return; if (body !== actor) throw new Error('Foreign elite body'); held.fight.brain.act(hunted(body), { player: foe().position }); },
    });
    actor.combatActor().damageMul = request => live() ? held.fight.brain.damageMul(hunted(actor), request.point) : 1;
  };
  const noop = (): void => undefined;
  const ports: EncounterPorts<HuntBody> = {
    arena: { floorAt: (x, z) => pieces.heightAt(x, z), pile: noop, clear: noop, drain: noop, inArena: () => true, seal: noop },
    body: {
      spawn: () => { throw new Error('An elite\'s roster stands its body'); },
      retire: () => { throw new Error('An elite\'s roster retires its body'); }, bind: actor => { bindBrain(actor); }, ready: noop,
    },
    spawnAdd: () => { throw new Error(`A ${kind} stands no adds`); },
    player: { get position() { return thinking?.player ?? foe().position; }, dash: (x, z, seconds) => { foe().dashAt(x, z, seconds); } },
    hurt: () => { throw new Error(`A ${kind} hurts by its strikes`); }, cut: () => false, hazard: noop, rng: () => host.rng.stream('ai').next(), feed: noop,
    views: {
      ring: (...numbers) => { telling = true; sayFightView(host, ground, numbers); }, hide, signature: () => { pieces.signature(id); }, ...law.own(moment),
    },
    ...(law.howler === undefined ? {} : { howler: law.howler }),
    rewardPoint: () => new Vector3(lair.x, 0, lair.z), respawnPoint: () => ({ pos: new Vector3(lair.x, 0, lair.z), yaw: 0 }),
    path: (a, x, z, every) => { const context = thinking; if (context === null) throw new Error(`A ${kind} paths only as it thinks`); return context.pathYaw(a, x, z, every); },
    touches: {
      touch: (index, from, _asked, landed) => {
        const strike = strikes[index]; if (strike === undefined) throw new Error(`${kind} brain touched no strike ${index}`);
        physics = host.physics; striking = from; struck = nearestOnGround(host.players, from.position.x, from.position.z);
        hit.target = struck.health; hit.point = from.position; hit.cause.kind = from.kind; hit.cause.label = from.label;
        return contacts.contact(strike, { actor: from, target: struck.position, canReach: reach, hit: () => { landed(strike.damage); } });
      },
      blow: (_from, damage) => { hit.amount = damage; if (reach()) host.combat.hit(hit); },
    },
  };
  // its decisions draw nothing; the stream is lent as every brain's is
  const fight = brainFight({ brain, hazards: [], ground: 0 }, pieces.loan.program(host), host.rng.stream('ai'), ports);
  held.fight = fight;
  const prefix = brain.memory[0]?.field.split('.')[0] ?? '', p2 = fight.lane.column(`${prefix}.p2`);
  if (p2 === undefined) throw new Error(`A ${kind} brain keeps its phase`);
  const memoryOf = (old: unknown): number[] => {
    const columns = law.memory(old as never);
    return brain.memory.map(slot => {
      const value = slot.field.startsWith(`${prefix}.`) ? columns[slot.field.slice(prefix.length + 1)] : undefined;
      if (value === undefined) throw new Error(`${kind} brain memory ${slot.field} has no old column`);
      return value;
    });
  };
  return {
    spawned: actor => { if (actor === undefined) throw new Error(`A ${kind} stands on its body`); fight.release(); fight.adopt(hunted(actor)); fight.script.begin(0); },
    disposeTell: hide,
    // the leash (the roster's reset): its body as the roster holds it, none once retired
    reset: a => { if (a === null) fight.release(); else if (fight.body() !== a) fight.adopt(hunted(a)); p2.set(0); fight.script.reset(0); },
    advance: (a, dt, t, engaged, leashing) => { if (a === null) return; fight.call(BRAIN_ENTRIES.update, t, (engaged ? 1 : 0) + (leashing ? 2 : 0), dt); },
    phase: () => { fight.script.enterPhase(2); },
    // its body is the roster's (saved by its id there): the continuation keeps the brain's memory alone
    snapshot: () => ({ brain: { ...fight.continuation(actor => actor.entityId), king: null } as unknown as SimValue }),
    prepareRestore: value => {
      // a room saved before the switch carries the old kernel's columns: they are the brain's memory
      const continuation: unknown = v.is(law.old, value)
        ? { version: 1, memory: memoryOf(value), king: null, adds: [], hazards: [], shield: false, hidden: false } satisfies BrainFightContinuation
        : v.parse(Saved, value).brain;
      return () => { fight.restore(continuation, () => null); };
    },
    // the phase the law reads is the roster's: a restored or migrated member's comes with its body
    bind: actor => { p2.set(state.phase2 ? 1 : 0); if (fight.body() !== actor) fight.adopt(hunted(actor)); else bindBrain(actor); },
  };
}
