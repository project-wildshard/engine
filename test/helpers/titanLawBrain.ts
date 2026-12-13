import { BRAIN_VERBS as V, type Brain } from '@wildshard/format/encounterBrain';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { Rng } from '@wildshard/format/seededRng';
import { V2_ACTION_OPS, type V2ActionBinding } from '@wildshard/format/scriptActionsV2';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import { ProjectedState, type ProjectedSnapshot, type ReturnProgram } from '../../src/shared/game/population/returnProgram';
import { installChannelPrograms } from '../../src/shared/game/animation/channelPrograms';
import { ARENA_TELL_CALLS } from '../../src/shared/game/shardfile/wirePrompts';
import type { OpenArenaFightSnapshot } from '../../src/shared/game/boss/openArenaFight';
import { arenaTieWord } from '../../src/shared/game/boss/arenaAnswers';

/**
 * HOST-AUDIT HA18 (lane titan-2): the Storm Titan's sequence (`OpenArenaFight`) as an in-step encounter brain, step 3
 * of the port. Its numbers stay Nalati's: the reference program's sub-calls are titan's existing projections (life,
 * clocks, the support couple, each rider's member, the whirl gate), each a `ProjectedState` whose state and accumulator
 * live in brain memory, restored before a sub-call and written back after it, so a continuation is the memory alone.
 * The engine keeps what is not law (the cloud body's pose matrices, the fire field's cells, the whirls' wander laws).
 *
 * This first cut is the brain row: its memory, laid out from the real rows, which fixes the frame Nalati's module must
 * declare (and checks the coordinator's 192 against the built product). The reference program comes next.
 */

/** A projected state's memory: each state key as `<group>.<key>`, then its decision accumulator `acc.<group>` (its own
 *  namespace: the clocks' state has an `elapsed` of its own). */
function projected(group: string, initial: Readonly<Record<string, number>>): { field: string; initial: number }[] {
  return [...Object.keys(initial).sort().map(key => ({ field: `${group}.${key}`, initial: initial[key] ?? 0 })), { field: `acc.${group}`, initial: 0 }];
}

/** The slots an update carries across its rounds. */
export const STEP_SLOTS = ['step.think', 'step.dt', 'step.hp', 'step.riders', 'step.mask', 'step.chains'] as const;
/** The arena's tells, the brain's views. */
export const TITAN_TELLS = ['spear', 'fork', 'chain', 'lane'] as const;
/** The strike rows the law lands contacts by. */
export const TITAN_STRIKES = ['spear', 'wind', 'chain', 'fire', 'whirl', 'wall'] as const;
/** What a think step's boundary answer leaves for the update's last rounds (titan-5): its prompt's reach, its hold, and a
 *  word of its label (bits 0-1) and its disarm, wall, clear and held x and z bits. */
/** The pose cells the view slot writes (format/arenaView `cells`), kept apart from the pose until the update takes them. */
export const VIEW_CELLS = ['bend', 'raise', 'castL'] as const;
export const BOUND_SLOTS = ['bound.radius', 'bound.x', 'bound.z', 'bound.word'] as const;
const BOUND_DISARM = 4, BOUND_HURT = 8, BOUND_CLEAR = 16, BOUND_X = 32, BOUND_Z = 64;
/** The tie prompt's labels by the boundary's `label` (0 on horseback, 1 on foot, 2 the wind quiet). */
export const titanPromptLabels = (data: ArenaScriptData): string[] => [data.lines.tie, data.lines.tieOnFoot, data.lines.tieQuiet];
/** The view a page hears a tie press's line by (the fight's `arenaTieWord`). */
export const titanTieView = (data: ArenaScriptData): string => arenaTieWord(data.definition.id);
/** A rider's break as the law feeds it, with `count` riders left (none: the last rider's line). */
export function riderBreakLine(data: ArenaScriptData, count: number): string {
  return count > 0 ? data.lines.riderBreaks + data.view.remaining.replace('{count}', String(count)) : data.lines.lastRider;
}
/** Every line the law speaks, each once. */
function titanLines(data: ArenaScriptData): string[] {
  const all = [...Object.values(data.lines), ...data.phaseLines, ...data.immuneLines, ...data.tieLines, ...data.supportSites.map((_site, i) => riderBreakLine(data, i))];
  return [...new Set(all)].filter(line => line.length > 0);
}

/** The Titan's brain row over his fight's rows (`readArenaScriptData`) and his geometry file (the posed body's specimen);
 *  `program` the module row it names. */
export function titanLawBrain(data: ArenaScriptData, geometry: string, program = 'titan-law'): Brain {
  const { support, whirls } = data;
  const member = { ...support.member, theta: 0 };
  const memory = [
    ...projected('life', data.script.fight.initial),
    ...projected('clocks', data.clocks.frame.initial),
    ...projected('support', support.initial),
    ...data.supportSites.flatMap((_site, i) => projected(`rider.${String(i)}`, member)),
    ...projected('gate', whirls.gate.law.initial),
    // the body's pose (the view slot writes bend, raise and castL back: brainSlot's cells), its looks, the spear
    ...Object.keys(data.pose).map(key => ({ field: `pose.${key}`, initial: data.pose[key as keyof typeof data.pose] })),
    ...['visible', 'alpha', 'flash', 'dome'].map(key => ({ field: `look.${key}`, initial: key === 'alpha' ? 1 : 0 })),
    ...['x', 'y', 'z'].map(key => ({ field: `spear.${key}`, initial: 0 })),
    // the riders the law still holds (a bit a site), the fire's two flags, the boundary's mask (the hazards' decision dt
    // is set and spent in one update, so it needs no slot)
    ...['riders.on', 'fire.on', 'fire.clear', 'boundary.mask'].map(field => ({ field, initial: 0 })),
    // what an update decided that its later rounds (`again`) still need: the life's decision seconds, the clocks' step
    // seconds and the target's health at that step, the riders the step saw, the couple's mask (with its broke and the
    // invulnerability), the chains' strikes and hurts (titan-3)
    ...STEP_SLOTS.map(field => ({ field, initial: 0 })),
    // the boundary answer a think step decided, applied after the update's other rounds as the fight's host did (titan-5)
    ...BOUND_SLOTS.map(field => ({ field, initial: 0 })),
    // the view slot's pose cells (its sim read eases them; the update takes them after the tell, as the fight did)
    ...VIEW_CELLS.map(key => ({ field: `view.${key}`, initial: data.pose[key] })),
  ];
  const actors = support.actors;
  if (actors === undefined) throw new Error('The Titan names no rider rows');
  return {
    program, think: 0.1,
    // the most verbs one call writes: memory and 6 x 13 channels fit the module's 256 (format 0.114 counts it; the
    // boundary's 4 slots took the 14th verb, titan-5)
    verbs: 13, memory,
    // the riders' steering reads their memory by the rows' names (addMark)
    marks: Object.keys(actors.memory).sort(),
    // the arena's tells, each called [index, call (ARENA_TELL_CALLS), its numbers]; every line the law speaks, a rider's
    // break with each count it can leave
    views: [...TITAN_TELLS, titanTieView(data)], lines: titanLines(data), strikes: [...TITAN_STRIKES],
    body: { kind: 'posed', specimen: geometry, pose: Object.keys(data.pose), hp: data.place.heartHp,
      closed: data.view.target.closed, open: data.view.target.open, lock: data.view.target.range },
    track: data.supportSites.length, mount: true, ground: true, weather: { strike: data.weather.strike, clearing: data.weather.clearing },
    field: { rows: 'arena/field', program: data.programs.wind.script.id }, movers: { rows: 'arena/whirls', program: data.programs.wind.script.id, count: whirls.laws.length },
    prompt: { labels: titanPromptLabels(data) },
  };
}

/** The law's part of the old fight's continuation: what the brain's memory holds (the field's cells, the whirls' wander
 *  laws and draws, the burnt queue, the boundary's pending effect, the heart target and the view cells stay the host's). */
export interface TitanLawState {
  readonly life: ProjectedSnapshot; readonly clocks: ProjectedSnapshot; readonly support: ProjectedSnapshot; readonly gate: ProjectedSnapshot;
  readonly riders: readonly { readonly site: number; readonly law: ProjectedSnapshot }[];
  readonly pose: Readonly<Record<string, number>>; readonly spear: readonly [number, number, number];
  readonly body: { readonly visible: boolean; readonly alpha: number; readonly flash: number; readonly dome: boolean };
  readonly fireOn: boolean; readonly fireClear: boolean; readonly mask: number;
}
/** The law's part of an old continuation. */
export function titanLawState(saved: OpenArenaFightSnapshot): TitanLawState {
  return { life: saved.life, clocks: saved.clocks, support: saved.support, gate: saved.whirls.gate, riders: saved.riders, pose: saved.pose, spear: saved.spear,
    body: saved.body, fireOn: saved.fireOn, fireClear: saved.fireClear, mask: saved.boundary.mask };
}

/** Memory columns by name for a brain row: read with a default-free get, written whole. */
function columns(brain: Brain): { readonly get: (field: string) => number; readonly set: (field: string, value: number) => void; readonly values: number[] } {
  const at = new Map(brain.memory.map((slot, i) => [slot.field, i] as const)), values = brain.memory.map(slot => slot.initial);
  const index = (field: string): number => { const i = at.get(field); if (i === undefined) throw new Error(`Titan memory has no ${field}`); return i; };
  return { values, get: field => values[index(field)] ?? Number.NaN, set: (field, value) => { values[index(field)] = value; } };
}
/** The groups' state keys, as the memory lays them out (its `<group>.<key>` slots). */
function keysOf(brain: Brain, group: string): string[] {
  const prefix = `${group}.`;
  return brain.memory.filter(slot => slot.field.startsWith(prefix) && !slot.field.slice(prefix.length).includes('.')).map(slot => slot.field.slice(prefix.length));
}
const flag = (on: boolean): number => on ? 1 : 0;

/** The law's state as the brain's memory columns (a restore's `memory`), every slot written. */
export function packTitan(brain: Brain, law: TitanLawState): number[] {
  const memory = columns(brain);
  const put = (group: string, snap: ProjectedSnapshot): void => {
    const keys = keysOf(brain, group);
    if (Object.keys(snap.state).length !== keys.length) throw new Error(`Titan memory lays out ${group} differently`);
    for (const key of keys) { const value = snap.state[key]; if (value === undefined) throw new Error(`Titan ${group} has no ${key}`); memory.set(`${group}.${key}`, value); }
    memory.set(`acc.${group}`, snap.elapsed);
  };
  put('life', law.life); put('clocks', law.clocks); put('support', law.support); put('gate', law.gate);
  let on = 0;
  for (const rider of law.riders) { put(`rider.${String(rider.site)}`, rider.law); on |= 1 << rider.site; }
  memory.set('riders.on', on);
  for (const key of keysOf(brain, 'pose')) memory.set(`pose.${key}`, law.pose[key] ?? Number.NaN);
  const { body } = law;
  memory.set('look.visible', flag(body.visible)); memory.set('look.alpha', body.alpha); memory.set('look.flash', body.flash); memory.set('look.dome', flag(body.dome));
  ['x', 'y', 'z'].forEach((key, i) => { memory.set(`spear.${key}`, law.spear[i] ?? Number.NaN); });
  memory.set('fire.on', flag(law.fireOn)); memory.set('fire.clear', flag(law.fireClear)); memory.set('boundary.mask', law.mask);
  return memory.values;
}

/** The brain's memory columns as the law's state: `packTitan` undone. */
export function unpackTitan(brain: Brain, values: readonly number[]): TitanLawState {
  const memory = columns(brain);
  values.forEach((value, i) => { const slot = brain.memory[i]; if (slot !== undefined) memory.set(slot.field, value); });
  const take = (group: string): ProjectedSnapshot => ({ state: Object.fromEntries(keysOf(brain, group).map(key => [key, memory.get(`${group}.${key}`)])), elapsed: memory.get(`acc.${group}`) });
  const on = memory.get('riders.on'), sites = brain.track ?? 0, riders: { site: number; law: ProjectedSnapshot }[] = [];
  for (let site = 0; site < sites; site++) if ((on & (1 << site)) !== 0) riders.push({ site, law: take(`rider.${String(site)}`) });
  return { life: take('life'), clocks: take('clocks'), support: take('support'), gate: take('gate'), riders,
    pose: Object.fromEntries(keysOf(brain, 'pose').map(key => [key, memory.get(`pose.${key}`)])),
    spear: [memory.get('spear.x'), memory.get('spear.y'), memory.get('spear.z')],
    body: { visible: memory.get('look.visible') === 1, alpha: memory.get('look.alpha'), flash: memory.get('look.flash'), dome: memory.get('look.dome') === 1 },
    fireOn: memory.get('fire.on') === 1, fireClear: memory.get('fire.clear') === 1, mask: memory.get('boundary.mask') };
}

// ---- the reference program (titan-3): `OpenArenaFight`'s sequence over brain memory ----

/** What the reference program calls besides its memory: titan's attack program (each projected state's and the
 *  commands' program, lent by the zone's module) and the ground's height (the projection's `groundHeight` query). */
export interface TitanLawDeps { readonly author: ReturnProgram; readonly ground: (x: number, z: number) => number }
type Frame = Readonly<Record<string, number>>;
/** An entry's round: its steps from `stage` on, as many as fit one call's verbs. */
interface TitanStep { readonly run: () => void; readonly draws?: boolean }

/**
 * The Titan's law as an in-step encounter brain, `OpenArenaFight` line for line: each projected state is restored from
 * memory, its projection called (the same rows on the same program, so the numbers stay Nalati's) and written back; every
 * port call the fight made is a verb in the fight's order. An entry is a list of steps; a call runs as many as fit its
 * verbs and asks `again` with the next one's index, and a step that draws the shared stream after a verb whose host
 * effect draws it (an add standing, a cell lit) waits for the next round, so the draws fall in the fight's order.
 */
export function titanLawReference(data: ArenaScriptData, brain: Brain, deps: TitanLawDeps): BrainProgram {
  const { author } = deps, rows = data.support, actors = rows.actors, gateRows = data.whirls.gate;
  if (actors === undefined) throw new Error('The Titan names no rider rows');
  const memberOutputs = ['show', 'alpha', 'hurt', ...Object.values(actors.memory)];
  const states = {
    life: new ProjectedState(data.script.fight, author), clocks: new ProjectedState(data.clocks.frame, author),
    support: new ProjectedState({ ...rows, signal: 'couple', outputs: ['index', 'hp', 'mask', 'broke'] }, author),
    gate: new ProjectedState({ ...gateRows.law, signals: { step: gateRows.law.signal, arm: gateRows.arm }, signal: 'step', outputs: Object.keys(gateRows.law.retain) }, author),
    riders: data.supportSites.map(site => new ProjectedState({ initial: { ...rows.member, theta: site.theta }, parameters: rows.parameters, signals: rows.signals, signal: 'member',
      outputsEvents: { member: memberOutputs, damage: ['alpha'] } }, author)),
  };
  const pose: Record<string, number> = { ...data.pose }, alpha = { value: 1 }, flash = { value: 0 };
  const viewRead = { fighting: 0, victoryT: -1, phase: 0, domeBroken: 0, open: 0, flash: 0 };
  const fightDraw = installChannelPrograms(data.geometry.poses, data.view.group, new Map<string, unknown>([['pose', pose], ['alpha', alpha], ['flash', flash], ['fight', viewRead]]));
  const shared = { states, pose, alpha, flash, viewRead, fightDraw, memberOutputs };
  return {
    prepare: (signal, observations, random) => {
      const draws = new Rng(0);
      if (random !== undefined) draws.restore(random.snapshot());
      const values = new TitanCall(data, brain, deps, shared, observations, draws).run(signal);
      return { values, accept: () => { if (random !== undefined) random.restore(draws.snapshot()); } };
    },
  };
}

interface TitanShared {
  readonly states: { readonly life: ProjectedState; readonly clocks: ProjectedState; readonly support: ProjectedState; readonly gate: ProjectedState; readonly riders: readonly ProjectedState[] };
  readonly pose: Record<string, number>; readonly alpha: { value: number }; readonly flash: { value: number };
  readonly viewRead: { fighting: number; victoryT: number; phase: number; domeBroken: number; open: number; flash: number };
  readonly fightDraw: ReturnType<typeof installChannelPrograms>; readonly memberOutputs: readonly string[];
}
const BIT_BROKE = 2 ** 16, BIT_INVULN = 2 ** 17, BIT_EARLY = 2 ** 18, BIT_RIDERS = 2 ** 19;
const bit = (word: number, at: number): boolean => Math.floor(word / 2 ** at) % 2 === 1;

/** One call of the Titan's law: the memory and frame it read, the verbs it writes, the memory it leaves. */
class TitanCall {
  private readonly m: Record<string, number> = {};
  private readonly start: Record<string, number>;
  private readonly verbs: number[][] = [];
  /** a verb this round whose host effect draws the shared stream (an add standing, a cell lit) */
  private hostDrew = false;
  constructor(private readonly data: ArenaScriptData, private readonly brain: Brain, private readonly deps: TitanLawDeps, private readonly s: TitanShared,
    private readonly f: Frame, private readonly rng: Rng) {
    for (const slot of brain.memory) this.m[slot.field] = f[slot.field] ?? slot.initial;
    this.start = { ...this.m };
  }

  run(signal: string): Record<string, number> {
    const stage = this.f['stage'] ?? 0;
    this.steps(this.entry(signal), stage);
    if (this.verbs.length > this.brain.verbs) throw new Error(`Titan law: ${signal} stage ${stage} wrote ${this.verbs.length} verbs`);
    const out: Record<string, number> = {};
    for (const slot of this.brain.memory) { const next = this.m[slot.field]; if (next !== undefined && !Object.is(next, this.f[slot.field] ?? slot.initial)) out[slot.field] = next; }
    this.verbs.forEach((verb, i) => { out[`verb.${i}`] = verb[0] ?? 0; verb.slice(1).forEach((value, k) => { out[`verb.${i}.${k + 1}`] = value; }); });
    return out;
  }

  /** Run steps from `from` while they fit the call (its verbs, the host's state verbs after them and an `again`). */
  private steps(list: readonly TitanStep[], from: number): void {
    for (let i = from; i < list.length; i++) {
      const step = list[i];
      if (step === undefined) break;
      if (step.draws === true && this.hostDrew) { this.verb(V.again, i); this.sync(); return; }
      const mark = { m: { ...this.m }, verbs: this.verbs.length, rng: this.rng.snapshot(), hostDrew: this.hostDrew };
      this.load(); step.run(); this.save();
      const more = i + 1 < list.length;
      if (this.verbs.length + this.syncCount() + (more ? 1 : 0) > this.brain.verbs) {
        if (mark.verbs === 0) throw new Error(`Titan law: step ${i} alone writes ${this.verbs.length} verbs`);
        Object.assign(this.m, mark.m); this.verbs.length = mark.verbs; this.rng.restore(mark.rng); this.hostDrew = mark.hostDrew;
        this.verb(V.again, i); this.sync(); return;
      }
    }
    this.sync();
  }
  // the host's own state the law's memory decides (the cloud shown, the heart, the health, the shimmer), written when it moved
  private heartOf(m: Readonly<Record<string, number>>): number {
    return m['life.fighting'] === 1 && m['look.visible'] === 1 && (m['life.victoryT'] ?? 0) < 0 ? (m['life.open'] === 1 ? 1 : 0) : -1;
  }
  private syncs(): number[][] {
    const a = this.start, b = this.m, out: number[][] = [];
    if (a['look.visible'] !== b['look.visible']) out.push([V.hidden, b['look.visible'] === 1 ? 0 : 1]);
    if (this.heartOf(a) !== this.heartOf(b)) out.push([V.heart, this.heartOf(b)]);
    if (a['life.hp'] !== b['life.hp']) out.push([V.hp, b['life.hp'] ?? 0]);
    const shield = this.data.script.fight.retainEvents.step.shield;
    if (a[`life.${shield}`] !== b[`life.${shield}`]) out.push([V.shield, b[`life.${shield}`] ?? 0]);
    return out;
  }
  private syncCount(): number { return this.syncs().length; }
  private sync(): void { for (const verb of this.syncs()) this.verbs.push(verb); }

  // ---- memory: the projected states restored before a step and written back after it ----
  private load(): void {
    const { states, pose } = this.s, take = (group: string, ps: ProjectedState): void => {
      const state: Record<string, number> = {};
      for (const key of Object.keys(ps.state)) state[key] = this.m[`${group}.${key}`] ?? Number.NaN;
      ps.restore({ state, elapsed: this.m[`acc.${group}`] ?? 0 });
    };
    take('life', states.life); take('clocks', states.clocks); take('support', states.support); take('gate', states.gate);
    states.riders.forEach((ps, i) => { take(`rider.${String(i)}`, ps); });
    for (const key of Object.keys(pose)) pose[key] = this.m[`pose.${key}`] ?? Number.NaN;
  }
  private save(): void {
    const { states, pose } = this.s, put = (group: string, ps: ProjectedState): void => {
      const snap = ps.snapshot();
      for (const [key, value] of Object.entries(snap.state)) this.m[`${group}.${key}`] = value;
      this.m[`acc.${group}`] = snap.elapsed;
    };
    put('life', states.life); put('clocks', states.clocks); put('support', states.support); put('gate', states.gate);
    states.riders.forEach((ps, i) => { put(`rider.${String(i)}`, ps); });
    for (const [key, value] of Object.entries(pose)) this.m[`pose.${key}`] = value;
  }
  private get life(): ProjectedState { return this.s.states.life; }
  private get clocks(): ProjectedState { return this.s.states.clocks; }
  private lv(key: string): number { return this.life.value(key); }
  private get step(): ArenaScriptData['script']['fight']['retainEvents']['step'] { return this.data.script.fight.retainEvents.step; }

  // ---- verbs ----
  private verb(id: number, ...args: number[]): void { this.verbs.push([id, ...args]); if (id === V.add || id === V.ignite || id === V.hold) this.hostDrew = true; }
  private tell(kind: typeof TITAN_TELLS[number], index: number, call: typeof ARENA_TELL_CALLS[number], ...args: number[]): void {
    const numbers = [index, ARENA_TELL_CALLS.indexOf(call), ...args];
    this.verb(V.view, this.brain.views.indexOf(kind), numbers.length, ...numbers.slice(0, 3));
    if (numbers.length > 3) this.verb(V.more, ...numbers.slice(3));
  }
  private lineIndex(text: string): number { const i = this.brain.lines.indexOf(text); if (i < 0) throw new Error(`Titan law: line ${text}`); return i; }
  private feed(text: string): void { if (text.length > 0) this.verb(V.line, this.lineIndex(text)); }
  private strike(name: typeof TITAN_STRIKES[number], x: number, y: number, z: number, damage: number, line: string, thrown: boolean): void {
    this.verb(V.strike, this.brain.strikes.indexOf(name), x, y, z, damage); this.verb(V.more, this.lineIndex(line), thrown ? 1 : 0);
  }
  private bolt(x: number, z: number): void { this.verb(V.bolt, x, z); this.m['look.flash'] = 1; }
  /** The fight's ignite command (its program's `commands.ignite`), lit where the program puts it. */
  private ignite(x: number, z: number): void {
    const project = this.deps.author.prepareWorld;
    if (project === undefined) throw new Error('Missing encounter command transport');
    const binding: V2ActionBinding = { identity: 'arena', handle: 1, targets: new Map([[1, { identity: 'field', kind: 'cell-field' }]]), operations: new Set([V2_ACTION_OPS.ignite]),
      maxCommands: 1, bounds: { coordinate: Number.MAX_VALUE, velocity: 0 } };
    const prepared = project(this.data.commands.ignite, { x, z }, new Map([[1, binding]])), action = prepared.actions[0];
    if (Object.keys(prepared.values).length > 0 || prepared.actions.length !== 1 || action === undefined || action.kind !== 'ignite') throw new Error('Invalid encounter command result');
    prepared.accept();
    this.verb(V.ignite, action.x, action.z);
  }

  // ---- the riders: list index i is the i-th site with a rider, in site order (its add handle is its site) ----
  private sites(): number[] { const on = this.m['riders.on'] ?? 0, out: number[] = []; for (let i = 0; i < this.data.supportSites.length; i++) if (bit(on, i)) out.push(i); return out; }
  private setRider(site: number, on: boolean): void { const word = this.m['riders.on'] ?? 0; this.m['riders.on'] = on === bit(word, site) ? word : on ? word + 2 ** site : word - 2 ** site; }
  private clearRiders(): void {
    for (const site of this.sites()) { this.tell('lane', site, 'hide'); this.verb(V.retire, site, this.f[`add.${String(site)}.alive`] === 1 ? 0 : 1); this.setRider(site, false); }
  }
  private setBroke(on: boolean): void { this.life.event('support', { hp: this.lv('hp'), broke: Number(on) }); }

  // ---- the entries ----
  private entry(signal: string): readonly TitanStep[] {
    const f = this.f, arg = f['arg'] ?? 0;
    switch (signal) {
      case 'reset': return this.reset(arg);
      case 'intro': return [{ run: () => { this.intro(arg, f['flag'] === 1); } }];
      case 'begin': return this.phaseEffects('begin', arg);
      case 'phase': return this.phaseEffects('phase', arg);
      case 'victory': return this.victory();
      case 'update': return this.update();
      case 'hit': return [{ run: () => { this.hit(); } }];
      case 'clamp': return [{ run: () => { this.life.event('clamp', { share: arg }); } }];
      case 'guard': return [{ run: () => { this.life.event('invulnerable', { amount: arg }); } }];
      case 'tie': return [{ run: () => { this.tie(arg, f['flag'] === 1); } }];
      case 'seal': return [{ run: () => { this.life.event('seal', { amount: arg }); } }];
      case 'think': case 'act': return [];
      default: throw new Error(`Titan law: no entry ${signal}`);
    }
  }

  private reset(phase: number): TitanStep[] {
    const d = this.data;
    return [
      { run: () => {
        this.life.restart({ phase, share: d.phases[phase]?.at ?? 1, tied: this.lv('tied'), sealed: this.lv('sealed') }); this.clocks.reset();
        this.m['boundary.mask'] = 0;
        Object.assign(this.s.pose, d.pose); this.m['look.alpha'] = 1; this.m['look.dome'] = 0; this.m['look.visible'] = 0;
        this.tell('spear', 0, 'hide'); this.tell('fork', 0, 'hide');
      } },
      { run: () => { this.clearRiders(); } },
      { run: () => {
        this.setBroke(false); this.s.states.support.reset();
        this.verb(V.fieldClear); this.m['fire.clear'] = 1; this.m['fire.on'] = 0;
        this.clocks.set(d.clocks.clear); d.clocks.landings.forEach((_row, i) => { this.tell('chain', i, 'hide'); });
      } },
      { run: () => {
        const gate = this.s.states.gate;
        gate.event('arm', { [d.whirls.gate.inputs.mask]: 0 });
        d.whirls.gate.slots.forEach((slot, i) => { this.verb(V.mover, i, 0, gate.value(slot.weight)); });
      } },
    ];
  }

  private intro(t: number, short: boolean): void {
    const d = this.data, ev = d.script.fight.retainEvents.intro;
    if (this.m['look.visible'] !== 1) this.m['look.visible'] = 1;
    if (this.life.event('introClock', { t })['zzzzIntroTick'] === 1) {
      const answer = this.life.event('intro', { t, amount: Number(short) });
      this.s.pose['rise'] = this.lv(ev.rise); this.s.pose['kneel'] = this.lv(ev.kneel);
      this.m['look.alpha'] = this.lv(ev.alpha); this.m['look.flash'] = answer['flash'] ?? this.m['look.flash'] ?? 0;
      if (answer['strike'] === 1) this.bolt(d.arena.center.x + d.view.introBolt.x, d.arena.center.z + d.view.introBolt.z);
    }
    this.verb(V.focus, this.f['headX'] ?? 0, this.f['headY'] ?? 0, this.f['headZ'] ?? 0);
  }

  /** begin and enterPhase: the life's row (kept in the step slots across rounds), then its effects. */
  private phaseEffects(event: 'begin' | 'phase', phase: number): TitanStep[] {
    const d = this.data, m = this.m;
    return [
      { run: () => {
        const row = this.life.event(event, { phase });
        this.clocks.set({ mode: row['mode'] ?? 0, cd: row['cd'] ?? 0 }); this.tell('spear', 0, 'hide'); this.tell('fork', 0, 'hide');
        const p = this.s.pose; p['bend'] = d.pose.bend; p['raise'] = d.pose.raise; p['rise'] = row['rise'] ?? p['rise'] ?? 0;
        this.s.states.gate.event('arm', { [d.whirls.gate.inputs.mask]: (row['mask'] ?? 0) | 0 });
        m['step.riders'] = row['arm'] ?? 0; m['step.mask'] = row['spread'] ?? 0; m['step.chains'] = row['index'] ?? -1;
      } },
      { run: () => { if (m['step.riders'] === 1) this.setBroke(false); this.clearRiders(); } },
      { run: () => {
        if (m['step.riders'] !== 1) return;
        d.supportSites.forEach((site, i) => {
          this.verb(V.add, i, site.x, site.z, 0); this.setRider(i, true);
          const ps = this.s.states.riders[i]; ps?.reset();
        });
      } },
      { run: () => {
        if (m['step.mask'] !== 1) return;
        m['fire.on'] = 1;
        for (const seed of d.seeds) this.ignite((this.f['playerX'] ?? 0) + seed.x, (this.f['playerZ'] ?? 0) + seed.z);
      } },
      { run: () => { this.feed(d.phaseLines[m['step.chains'] ?? -1] ?? ''); } },
    ];
  }

  private victory(): TitanStep[] {
    const d = this.data;
    return [
      { run: () => {
        this.life.event('victory');
        this.clocks.set({ mode: 0 }); this.tell('spear', 0, 'hide'); this.tell('fork', 0, 'hide');
        this.clocks.set(d.clocks.clear); d.clocks.landings.forEach((_row, i) => { this.tell('chain', i, 'hide'); });
      } },
      { run: () => { this.clearRiders(); } },
      { run: () => { this.verb(V.fieldOut); this.m['fire.on'] = 0; this.s.states.gate.event('arm', { [d.whirls.gate.inputs.mask]: 0 }); } },
    ];
  }

  private hit(): void {
    const f = this.f, flag = f['flag'] ?? 0;
    if (flag > 0) {
      // an add's share: its rider law's damage event while it rides (no rider: whole damage)
      const site = flag - 1, ps = this.s.states.riders[site];
      const k = ps !== undefined && bit(this.m['riders.on'] ?? 0, site)
        ? ps.event('damage', { x: f['hitX'] ?? 0, z: f['hitZ'] ?? 0, px: f['playerX'] ?? 0, pz: f['playerZ'] ?? 0, radius: f['arg'] ?? 0 })['alpha'] ?? 1 : 1;
      this.verb(V.multiplier, k); return;
    }
    const answer = this.life.event('damage', { amount: f['arg'] ?? 0, mode: this.clocks.value('mode') });
    if (answer['show'] === 1) this.verb(V.toast, this.lineIndex(this.data.immuneLines[answer['index'] ?? 0] ?? ''));
    if (answer['flash'] === 1) this.m['look.flash'] = 1;
  }

  // ---- update: the head (the life, the pose, the clocks and the spear), the couple, each rider, the dome, each chain,
  //      the tail (the tells' clock, the whirlwinds, the fire) ----
  private update(): TitanStep[] {
    const riders: TitanStep[] = [];
    for (let i = this.data.supportSites.length - 1; i >= 0; i--) riders.push({ run: () => { this.rider(i); } });
    return [{ run: () => { this.head(); }, draws: true }, { run: () => { this.couple(); }, draws: true }, ...riders,
      { run: () => { this.dome(); } }, ...this.data.clocks.landings.map((_row, k) => ({ run: () => { this.chain(k); } })), { run: () => { this.tail(); } },
      // the boundary answer, as the fight's host applied it after the update: the prompt, a disarm and the hold, then (a
      // round later when the hold moved the target) the wall where the target stands and the clear
      { run: () => { this.boundary(); } }, { run: () => { this.boundaryAfter(); }, draws: true }];
  }
  private get early(): boolean { return bit(this.m['step.mask'] ?? 0, 18); }
  private head(): void {
    const d = this.data, f = this.f, m = this.m, dt = f['dt'] ?? 0, t = f['arg'] ?? 0, fighting = f['flag'] ?? 0, boss = f['boss'] ?? 0;
    for (const slot of STEP_SLOTS) m[slot] = 0;
    const decision = this.life.step(dt, { px: f['playerX'] ?? 0, pz: f['playerZ'] ?? 0, cx: d.arena.center.x, cz: d.arena.center.z, radius: d.place.arenaRadius,
      mounted: f['mounted'] ?? 0, fighting, mode: this.clocks.value('mode'), engaged: Number(boss >= 2 && boss <= 4), storm: f['storm'] ?? 0,
      armed: Number(boss === 1), victory: Number(boss === 5) });
    m['step.think'] = decision.dt;
    if (decision.dt > 0) {
      m['boundary.mask'] = this.lv(this.step.mask); if (decision.values['show'] === 0) { m['look.visible'] = 0; m['look.dome'] = 0; }
      const a = decision.values, label = a['label'] === 1 ? 1 : a['label'] === 2 ? 2 : 0;
      m['bound.radius'] = a['radius'] ?? 0; m['bound.x'] = a['x'] ?? 0; m['bound.z'] = a['z'] ?? 0;
      m['bound.word'] = label + (a['disarm'] === 1 ? BOUND_DISARM : 0) + (a['hurt'] === 1 ? BOUND_HURT : 0) + (a['clear'] === 1 ? BOUND_CLEAR : 0)
        + (a['x'] === undefined ? 0 : BOUND_X) + (a['z'] === undefined ? 0 : BOUND_Z);
    }
    if (m['look.visible'] !== 1 && this.lv('victoryT') < 0) { m['step.mask'] = BIT_EARLY; return; }
    const { viewRead, alpha, flash, fightDraw } = this.s;
    Object.assign(viewRead, { fighting, victoryT: this.lv('victoryT'), phase: this.lv('phase'), domeBroken: this.lv('broke'), open: this.lv('open'), flash: f['flash'] ?? 0 });
    alpha.value = m['look.alpha'] ?? 1; flash.value = m['look.flash'] ?? 0;
    fightDraw.evaluate({ time: t, delta: dt, values: {} });
    m['look.alpha'] = alpha.value; m['look.flash'] = flash.value;
    m['look.dome'] = Number(m['look.visible'] === 1 && this.lv(this.step.dome) === 1);
    if (this.lv(this.step.active) === 1 && this.lv('fighting') === 1) {
      const step = this.clocks.step(dt, { phase: this.lv('phase'), fighting, px: f['playerX'] ?? 0, pz: f['playerZ'] ?? 0 }, this.rng);
      if (this.lv(this.step.weapon) === 1 && step.values[d.clocks.spear] === 1) this.spear(step.values);
      m['step.dt'] = step.dt;
      if (this.lv(this.step.arm) === 1 && step.dt > 0) m['step.mask'] = BIT_RIDERS;
      if (this.lv(this.step.spread) === 1 && step.dt > 0) {
        let chains = 0;
        d.clocks.landings.forEach((row, k) => { if (step.values[row.strike] === 1) chains += 2 ** k; if (step.values[row.hurt] === 1) chains += 2 ** (k + 8); });
        m['step.chains'] = chains;
      }
    }
  }
  private spear(answer: Frame): void {
    const d = this.data, m = this.m, n = (key: string): number => { const value = answer[key]; if (value === undefined) throw new Error('Missing attack decision'); return value; };
    m['spear.x'] = this.clocks.value('x'); m['spear.z'] = this.clocks.value('z');
    const x = m['spear.x'], z = m['spear.z'];
    if (n('strike') === 1) {
      const y = m['spear.y'] = this.deps.ground(x, z); this.bolt(x, z);
      if (n('hurt') === 1) this.strike('spear', x, y, z, d.tuning.spearDamage, d.lines.spear, true);
      if (n('spread') === 1) this.ignite(x, z);
    }
    if (n('stuck') === 1) this.feed(d.lines.spearStuck);
  }
  private couple(): void {
    const m = this.m, f = this.f, word = m['step.mask'] ?? 0;
    if (!bit(word, 19)) return;
    const sites = this.sites(), hp = this.lv('hp'), invuln = Number(this.lv('invuln') === 1);
    const frame = { dt: m['step.dt'] ?? 0, px: f['playerX'] ?? 0, pz: f['playerZ'] ?? 0, hp, invuln };
    const state = this.s.states.support.project({ ...frame, count: sites.length }, this.rng,
      sites.map(site => ({ x: f[`add.${String(site)}.x`] ?? 0, z: f[`add.${String(site)}.z`] ?? 0, hit: f[`add.${String(site)}.alive`] ?? 0, mode: this.s.states.riders[site]?.value('mode') ?? 0 })));
    const selected = sites[state['index'] ?? -1];
    if (selected !== undefined) {
      const ps = this.s.states.riders[selected];
      ps?.set(this.data.support.commit); ps?.set(Object.fromEntries(['x0', 'z0', 'x1', 'z1'].map(key => [key, state[key] ?? 0] as const)));
    }
    this.life.event('support', { hp: state['hp'] ?? hp, broke: this.lv('broke') });
    m['step.hp'] = hp; m['step.riders'] = sites.length;
    m['step.mask'] = BIT_RIDERS + (state['mask'] ?? 0) + (state['broke'] === 1 ? BIT_BROKE : 0) + (invuln === 1 ? BIT_INVULN : 0);
  }
  private rider(i: number): void {
    const d = this.data, m = this.m, f = this.f, word = m['step.mask'] ?? 0;
    if (!bit(word, 19) || i >= (m['step.riders'] ?? 0)) return;
    const site = this.sites()[i];
    if (site === undefined) throw new Error(`Titan law: no rider at list index ${i}`);
    if (bit(word, i)) {
      this.tell('lane', site, 'hide'); this.verb(V.retire, site, 1); this.setRider(site, false);
      this.feed(riderBreakLine(d, this.sites().length)); return;
    }
    const ps = this.s.states.riders[site], ax = f[`add.${String(site)}.x`] ?? 0, az = f[`add.${String(site)}.z`] ?? 0;
    if (ps === undefined) throw new Error('Titan law: no rider law');
    const answer = ps.project({ dt: m['step.dt'] ?? 0, px: f['playerX'] ?? 0, pz: f['playerZ'] ?? 0, hp: m['step.hp'] ?? 0, invuln: Number(bit(word, 17)), ax, az });
    const n = (key: string): number => { const value = answer[key]; if (value === undefined) throw new Error('Missing support decision'); return value; };
    for (const [slot, channel] of Object.entries(d.support.actors?.memory ?? {})) this.verb(V.addMark, site, this.brain.marks.indexOf(slot), n(channel));
    if (n('show') === 1) this.tell('lane', site, 'lane', ps.value('x0'), ps.value('z0'), ps.value('x1'), ps.value('z1'), 4.2, n('alpha')); else this.tell('lane', site, 'hide');
    if (n('hurt') === 1) this.strike('wind', ax, this.deps.ground(ax, az), az, d.tuning.chargeDamage, d.lines.charge, true);
  }
  private dome(): void {
    if (bit(this.m['step.mask'] ?? 0, 16) && this.lv('broke') !== 1) { this.setBroke(true); this.m['look.flash'] = 1; }
  }
  private chain(k: number): void {
    const d = this.data, row = d.clocks.landings[k], chains = this.m['step.chains'] ?? 0;
    if (row === undefined || this.early || !bit(chains, k)) return;
    const x = this.clocks.value(row.x), z = this.clocks.value(row.z);
    this.tell('chain', k, 'hide'); this.bolt(x, z); this.ignite(x, z);
    if (bit(chains, k + 8)) this.strike('chain', x, this.f['playerY'] ?? 0, z, d.tuning.chainDamage, d.lines.chain, false);
  }
  private tail(): void {
    if (this.early) return;
    const d = this.data, f = this.f, m = this.m, t = f['arg'] ?? 0, dt = f['dt'] ?? 0, think = m['step.think'] ?? 0;
    if (think > 0) this.life.event('tell', { t, mode: this.clocks.value('mode'), spearT: this.clocks.value('t'), chainLeft: this.clocks.value(d.clocks.left), bend: this.s.pose['bend'] ?? 0, raise: this.s.pose['raise'] ?? 0 });
    // the view slot's cells, taken into the pose here (the fight's frame slot)
    for (const key of VIEW_CELLS) this.s.pose[key] = m[`view.${key}`] ?? this.s.pose[key] ?? 0;
    const live = Number(f['flag'] === 1 && this.lv('victoryT') < 0), gate = this.s.states.gate, inputs = d.whirls.gate.inputs;
    d.whirls.gate.slots.forEach((slot, i) => {
      gate.project({ [inputs.delta]: dt, [inputs.live]: live, [inputs.ease]: d.whirls.ease, [inputs.index]: i });
      this.verb(V.mover, i, gate.value(slot.shown) === 1 ? 1 : 0, gate.value(slot.weight));
    });
    this.verb(V.moversStep, live, think);
    if (m['fire.on'] === 1 && live === 1) this.verb(V.fieldStep, 1, think);
  }

  // ---- the threshold (titan-5): the tie press and the boundary answer, `arenaTie` and `arenaBoundary` line for line ----
  /** The tie press (`seat` 1 mounted; `standing` the reward stands untaken): the life's tie decision, armed (disarmed
   *  first when it says), and its line toasted and told to a page. */
  private tie(seat: number, standing: boolean): void {
    const f = this.f, boss = f['boss'] ?? 0;
    const answer = this.life.event('tie', { engaged: Number(boss >= 2 && boss <= 4), victory: Number(boss === 5), hit: Number(standing), mounted: seat, storm: f['storm'] ?? 0 });
    if (answer['arm'] === 1) { this.life.event('tied', { amount: 1 }); this.verb(V.arm, 1, answer['disarm'] === 1 ? 1 : 0); }
    const index = answer['index'] ?? -1, line = this.data.tieLines[index];
    if (line) { this.verb(V.toast, this.lineIndex(line)); this.verb(V.view, this.brain.views.indexOf(titanTieView(this.data)), 1, index); }
  }
  private get bound(): number { return (this.m['step.think'] ?? 0) > 0 ? this.m['bound.word'] ?? 0 : -1; }
  private boundary(): void {
    const word = this.bound, m = this.m, f = this.f;
    if (word < 0) return;
    this.verb(V.prompt, m['bound.radius'] ?? 0, word % 4);
    if (bit(word, 2)) { this.life.event('tied', { amount: 0 }); this.verb(V.arm, 0, 0); }
    const px = f['playerX'] ?? 0, pz = f['playerZ'] ?? 0, x = bit(word, 5) ? m['bound.x'] ?? px : px, z = bit(word, 6) ? m['bound.z'] ?? pz : pz;
    if (x - px !== 0 || z - pz !== 0) this.verb(V.hold, x, z);
  }
  private boundaryAfter(): void {
    const word = this.bound, f = this.f, d = this.data;
    if (word < 0) return;
    if (bit(word, 3)) this.strike('wall', f['playerX'] ?? 0, f['playerY'] ?? 0, f['playerZ'] ?? 0, d.view.wallDamage, d.lines.wall, false);
    if (bit(word, 4)) { this.life.event('tied', { amount: 0 }); this.verb(V.sky); this.verb(V.record); }
  }
}

/** titan.as's bounded heading polynomial (the law's `heading`), the same arithmetic. */
function heading(y: number, x: number): number {
  const ax = Math.abs(x), ay = Math.abs(y), m = Math.max(ax, ay); if (m === 0) return 0;
  const a = Math.min(ax, ay) / m, s = a * a;
  let r = ((((.0208351 * s - .085133) * s + .180141) * s - .3302995) * s + .999866) * a;
  if (ay > ax) r = Math.PI / 2 - r; if (x < 0) r = Math.PI - r; return y < 0 ? -r : r;
}
/** HA18 step 2b (titan-11): the life's `bossPoint` answers as a lent brain's rows (Nalati's `titanPoint`): from the cairn
 *  toward the centre by the respawn's or the reward's distance, facing the body. The product test proves them equal to
 *  the law's own answers. */
export function titanLawPoints(data: ArenaScriptData): { readonly respawn: { x: number; z: number; yaw: number }; readonly reward: { x: number; z: number } } {
  const at = data.arena.anchor, c = data.arena.center, b = data.arena.body, p = data.script.fight.parameters as Readonly<Record<string, number>>;
  const point = (distance: number | undefined): { x: number; z: number; yaw: number } => {
    if (distance === undefined) throw new Error('The Titan names no point distance');
    const dx = c.x - at.x, dz = c.z - at.z, length = Math.sqrt(dx * dx + dz * dz), k = length === 0 ? 1 : length;
    const x = at.x + dx / k * distance, z = at.z + dz / k * distance;
    return { x, z, yaw: heading(-(b.x - x), -(b.z - z)) };
  };
  const reward = point(p['rewardDistance']);
  return { respawn: point(p['respawnDistance']), reward: { x: reward.x, z: reward.z } };
}
