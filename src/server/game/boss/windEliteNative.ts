/** A wind-borne elite on a server (a steppe's great bird): the page's `DiverBrain` wind law over a body the population raises for it, its rows read
 *  from the page's own plan, so no new file ships and the world's roster, records and tapes stay as they are. It keeps its own rules and
 *  its own save, and a world saved before it flew here restores with it unspawned. Only a room installs it; a page's own host keeps its own. */
import * as v from 'valibot';
import { Vector3 } from 'three';
import { DiverBrain, readWindDiverSpec } from '@wildshard/engine/ai/diver';
import type { NativeEliteBindings } from '../elites/eliteRoster';
import type { HuntBody } from '@wildshard/engine/ai/hunt';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import { canReach } from '@wildshard/engine/ai/reach';
import { strikeFromData } from '@wildshard/engine/ai/strikeRows';
import { StrikeRunner } from '@wildshard/engine/ai/strikes';
import type { SimHost } from '@wildshard/engine/sim';
import { eliteNetView, publishEncounter } from '@wildshard/engine/sim/encounterRows';
import { nearestOnGround } from '@wildshard/engine/sim/nearPlayer';
import { ELITE_MOMENTS, eliteMomentWord, eliteWindWord, sayFightView } from '@wildshard/engine/sim/shardRows';
import { EliteFeatureSchema } from '@wildshard/format/eliteFeature';
import type { EliteCore, EliteCoreRecord, EliteCoreScript } from '../../../shared/game/elites/eliteSystem';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import type { EncounterIntake } from '../population/encounterIntake';
import { readEncounterIntake } from '../population/encounterBook';
import { nativePopulationOf } from '../riding/nativePopulation';
import { hasServerPlan, serverPlan } from '../shardfile/serverPlan';
import { BRAIN_ENTRIES, type Brain } from '@wildshard/format/encounterBrain';
import { brainFight, brainProgramRow, type BrainFight, type BrainFightContinuation, type BrainProgram, type EncounterPorts } from '@wildshard/engine/ai/encounterBrain';
import { ReturnProgram } from '../../../shared/game/population/returnProgram';
import { serverReturnRows } from '../shardfile/nativeRuntimeLoans';

const finite = v.pipe(v.number(), v.finite()), pair = v.tuple([finite, finite]);
const Profile = v.object({ id: v.string(), value: v.object({ def: EliteFeatureSchema.entries.fights.pipe[0].item.entries.def, pattern: v.string(), kind: v.string(), yaw: finite, offset: pair, spec: v.unknown() }) });
const Plan = v.object({ features: v.array(v.looseObject({ kind: v.string() })) });
const Construct = v.object({ rows: v.object({ profiles: v.array(Profile), strikes: v.array(v.object({ amount: finite, strike: v.unknown() })) }) });
const Rock = v.object({ rock: v.object({ x: finite, z: finite, top: finite }) });
/** HA18 (lane elites-3): the wind host's rows in game/elites (riding.elites' `wind`): its profile (lair, spec, offset),
 *  its strike rows and its rock, the plan's `elite.construct` and `elite.entry` rows it read before. */
const GameRows = v.object({ wind: v.object({ profile: Profile.entries.value, strikes: Construct.entries.rows.entries.strikes, rock: Rock.entries.rock }) });
/** The elite roster's rows (riding.elites' input), where the product carries them. */
export type WindEliteInput = unknown;
const Saved = v.strictObject({ version: v.literal(1), body: v.nullable(v.string()), policy: v.unknown(), phase2: v.boolean(), pinned: v.boolean(), core: v.unknown() });
/** HA18 (lane elites): a wind elite run by its brain saves the brain (its memory, its body by id) in place of the law. */
const SavedBrain = v.strictObject({ version: v.literal(2), brain: v.unknown(), pinned: v.boolean(), core: v.unknown() });
/** HA18 (lane elites): the old law's wind columns (DiverBrain's wind save), which a version-1 room carries. */
const WIND_MODES = ['soar', 'tell', 'stoop', 'ground', 'climb'] as const;
const oldFinite = v.pipe(v.number(), v.finite()), oldTriple = v.tuple([oldFinite, oldFinite, oldFinite]);
const OldWind = v.strictObject({ st: v.picklist(WIND_MODES), stT: oldFinite, stoopT: oldFinite, ang: oldFinite, centre: oldTriple, tgt: oldTriple, overYou: v.boolean() });

/** HA18 (lane elites): the wind elite's law as an in-step encounter brain (format 0.115 `wind`): a creature body the
 *  host stands where its law says, its law the module, its program row stood on a host. */
export interface WindBrainLoan { readonly brain: Brain; readonly program: (host: SimHost) => BrainProgram }
const windLoans = new Map<string, () => WindBrainLoan>();
/** HA18 (lane elites): lend the wind elite `id` its brain (a test's, until the shard's own rows carry one); the unlend. */
export function lendWindBrain(id: string, loan: () => WindBrainLoan): () => void {
  if (windLoans.has(id)) throw new Error(`Wind elite ${id} already has a lent brain`);
  windLoans.set(id, loan);
  return () => { windLoans.delete(id); };
}
/** HA18 (lane elites): the views a wind brain names, and the numbers each says. */
export const WIND_VIEWS = ['wind', 'hide', 'cry', 'grounded', 'signature'] as const;
/** HA18 (lane elites): the product's own wind brain for elite `id`: the encounter whose brain reads the wind and names
 *  that elite, its law the project module it names (a fold into an existing module rides its `shares`). None: the old
 *  law flies. */
function productWindBrain(product: Partial<Pick<ShardFolder, 'shardfile' | 'has' | 'section'>>, id: string): (() => WindBrainLoan) | undefined {
  const encounter = product.shardfile?.encounters.find(entry => entry.brain?.wind === true && entry.entity === id), brain = encounter?.brain;
  if (encounter === undefined || brain === undefined) return undefined;
  const modules = product.has?.('actors/return-scripts') === true && product.section !== undefined ? serverReturnRows(product.section('actors/return-scripts')) : [];
  const module = modules.find(entry => entry.id === brain.program);
  if (module?.abi !== 2 || module.lane !== 'project') throw new Error(`Wind brain ${encounter.id} names no project module ${brain.program}`);
  const program = brainProgramRow(brain, module);
  return () => ({ brain, program: host => ReturnProgram.framed(host, program) });
}
/** How its stoop throws a player: the world's own elites' knockdown row. */
export interface WindKnock { readonly speed: number; readonly min: number; readonly max: number; readonly seconds: number }
export interface NativeWindElite {
  readonly advance: (dt: number) => void;
  /** Its lair and record, for the world's rules to read as their own: what a quest counts of its kills. */
  readonly lair: { readonly id: string; readonly record: EliteCoreRecord | undefined };
}
type Core = EliteCore<EliteCoreScript<AnimalSim>>;

/** HA18 (lane elites): the wind elite's numbers as its plan carries them (a test builds its brain from the same). */
export interface WindPlanRows {
  readonly kind: string; readonly id: string; readonly lair: { readonly x: number; readonly z: number }; readonly offset: readonly [number, number];
  readonly spec: unknown; readonly rock: { readonly x: number; readonly z: number; readonly top: number };
}
/** HA18 (lane elites): the wind elite's rows from the page's own plan, or null. */
export function windPlanRows(product: Pick<ShardFolder, 'section' | 'has'>, elites?: WindEliteInput): WindPlanRows | null {
  const rows = planRows(product, elites);
  return rows === null ? null : { kind: rows.profile.kind, id: rows.profile.def.id, lair: rows.profile.def.lair, offset: rows.profile.offset, spec: rows.profile.spec, rock: rows.rock };
}
function planRows(product: Pick<ShardFolder, 'section' | 'has'>, elites?: WindEliteInput) {
  // HA18 (lane elites-3): game/elites' rows win; a product without them reads its plan's
  if (v.is(GameRows, elites)) { const { profile, strikes, rock } = v.parse(GameRows, elites).wind; return { profile, strikes, rock }; }
  if (!hasServerPlan(product)) return null;
  const { features } = v.parse(Plan, serverPlan(product));
  const rows = features.find(row => row.kind === 'elite.construct'), rock = features.find(row => row.kind === 'elite.entry');
  if (rows === undefined || rock === undefined) return null;
  const { profiles, strikes } = v.parse(Construct, rows).rows, profile = profiles.find(row => row.value.pattern === 'wind')?.value;
  return profile === undefined ? null : { profile, strikes, rock: v.parse(Rock, rock).rock };
}
/** The body a world lends it, if it flies at all. It's a grounded body lifted by its law, and a motor would stand at its spawn and stop a player. */
export async function readWindIntake(product: Pick<ShardFolder, 'section' | 'has' | 'json'> & Partial<Pick<ShardFolder, 'shardfile'>>, actors: string | undefined, elites?: WindEliteInput): Promise<EncounterIntake> {
  const rows = planRows(product, elites);
  if (rows === null) return { species: [], recipes: [] };
  return { ...await readEncounterIntake(product, [rows.profile.kind], actors), motorless: [rows.profile.kind] };
}

/** Read its rows now; nothing here touches a host. No wind row in the plan: nothing flies. */
export function prepareWindElite(product: Pick<ShardFolder, 'section' | 'has'> & Partial<Pick<ShardFolder, 'shardfile'>>, knock: WindKnock, elites?: WindEliteInput):
  ((host: SimHost, bindings: NativeEliteBindings, makeCore: () => Core, step: string, wind: () => { readonly x: number; readonly z: number }) => NativeWindElite) | null {
  const rows = planRows(product, elites);
  if (rows === null) return null;
  const { profile, rock } = rows, spec = readWindDiverSpec(profile.spec), { def } = profile, id = def.id, row = rows.strikes.find(candidate => candidate.amount === spec.stoop.damage);
  if (row === undefined) throw new Error('Missing wind elite contact');
  const strike = strikeFromData(row.strike as Parameters<typeof strikeFromData>[0]), { fields } = spec, own = productWindBrain(product, id);
  return (host, bindings, makeCore, step, wind) => {
    const population = nativePopulationOf(host);
    if (population === undefined) throw new Error('A wind elite needs its population');
    // HA18 (lane elites): a wind elite lent a brain flies by it in place of the old law (a lent brain, a test's, wins)
    const lent = (windLoans.get(id) ?? own)?.();
    if (lent !== undefined) return windBrainElite(host, { bindings, makeCore, step, wind, profile, strike, lent });
    const core = makeCore(), contact = new StrikeRunner(), { brains, pinned } = bindings, head = new Vector3(), direction = new Vector3(), word = eliteMomentWord(id), said = eliteWindWord(id);
    let body: HuntBody | null = null, phase2 = false, time = 0, telling = false, seen: { height: number; snap: number } | null = null;
    const foeOf = (at: { readonly x: number; readonly z: number }) => nearestOnGround(host.players, at.x, at.z);
    const moment = (name: typeof ELITE_MOMENTS[number], at?: { readonly x: number; readonly y: number; readonly z: number }): void => { sayFightView(host, word, [ELITE_MOMENTS.indexOf(name), at?.x ?? 0, at?.y ?? 0, at?.z ?? 0]); };
    const policy = new DiverBrain<HuntBody>(null, { pattern: 'wind', spec, ports: {
      player: { get position() { return foeOf(body?.position ?? def.lair).position; } }, rock, phase2: () => phase2, heightAt: (x, z) => host.groundHeightAt(x, z), wind, random: () => host.rng.stream('ai').next(),
      isHead: (actor, point) => actor.headWorld(head).distanceTo(point) < actor.dims.headRadius * actor.scale + .12,
      tell: { setTime: at => { time = at; }, chevron: () => undefined,
        aim: (from, to, alpha) => { telling = true; sayFightView(host, said, [from.x, from.y, from.z, to.x, to.y, to.z, alpha, time]); },
        hide: () => { if (telling) sayFightView(host, said, []); telling = false; } },
      hurt: (actor, amount) => {
        const struck = foeOf(actor.position);
        contact.contact(strike, { actor, target: struck.position, canReach: () => canReach(actor, struck.position, host.physics), hit: () => {
          host.combat.hit({ source: 'env', sourceTags: [`elite.${id}`, 'feel.blow', 'cover.checked'], target: struck.health, amount, point: actor.position, dir: direction.set(0, 0, 0), cause: { kind: actor.kind, label: actor.label } }); } });
      },
      knock: (dx, dz) => {
        const length = Math.hypot(dx, dz) || 1, speed = knock.speed * Math.max(knock.min, Math.min(knock.max, 1));
        foeOf(body?.position ?? def.lair).dashAt(dx / length * speed, dz / length * speed, knock.seconds);
      },
      grounded: () => { moment('grounded'); }, cry: at => { moment('cry', at); }, signature: () => { core.signature(id); },
    } });
    const bind = (actor: HuntBody): void => {
      body = actor; seen = null; actor.driven = true; // its law owns the body: no motor, no ground follow pulling it back under its height
      brains.set(actor, { think: (brainBody, context) => { policy.decideWind(brainBody as HuntBody, context); }, act: () => undefined });
      actor.combatActor().damageMul = request => policy.windDamage(actor, request.point);
    };
    const release = (actor: HuntBody): void => { pinned.delete(actor); brains.delete(actor); body = null; seen = null; };
    /** The height the page's `creatureViews.as` gives this law, kept here: a body's height is what an arrow hits, and a row carries it to every page. */
    const lift = (actor: HuntBody, dt: number): void => {
      const ground = host.groundHeightAt(actor.position.x, actor.position.z);
      if (!actor.alive) { actor.driven = false; actor.yOffset = 0; actor.position.y = ground; return; }
      const altitude = actor.mem[fields.altitude] ?? ground + 20, snap = actor.mem[fields.smoothed] ?? 0;
      seen ??= { height: altitude, snap };
      if (snap !== seen.snap) seen = { height: snap, snap };
      seen.height += (altitude - seen.height) * Math.min(1, dt * 6);
      actor.position.y = seen.height;
    };
    const script: EliteCoreScript<AnimalSim> = {
      def, get animal() { return body; },
      spawn: () => {
        if (body?.alive === true) throw new Error('A wind elite cannot respawn a live owner');
        if (body !== null) { const corpse = body; release(corpse); population.retireElite(corpse); }
        const actor = population.spawnElite(profile.kind, def.lair.x + profile.offset[0], def.lair.z + profile.offset[1], profile.yaw, id);
        actor.herd = -1; policy.spawnWind(actor); bind(actor); lift(actor, 0);
      },
      despawn: () => { policy.disposeWindTell(); if (body !== null) { const actor = body; release(actor); population.retireElite(actor); } },
      reset: () => { phase2 = false; policy.resetWind(); },
      enterPhase2: () => { phase2 = true; }, trophy: () => undefined,
      tick: (dt, at, engaged, leashing) => {
        if (body === null) return;
        if (engaged) pinned.add(body); else pinned.delete(body);
        policy.advanceWind(body, dt, at, engaged, leashing); lift(body, dt);
      },
    };
    const entry = core.add(script);
    publishEncounter(host, id, () => eliteNetView({ ...entry, script }));
    host.onStep(step, () => undefined, {
      joined: true,
      snapshot: () => JSON.stringify({ version: 1, body: body?.entityId ?? null, policy: policy.windSnapshot(), phase2, pinned: body !== null && pinned.has(body), core: core.snapshot() }),
      restore: value => {
        if (typeof value !== 'string') throw new Error('Wind elite continuation is a string');
        const saved = v.parse(Saved, JSON.parse(value)), commit = core.prepareRestore(saved.core), actor = saved.body === null ? null : population.bodies.find(candidate => candidate.entityId === saved.body) ?? null;
        if (actor === null && saved.body !== null) throw new Error('Wind elite continuation lost its body');
        if (body !== null) release(body);
        policy.restore(saved.policy); phase2 = saved.phase2;
        if (actor !== null) {
          bind(actor);
          // The body already keeps the last smoothed height. Resume the
          // easing there, with the snap marker consumed on that same tick.
          seen = { height: actor.position.y, snap: actor.mem[fields.smoothed] ?? 0 };
          if (saved.pinned) pinned.add(actor);
        }
        commit();
      },
    });
    return { lair: { id, record: core.record(id) }, advance: dt => {
      if (body !== null && !body.alive) { policy.disposeWindTell(); lift(body, dt); if (!population.bodies.includes(body)) release(body); }
      core.update(dt, host.clock.now);
    } };
  };
}

type WindProfile = NonNullable<ReturnType<typeof planRows>>['profile'];
/**
 * HA18 (lane elites): the wind elite flown by its brain. The host keeps the lair (EliteCore: its rules, records, leash
 * and phase two), the body (stood where the law says, bound, lifted to the height its law marks, retired), the stoop's
 * contact (the strike row's, by `touch`), the throw (`dash`), the tell's line (`wind`, `hide`) and the moments (`cry`,
 * `grounded`, `signature`); the module keeps the law: the orbit on the wind, the tell, the stoop, the ground and the
 * climb, its clocks in its memory. EliteCore's calls are its entries: `begin` stands it, `reset` the leash, `phase` 2
 * phase two, `update` its tick (`arg` the clock, `flag` 1 engaged + 2 leashing), `think` the look, `hit` the weak point.
 */
function windBrainElite(host: SimHost, pieces: {
  readonly bindings: NativeEliteBindings; readonly makeCore: () => Core; readonly step: string; readonly wind: () => { readonly x: number; readonly z: number };
  readonly profile: WindProfile; readonly strike: ReturnType<typeof strikeFromData>; readonly lent: WindBrainLoan;
}): NativeWindElite {
  const population = nativePopulationOf(host);
  if (population === undefined) throw new Error('A wind elite needs its population');
  const { profile, strike, lent, bindings: { brains, pinned } } = pieces, { brain } = lent;
  if (brain.wind !== true || brain.body !== undefined || !WIND_VIEWS.every(name => brain.views.includes(name))) throw new Error('A wind brain reads the wind over a creature body, with its views');
  const { fields } = readWindDiverSpec(profile.spec), { def } = profile, id = def.id;
  const core = pieces.makeCore(), contact = new StrikeRunner(), direction = new Vector3(), word = eliteMomentWord(id), said = eliteWindWord(id);
  let body: HuntBody | null = null, telling = false, seen: { height: number; snap: number } | null = null, thinking: Vector3 | null = null;
  const foeOf = (at: { readonly x: number; readonly z: number }) => nearestOnGround(host.players, at.x, at.z);
  const moment = (name: typeof ELITE_MOMENTS[number], at?: { readonly x: number; readonly y: number; readonly z: number }): void => { sayFightView(host, word, [ELITE_MOMENTS.indexOf(name), at?.x ?? 0, at?.y ?? 0, at?.z ?? 0]); };
  const hide = (): void => { if (telling) sayFightView(host, said, []); telling = false; };
  const tags = [`elite.${id}`, 'feel.blow', 'cover.checked'] as const;
  // A room the old law saved (version 1: DiverBrain's wind columns, the host's phase) goes on under the brain: its columns
  // are the brain's memory, its body the brain's (restored by its owner, as the brain's own continuation's is)
  const fromOldLaw = (old: v.InferOutput<typeof Saved>): v.InferOutput<typeof SavedBrain> => {
    const law = v.parse(OldWind, old.policy), was = old.body === null ? undefined : population.bodies.find(candidate => candidate.entityId === old.body);
    const columns: Readonly<Record<string, number>> = { mode: WIND_MODES.indexOf(law.st), stT: law.stT, stoopT: law.stoopT, ang: law.ang, cx: law.centre[0],
      cz: law.centre[2], tx: law.tgt[0], ty: law.tgt[1], tz: law.tgt[2], over: law.overYou ? 1 : 0, p2: old.phase2 ? 1 : 0 };
    const memory = brain.memory.map(slot => {
      const value = slot.field.startsWith('w.') ? columns[slot.field.slice(2)] : undefined;
      if (value === undefined) throw new Error(`Wind brain memory ${slot.field} has no old column`);
      return value;
    });
    const continuation: BrainFightContinuation = { version: 1, memory, king: old.body, adds: [], hazards: [], shield: false, hidden: was?.hidden ?? false };
    return { version: 2, brain: continuation, pinned: old.pinned, core: old.core };
  };
  const noop = (): void => undefined;
  // the fight, bound below; the body's brain forwards to it (its think's player is the one the population hands it)
  const held = {} as { fight: BrainFight<HuntBody> };
  const bind = (actor: HuntBody): void => {
    body = actor; seen = null; actor.driven = true; // its law owns the body: no motor, no ground follow pulling it back under its height
    brains.set(actor, { think: (brainBody, context) => { thinking = context.player; try { held.fight.brain.think(brainBody as HuntBody, context); } finally { thinking = null; } }, act: () => undefined });
    actor.combatActor().damageMul = request => held.fight.brain.damageMul(actor, request.point);
  };
  const release = (actor: HuntBody): void => { pinned.delete(actor); brains.delete(actor); body = null; seen = null; held.fight.release(); };
  /** The height the page's `creatureViews.as` gives this law, kept here: a body's height is what an arrow hits, and a row carries it to every page. */
  const lift = (actor: HuntBody, dt: number): void => {
    const ground = host.groundHeightAt(actor.position.x, actor.position.z);
    if (!actor.alive) { actor.driven = false; actor.yOffset = 0; actor.position.y = ground; return; }
    const altitude = actor.mem[fields.altitude] ?? ground + 20, snap = actor.mem[fields.smoothed] ?? 0;
    seen ??= { height: altitude, snap };
    if (snap !== seen.snap) seen = { height: snap, snap };
    seen.height += (altitude - seen.height) * Math.min(1, dt * 6);
    actor.position.y = seen.height;
  };
  const lair = def.lair, home = (): Vector3 => new Vector3(lair.x, host.groundHeightAt(lair.x, lair.z), lair.z);
  const ports: EncounterPorts<HuntBody> = {
    arena: { floorAt: (x, z) => host.groundHeightAt(x, z), pile: noop, clear: noop, drain: noop, inArena: () => true, seal: noop },
    body: {
      spawn: (x, z) => { const actor = population.spawnElite(profile.kind, x, z, profile.yaw, id); actor.herd = -1; return actor; },
      retire: actor => { release(actor); population.retireElite(actor); }, bind, ready: noop,
    },
    spawnAdd: () => { throw new Error('A wind elite stands no adds'); },
    player: { get position() { return thinking ?? foeOf(body?.position ?? lair).position; }, dash: (x, z, seconds) => { foeOf(body?.position ?? lair).dashAt(x, z, seconds); } },
    hurt: () => { throw new Error('A wind elite hurts by its strike'); }, cut: () => false, hazard: noop, rng: () => host.rng.stream('ai').next(), feed: noop,
    views: {
      wind: (...numbers) => { telling = true; sayFightView(host, said, numbers); }, hide,
      cry: (x = 0, y = 0, z = 0) => { moment('cry', { x, y, z }); }, grounded: () => { moment('grounded'); }, signature: () => { core.signature(id); },
    },
    rewardPoint: home, respawnPoint: () => ({ pos: home(), yaw: 0 }), wind: pieces.wind,
    touches: {
      touch: (_strike, from, _asked, hit) => {
        const struck = foeOf(from.position);
        return contact.contact(strike, { actor: from, target: struck.position, canReach: () => canReach(from, struck.position, host.physics), hit: () => { hit(strike.damage); } });
      },
      blow: (from, damage) => {
        host.combat.hit({ source: 'env', sourceTags: tags, target: foeOf(from.position).health, amount: damage, point: from.position, dir: direction.set(0, 0, 0), cause: { kind: from.kind, label: from.label } });
      },
    },
  };
  // its decisions draw the 'ai' stream, as the old law's did
  const fight = brainFight({ brain, hazards: [], ground: 0 }, lent.program(host), host.rng.stream('ai'), ports);
  held.fight = fight;
  const script: EliteCoreScript<AnimalSim> = {
    def, get animal() { return body; },
    spawn: () => {
      if (body?.alive === true) throw new Error('A wind elite cannot respawn a live owner');
      fight.script.begin(0);
      if (body === null) throw new Error('A wind brain stood no body');
      lift(body, 0);
    },
    despawn: () => { hide(); if (body !== null) { const actor = body; release(actor); population.retireElite(actor); } },
    reset: () => { fight.script.reset(0); },
    enterPhase2: () => { fight.script.enterPhase(2); }, trophy: () => undefined,
    tick: (dt, at, engaged, leashing) => {
      if (body === null) return;
      if (engaged) pinned.add(body); else pinned.delete(body);
      fight.call(BRAIN_ENTRIES.update, at, (engaged ? 1 : 0) + (leashing ? 2 : 0), dt); lift(body, dt);
    },
  };
  const entry = core.add(script);
  publishEncounter(host, id, () => eliteNetView({ ...entry, script }));
  host.onStep(pieces.step, () => undefined, {
    joined: true,
    snapshot: () => JSON.stringify({ version: 2, brain: fight.continuation(actor => actor.entityId), pinned: body !== null && pinned.has(body), core: core.snapshot() }),
    restore: value => {
      if (typeof value !== 'string') throw new Error('Wind elite continuation is a string');
      const raw: unknown = JSON.parse(value), saved = v.is(Saved, raw) ? fromOldLaw(raw) : v.parse(SavedBrain, raw), commit = core.prepareRestore(saved.core);
      if (body !== null) release(body);
      fight.restore(saved.brain, found => population.bodies.find(candidate => candidate.entityId === found) ?? null);
      const actor = fight.body();
      if (actor !== null) {
        // The body already keeps the last smoothed height. Resume the
        // easing there, with the snap marker consumed on that same tick.
        seen = { height: actor.position.y, snap: actor.mem[fields.smoothed] ?? 0 };
        if (saved.pinned) pinned.add(actor);
      }
      commit();
    },
  });
  return { lair: { id, record: core.record(id) }, advance: dt => {
    if (body !== null && !body.alive) { hide(); lift(body, dt); if (!population.bodies.includes(body)) release(body); }
    core.update(dt, host.clock.now);
  } };
}
