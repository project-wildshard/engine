import type { Rng } from '@wildshard/format/seededRng';
import { BRAIN_VERBS as V, type Brain } from '@wildshard/format/encounterBrain';
import type { EncounterPatrolRows, EncounterScheduleRows } from '@wildshard/format/encounterRows';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';

/**
 * HOST-AUDIT HA18 (lane nal-fights): the night patrol's law (the old PatrolLaw and the host's ordered effects
 * in patrolNative.ts, both deleted by final-sweep) as a bodiless encounter brain, in TypeScript: the reference an AS law is held against. It calls the
 * same projections in the same order with the same stream; every number the old law kept lives in the brain's memory,
 * so a save is the lane's memory. Riders are adds (`variants`: rider, captain), steered by `addMark` into the memory
 * their directed brains read; arrows are `loose` verbs, aimed by the `shot` entry; the tear is a `seatView`.
 */

/** Rider and line slots the law keeps (a line is three; a new one can stand while the last one's riders still fade). */
export const TIMED_RIDERS = 6;
export const TIMED_LINES = 3;
const RIDER = ['on', 'seq', 'group', 'slot', 'variant', 'dead', 'dying', 'fade', 'fadeTarget', 'quiet', 'fireT', 'steer', 'tx', 'tz', 'v', 'turn', 'fx'] as const;
const LINE = ['on', 'seq', 'dir', 'mode', 's', 't', 'theta'] as const;
const CYCLE = ['respawn', 'phase', 'kills', 'elapsed'] as const;
const MOTION = ['x', 'z', 'vx', 'vz', 'first'] as const;
/** The rider law's own state, as the old law's ProjectedState held it. */
export const RIDER_LAW = ['dead', 'dying', 'fade', 'fadeTarget', 'quiet', 'fireT'] as const;
/** HA18 (lane nal-fights-2): ten verbs a call (`again` carries the rest), so the brain folds into Nalati's weather module. */
const VERBS_PER_ROUND = 10;
const NIGHT_PHASES = ['dawn', 'day', 'golden', 'dusk', 'night'] as const;
const FX_RETIRE = 1, FX_SHOOT = 2;

/**
 * HA18 (lane nal-fights-2): the columns the host never reads ride one word a rider and one a line, so the brain folds
 * into the weather module's frame. Each packed name is `mul` × its code, the code below `size`; a signed name's -1 is
 * the top code. A rider's word carries on, quiet, fx, group, slot, variant, steer and seq; a line's on, mode, dir and
 * seq. `kills`, `r<k>.dead` and `r<k>.dying` (the host's) stay columns of their own.
 */
export interface Packed { readonly mul: number; readonly size: number; readonly signed?: true }
export const RIDER_PACKED: Readonly<Record<string, Packed>> = { on: { mul: 1, size: 2 }, quiet: { mul: 2, size: 2 }, fx: { mul: 4, size: 4 },
  group: { mul: 16, size: 4, signed: true }, slot: { mul: 64, size: 8 }, variant: { mul: 512, size: 8 }, steer: { mul: 4096, size: 4, signed: true },
  seq: { mul: 16384, size: Infinity } };
export const LINE_PACKED: Readonly<Record<string, Packed>> = { on: { mul: 1, size: 2 }, mode: { mul: 2, size: 2 }, dir: { mul: 4, size: 4, signed: true },
  seq: { mul: 16, size: Infinity } };
const RIDER_MEMORY = ['w', ...RIDER.filter(name => !(name in RIDER_PACKED))];
const LINE_MEMORY = ['w', ...LINE.filter(name => !(name in LINE_PACKED))];
/** A packed name's value out of its word. */
export function unpack(word: number, at: Packed): number {
  const code = at.size === Infinity ? Math.floor(word / at.mul) : Math.floor(word / at.mul) % at.size;
  return at.signed === true && code === at.size - 1 ? -1 : code;
}
/** The word with a packed name's value in it (a whole number within its code). */
export function pack(word: number, at: Packed, value: number): number {
  const code = at.signed === true && value === -1 ? at.size - 1 : value;
  if (!Number.isInteger(code) || code < 0 || code >= at.size || (at.signed === true && code === at.size - 1 && value !== -1)) throw new Error(`Timed law packs no ${value}`);
  return word + (code - (at.size === Infinity ? Math.floor(word / at.mul) : Math.floor(word / at.mul) % at.size)) * at.mul;
}
/** A memory key's packed place: its word's key and the name's code, or none for a column of its own. */
function packedAt(key: string): { readonly word: string; readonly at: Packed } | undefined {
  const m = /^([rg])(\d+)\.(\w+)$/u.exec(key);
  if (m === null) return undefined;
  const at = (m[1] === 'r' ? RIDER_PACKED : LINE_PACKED)[m[3] ?? ''];
  return at === undefined ? undefined : { word: `${m[1] ?? ''}${m[2] ?? ''}.w`, at };
}

/** The cycle's memory: `kills` by its plain name (the host reads the night's kills there), the rest under `c.`. */
export const cycleKey = (name: (typeof CYCLE)[number]): string => name === 'kills' ? 'kills' : `c.${name}`;
export const riderKey = (k: number, name: (typeof RIDER)[number]): string => `r${k}.${name}`;
export const lineKey = (g: number, name: (typeof LINE)[number]): string => `g${g}.${name}`;

/** The brain row the law runs under: no body, the two variants, the arrows, the day clock, its memory. */
export function timedBrain(patrol: EncounterPatrolRows, motion: EncounterScheduleRows, rows: string): Brain {
  const actors = patrol.actors;
  if (actors === undefined) throw new Error('A timed brain needs its rider rows');
  const memory = [
    ...CYCLE.map(name => ({ field: cycleKey(name), initial: name === 'respawn' || name === 'phase' ? -1 : 0 })),
    ...MOTION.map(name => ({ field: `m.${name}`, initial: motion.initial[name] ?? 0 })),
    { field: 'hold', initial: 0 },
    ...Array.from({ length: TIMED_LINES }, (_, g) => LINE_MEMORY.map(name => ({ field: `g${g}.${name}`, initial: 0 }))).flat(),
    ...Array.from({ length: TIMED_RIDERS }, (_, k) => RIDER_MEMORY.map(name => ({ field: `r${k}.${name}`, initial: 0 }))).flat(),
  ];
  return { program: 'nalati.patrol', think: 0.1, verbs: VERBS_PER_ROUND, memory, marks: [actors.player.x, actors.player.z, ...Object.keys(actors.steering)],
    views: ['shot', 'tear'], lines: [], strikes: [], presence: true, day: true, body: { kind: 'none' }, variants: [actors.variant, actors.leader],
    arrows: { rows }, track: TIMED_RIDERS, slots: TIMED_RIDERS };
}

/** The projections the law orders (Nalati's weather module), as a ProjectedState called them. */
export interface TimedProjections { readonly project: (signal: string, input: Readonly<Record<string, number>>, random?: Rng) => Readonly<Record<string, number>> }

/**
 * The reference law. `phases`: the day phases a patrol rides in (`phases.patrol`); `aim`: the aim projection's signal.
 * The `presence` entry steps the law at stage 0 and writes its verbs, `again` while they run past one call.
 */
export function timedReference(patrol: EncounterPatrolRows, motion: EncounterScheduleRows, program: TimedProjections,
  options: { readonly phases: readonly string[]; readonly aim: string }): BrainProgram {
  const actors = patrol.actors;
  if (actors === undefined) throw new Error('A timed brain needs its rider rows');
  const signals = patrol.signals, params = patrol.parameters, steering = Object.entries(actors.steering), count = actors.count;
  const nightIndex = new Set(options.phases.map(phase => NIGHT_PHASES.indexOf(phase as (typeof NIGHT_PHASES)[number])));
  return {
    prepare: (signal, observations, random) => {
      const mem = new Map<string, number>();
      const column = (key: string): number => mem.get(key) ?? observations[key] ?? 0;
      const get = (key: string): number => { const packed = packedAt(key); return packed === undefined ? column(key) : unpack(column(packed.word), packed.at); };
      const set = (key: string, value: number): void => {
        if (!Number.isFinite(value)) throw new Error(`Timed law wrote ${key} ${value}`);
        const packed = packedAt(key);
        if (packed === undefined) mem.set(key, value); else mem.set(packed.word, pack(column(packed.word), packed.at, value));
      };
      const verbs: number[][] = [];
      if (signal === 'shot') {
        const out = program.project(options.aim, { x: get('hitX'), y: get('hitY'), z: get('hitZ'), px: get('playerX'), py: get('playerY'), pz: get('playerZ'),
          vx: get('m.vx'), vz: get('m.vz') }, random);
        verbs.push([V.aim, out['dx'] ?? 0, out['dy'] ?? 0, out['dz'] ?? 0]);
        return { values: emit(mem, verbs), accept: () => undefined };
      }
      if (signal === 'ask') {
        ask(get, set, random, verbs);
        return { values: emit(mem, verbs), accept: () => undefined };
      }
      if (signal !== 'presence') return { values: {}, accept: () => undefined };
      const stage = get('stage');
      if (stage === 0) step(get, set, random);
      const list = ordered(get);
      const from = stage * (VERBS_PER_ROUND - 1), part = list.slice(from, from + VERBS_PER_ROUND - 1);
      if (list.length > from + VERBS_PER_ROUND - 1) part.push([V.again, stage + 1]);
      verbs.push(...part);
      return { values: emit(mem, verbs), accept: () => undefined };
    },
  };

  /** The riders on, in the old law's order (spawn order). */
  function riders(get: (key: string) => number): number[] {
    return Array.from({ length: TIMED_RIDERS }, (_, k) => k).filter(k => get(riderKey(k, 'on')) === 1).sort((a, b) => get(riderKey(a, 'seq')) - get(riderKey(b, 'seq')));
  }
  function lines(get: (key: string) => number): number[] {
    return Array.from({ length: TIMED_LINES }, (_, g) => g).filter(g => get(lineKey(g, 'on')) === 1).sort((a, b) => get(lineKey(a, 'seq')) - get(lineKey(b, 'seq')));
  }

  /** One step of the old law, then the host's ordered effects as flags (`fx`) for the verbs to say. */
  function step(get: (key: string) => number, set: (key: string, value: number) => void, random: Rng | undefined): void {
    const all = Array.from({ length: TIMED_RIDERS }, (_, k) => k);
    // last step's spawns and effects were said: clear them (a retired rider's slot is free from now)
    for (const k of all) { set(riderKey(k, 'fx'), 0); if (get(riderKey(k, 'steer')) === -1) set(riderKey(k, 'steer'), 0); }
    const px = get('playerX'), py = get('playerY'), pz = get('playerZ'), dt = get('dt');
    const night = nightIndex.has(get('dayPhase')) ? 1 : 0, hold = get('hold');
    const tick = { hold, night, px, py, pz };
    const law = (k: number): Record<string, number> => Object.fromEntries(RIDER_LAW.map(name => [name, get(riderKey(k, name))]));
    const setLaw = (k: number, out: Readonly<Record<string, number>>): void => { for (const name of RIDER_LAW) { const value = out[name]; if (value !== undefined) set(riderKey(k, name), value); } };
    const living = (): number => riders(get).filter(k => get(riderKey(k, 'dead')) !== 1).length;
    const ax = (k: number): number => get(`add.${k}.x`), az = (k: number): number => get(`add.${k}.z`);
    // the cycle's step: at most one each 100 ms (ProjectedState.step)
    const elapsed = get(cycleKey('elapsed')) + dt;
    let stepDt = 0, values: Readonly<Record<string, number>> = {};
    if (elapsed + 1e-9 < 0.1) set(cycleKey('elapsed'), elapsed);
    else {
      const cycle = { respawn: get(cycleKey('respawn')), phase: get(cycleKey('phase')), kills: get('kills') };
      values = program.project(signals.cycle, { ...cycle, ...tick, living: living(), dt: elapsed }, random);
      for (const name of ['respawn', 'phase', 'kills'] as const) { const value = values[name]; if (value !== undefined) set(cycleKey(name), value); }
      set(cycleKey('elapsed'), 0); stepDt = elapsed;
    }
    if (stepDt > 0) {
      if (values['dissolve'] === 1) for (const k of riders(get)) setLaw(k, program.project(signals.dissolve, law(k)));
      for (const g of lines(get)) {
        const members = riders(get).filter(k => get(riderKey(k, 'group')) === g), lead = members.find(k => get(riderKey(k, 'dead')) !== 1);
        if (lead === undefined) continue;
        const state = (): Record<string, number> => Object.fromEntries((['dir', 'mode', 's', 't', 'theta'] as const).map(name => [name, get(lineKey(g, name))]));
        const out = program.project(signals.group, { ...params, ...state(), ...tick, dt: stepDt, ax: ax(lead), az: az(lead) });
        for (const name of ['dir', 'mode', 's', 't', 'theta'] as const) { const value = out[name]; if (value !== undefined) set(lineKey(g, name), value); }
        for (const k of members) {
          if (get(riderKey(k, 'dead')) === 1) continue;
          const target = program.project(signals.target, { ...params, ...state(), ...tick, slot: get(riderKey(k, 'slot')), ax: ax(k), az: az(k) });
          set(riderKey(k, 'tx'), target['x'] ?? ax(k)); set(riderKey(k, 'tz'), target['z'] ?? az(k));
          set(riderKey(k, 'v'), target['speed'] ?? 0); set(riderKey(k, 'turn'), target['turn'] ?? 0); set(riderKey(k, 'steer'), 1);
        }
      }
      let killed = 0;
      for (const k of riders(get)) {
        const result = program.project(signals.member, { ...law(k), dt: stepDt, alive: get(`add.${k}.alive`) });
        setLaw(k, result);
        if (result['killed'] === 1) killed++;
        const g = get(riderKey(k, 'group')), engaged = g < 0 || get(lineKey(g, 'mode')) === 1 ? 1 : 0;
        const fire = program.project(signals.fire, { ...law(k), dt: stepDt, hidden: get(`add.${k}.hidden`), distance: Math.hypot(px - ax(k), pz - az(k)), engaged });
        setLaw(k, fire);
        if (fire['shoot'] === 1) setLaw(k, program.project(signals.retry, { ...law(k), first: 0 }, random));
        set(riderKey(k, 'fx'), result['retire'] === 1 ? FX_RETIRE : fire['shoot'] === 1 ? FX_SHOOT : 0);
      }
      const gone = (g: number): boolean => riders(get).filter(k => get(riderKey(k, 'group')) === g).every(k => get(riderKey(k, 'dead')) === 1 || get(`add.${k}.hidden`) === 1);
      const empty = lines(get).some(gone) ? 1 : 0;
      const after = program.project(signals.empty, { respawn: get(cycleKey('respawn')), phase: get(cycleKey('phase')), kills: get('kills'), ...tick, living: living(), killed, empty });
      for (const name of ['respawn', 'phase', 'kills'] as const) { const value = after[name]; if (value !== undefined) set(cycleKey(name), value); }
      for (const g of [...lines(get)].reverse()) if (gone(g)) set(lineKey(g, 'on'), 0);
      const m = program.project(motion.signal, { ...motion.parameters, x: get('m.x'), z: get('m.z'), vx: get('m.vx'), vz: get('m.vz'), first: get('m.first'), dt: stepDt, px, pz });
      for (const name of MOTION) { const value = m[name]; if (value !== undefined) set(`m.${name}`, value); }
      // a rider retiring this step leaves the roster now (its verb comes after the new line's, as the old host's did)
      for (const k of all) if (get(riderKey(k, 'fx')) === FX_RETIRE) set(riderKey(k, 'on'), 0);
    }
    if (values['spawn'] === 1) line(get, set, random, px, pz);
  }

  /** A new line: its start, its slots' places, each rider stood with its first retry (the old `spawnLine`). */
  function line(get: (key: string) => number, set: (key: string, value: number) => void, random: Rng | undefined, px: number, pz: number,
    size = count, captain = false): number[] {
    const free = Array.from({ length: TIMED_LINES }, (_, g) => g).find(g => get(lineKey(g, 'on')) === 0
      && !Array.from({ length: TIMED_RIDERS }, (_, k) => k).some(k => get(riderKey(k, 'on')) === 1 && get(riderKey(k, 'group')) === g));
    if (free === undefined) throw new Error('Timed law ran out of lines');
    const start = program.project(signals.start, { ...params, at: -1, px, pz }, random);
    const group: Record<string, number> = { ...patrol.group, ...start };
    for (const name of ['dir', 'mode', 's', 't', 'theta'] as const) set(lineKey(free, name), group[name] ?? 0);
    set(lineKey(free, 'on'), 1);
    set(lineKey(free, 'seq'), Math.max(0, ...Array.from({ length: TIMED_LINES }, (_, g) => get(lineKey(g, 'seq')))) + 1);
    let seq = Math.max(0, ...Array.from({ length: TIMED_RIDERS }, (_, k) => get(riderKey(k, 'seq'))));
    const stood: number[] = [];
    for (let slot = 0; slot < size; slot++) {
      const k = Array.from({ length: TIMED_RIDERS }, (_, at) => at).find(at => get(riderKey(at, 'on')) === 0 && get(riderKey(at, 'fx')) !== FX_RETIRE);
      if (k === undefined) throw new Error('Timed law ran out of rider slots');
      const retry = program.project(signals.retry, { first: 1 }, random);
      const values: Record<string, number> = { ...patrol.member, quiet: 0, ...retry, on: 1, seq: ++seq, group: free, slot, steer: 0, tx: 0, tz: 0, v: 0, turn: 0, fx: 0,
        variant: slot === 0 && captain ? 1 : 0 };
      for (const name of RIDER) set(riderKey(k, name), values[name] ?? 0);
      // stood this step: said by an `add`, flagged by `steer` -1 until then
      set(riderKey(k, 'steer'), -1);
      stood.push(k);
    }
    return stood;
  }

  /** The host's asks (other fights borrow riders): one rider alone, a line, or a rider dissolved. */
  function ask(get: (key: string) => number, set: (key: string, value: number) => void, random: Rng | undefined, verbs: number[][]): void {
    const kind = get('arg'), flag = get('flag');
    // an ask comes between steps: the last step's retired riders are gone, their slots free
    for (let k = 0; k < TIMED_RIDERS; k++) if (get(riderKey(k, 'fx')) === FX_RETIRE) set(riderKey(k, 'fx'), 0);
    if (kind === 1) {
      const k = Array.from({ length: TIMED_RIDERS }, (_, at) => at).find(at => get(riderKey(at, 'on')) === 0);
      if (k === undefined) throw new Error('Timed law ran out of rider slots');
      const quiet = (flag & 8) !== 0 ? 1 : 0, variant = flag & 7;
      const retry = program.project(signals.retry, { first: 1 }, random);
      const seq = Math.max(0, ...Array.from({ length: TIMED_RIDERS }, (_, at) => get(riderKey(at, 'seq')))) + 1;
      const values: Record<string, number> = { ...patrol.member, quiet, ...retry, on: 1, seq, group: -1, slot: 0, steer: 0, tx: 0, tz: 0, v: 0, turn: 0, fx: 0, variant };
      for (const name of RIDER) set(riderKey(k, name), values[name] ?? 0);
      verbs.push([V.add, variant, get('hitX'), get('hitZ'), get('hitY'), quiet]);
    } else if (kind === 2) {
      const stood = line(get, set, random, get('playerX'), get('playerZ'), flag > 0 ? flag : count, get('hitY') === 1);
      for (const k of stood) {
        const g = get(riderKey(k, 'group')), place = program.project(signals.slot, { ...params, ...Object.fromEntries((['dir', 'mode', 's', 't', 'theta'] as const).map(name => [name, get(lineKey(g, name))])), slot: get(riderKey(k, 'slot')) });
        verbs.push([V.add, get(riderKey(k, 'variant')), place['x'] ?? 0, place['z'] ?? 0, place['yaw'] ?? 0]);
        set(riderKey(k, 'steer'), 0);
      }
    } else if (kind === 3) {
      if (get(riderKey(flag, 'on')) === 1) setLaw(flag, program.project(signals.dissolve, Object.fromEntries(RIDER_LAW.map(name => [name, get(riderKey(flag, name))]))));
    } else throw new Error(`Timed law was asked ${kind}`);
    function setLaw(k: number, out: Readonly<Record<string, number>>): void { for (const name of RIDER_LAW) { const value = out[name]; if (value !== undefined) set(riderKey(k, name), value); } }
  }

  /** The step's verbs, in the old host's order: every rider's memory, the new line's riders, then the effects in reverse. */
  function ordered(get: (key: string) => number): number[][] {
    const out: number[][] = [], on = riders(get), fresh = on.filter(k => get(riderKey(k, 'steer')) === -1);
    const old = on.filter(k => get(riderKey(k, 'steer')) !== -1);
    // the retired this step still hold their slot until their verb (the old law retired after the new line stood)
    const retiring = Array.from({ length: TIMED_RIDERS }, (_, k) => k).filter(k => get(riderKey(k, 'fx')) === FX_RETIRE);
    const order = [...old, ...retiring].sort((a, b) => get(riderKey(a, 'seq')) - get(riderKey(b, 'seq')));
    for (const k of order) {
      out.push([V.addMark, k, 0, get('playerX')], [V.addMark, k, 1, get('playerZ')]);
      if (get(riderKey(k, 'group')) >= 0 && get(riderKey(k, 'steer')) === 1) steering.forEach(([, channel], i) => { out.push([V.addMark, k, 2 + i, get(riderKey(k, channel as 'tx'))]); });
    }
    for (const k of fresh) {
      const g = get(riderKey(k, 'group')), place = program.project(signals.slot, { ...params, ...Object.fromEntries((['dir', 'mode', 's', 't', 'theta'] as const).map(name => [name, get(lineKey(g, name))])), slot: get(riderKey(k, 'slot')) });
      out.push([V.add, get(riderKey(k, 'variant')), place['x'] ?? 0, place['z'] ?? 0, place['yaw'] ?? 0]);
    }
    for (const k of [...order, ...fresh].reverse()) {
      const fx = get(riderKey(k, 'fx'));
      if (fx === FX_RETIRE) { out.push([V.retire, k]); continue; }
      if (get(riderKey(k, 'dying')) > 0) out.push([V.seatView, 1, k]);
      if (get(riderKey(k, 'dead')) === 1 || get(`add.${k}.hidden`) === 1) continue;
      if (fx === FX_SHOOT) out.push([V.loose, k]);
    }
    return out;
  }
}

/** Memory by name, then verbs as channels. */
function emit(mem: ReadonlyMap<string, number>, verbs: readonly (readonly number[])[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(mem);
  verbs.forEach(([verb = 0, ...args], i) => { out[`verb.${i}`] = verb; args.forEach((value, k) => { out[`verb.${i}.${k + 1}`] = value; }); });
  return out;
}

/** A rider's value by name from a brain's memory columns (`column`: a column by key), a packed name out of its word. */
export function riderValue(column: (key: string) => number | undefined, k: number, name: string): number | undefined {
  const at = RIDER_PACKED[name], word = column(`r${k}.w`);
  return at === undefined ? column(`r${k}.${name}`) : word === undefined ? undefined : unpack(word, at);
}
