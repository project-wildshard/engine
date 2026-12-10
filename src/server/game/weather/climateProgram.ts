/**
 * HOST-AUDIT HA9 (G3): a climate's `program` on the server (format `weather-climate-program.ts`): the shard's own
 * decision program runs its weather's numbers while the climate keeps the chain. Its steps are called when the chain
 * enters a state (after the length draw), when a state is forced, after every step of the chain, and at the program's
 * beat; each observes the moment's numbers, the chain's state, its registers, the channels as they stand and the lead
 * player's inputs, and writes its answers to channels (the climate's channel command), registers or the state's time.
 * A step that draws draws on the chain's own stream, so the program's draws and the chain's lengths keep one order. An
 * emit raises `weather:program`. Like the chain, nothing here is in a save.
 */
import type { ClimateProgram, ClimateProgramStep, ClimateRef } from '../../../shared/game/weather/climateProgramRows';
import type { Rng } from '@wildshard/format/seededRng';
import type { SimHost } from '@wildshard/engine/sim';
import { Weather } from '@wildshard/engine/world/weather';
import { TreeGrid } from '@wildshard/engine/world/trees/placement';
import { ReturnProgram } from '../../../shared/game/population/returnProgram';

declare module '../../../client/engine/events/maps' {
  interface EventMap {
    /** HOST-AUDIT HA9: a climate program's emit: its event and fields. */
    'weather:program': { row: string; event: string; fields: Readonly<Record<string, number>> };
  }
}

/** The channels every chain carries in its numbers. */
const BUILT_IN = new Set(['overcast', 'rain', 'wet', 'wind', 'fog']);
const PROBED = 8;

/** A chain whose moments a program hears: entering a state, a forced state, and every step's numbers. */
export class ProgramWeather extends Weather {
  /** What the program does at each moment; set once its runner stands. */
  readonly heard: { enter?: () => void; force?: () => void; step?: (dt: number) => void } = {};
  /** The chain's own stream (its lengths' draws), which the program's draws share. */
  get stream(): Rng { return this.rng; }
  protected override entered(_state: string): void { this.heard.enter?.(); }
  protected override afterForce(_state: string): void { this.heard.force?.(); }
  protected override outputs(dt: number, phase: number): void { super.outputs(dt, phase); this.heard.step?.(dt); }
}

/** A host's running climate program: its chain, registers and declared channels (a proof's or a later effect's reader). */
export interface HostClimateProgram { readonly chain: ProgramWeather; readonly registers: Readonly<Record<string, number>>; readonly channels: Readonly<Record<string, number>> }
const running = new WeakMap<SimHost, HostClimateProgram>();
/** The climate program running on `host`, if one stands. */
export function hostClimateProgram(host: SimHost): HostClimateProgram | undefined { return running.get(host); }

/** Where a program's declared channels stand: the climate's own values, which it stops easing once a program writes one. */
export interface ProgramChannels { readonly values: Record<string, number>; readonly written: Set<string> }

type Triple = readonly [number, number, number];
const triples = (value: unknown, what: string): readonly Triple[] => {
  if (!Array.isArray(value) || !value.every((entry: unknown) => Array.isArray(entry) && entry.length === 3 && entry.every(Number.isFinite)))
    throw new Error(`A climate program's ${what} are [x, z, size] rows`);
  return value as readonly Triple[];
};
/** A program file: `{ program, programs?, points?, shelters? }`: the decision program, other named ones a step may call,
 *  and the server data its probes and shelter read. */
function programFile(file: unknown): { program: unknown; programs: Readonly<Record<string, unknown>>; points: readonly Triple[]; shelters?: { circles: readonly Triple[]; margin: number } } {
  if (typeof file !== 'object' || file === null || !('program' in file)) throw new Error('A climate program file holds its program');
  const { program, programs = {}, points, shelters } = file as { program: unknown; programs?: Record<string, unknown>; points?: unknown; shelters?: { circles?: unknown; margin?: unknown } };
  if (typeof programs !== 'object' || programs === null || Array.isArray(programs)) throw new Error('A climate program file\'s programs are named');
  if (shelters !== undefined && (typeof shelters.margin !== 'number' || !Number.isFinite(shelters.margin))) throw new Error('A climate program\'s shelter margin is a number');
  return { program, programs, points: points === undefined ? [] : triples(points, 'points'),
    ...shelters === undefined ? {} : { shelters: { circles: triples(shelters.circles, 'shelters'), margin: shelters.margin as number } } };
}

/** Run `program` (its decision program from `file`) over `chain` on `host`; the caller calls `beat` after each chain step. */
export function installClimateProgram(host: SimHost, row: { readonly id: string }, program: ClimateProgram, file: unknown, chain: ProgramWeather,
  channels: ProgramChannels): { readonly beat: (dt: number) => void; readonly registers: Readonly<Record<string, number>> } {
  const parts = programFile(file), main = ReturnProgram.native(host, parts.program), registers: Record<string, number> = { ...program.registers };
  const named = new Map<string, ReturnProgram>();
  for (const step of program.steps) if (step.program !== undefined && !named.has(step.program)) {
    const input = Object.hasOwn(parts.programs, step.program) ? parts.programs[step.program] : undefined;
    if (input === undefined) throw new Error(`A climate program's file has no program ${step.program}`);
    named.set(step.program, ReturnProgram.native(host, input));
  }
  const inputs: Record<string, number> = { px: 0, py: 0, pz: 0, crouched: 0, mounted: 0, sheltered: 0, count: 0, ...program.inputs };
  const grid = new TreeGrid<{ x: number; z: number; r: number; top: number; index: number }>();
  parts.points.forEach(([x, z, top], index) => { grid.add({ x, z, r: 0, top, index }); });
  const circles = parts.shelters?.circles ?? [], margin = parts.shelters?.margin ?? 0;
  const read = (ref: ClimateRef, dt: number, output: Readonly<Record<string, number>>): number => {
    if (typeof ref === 'number') return ref;
    const dot = ref.indexOf('.'), kind = dot === -1 ? ref : ref.slice(0, dot), key = ref.slice(dot + 1);
    const value = kind === 'dt' ? dt : kind === 't' || kind === 'phaseT' ? chain.phaseT : kind === 'u' ? chain.phaseT / chain.phaseLen
      : kind === 'phaseLen' ? chain.phaseLen : kind === 'state' ? Number(chain.state === key) : kind === 'register' ? registers[key]
      : kind === 'channel' ? (BUILT_IN.has(key) ? chain.n[key as 'wet'] : channels.values[key]) : kind === 'input' ? inputs[key] : output[key];
    if (value === undefined || !Number.isFinite(value)) throw new Error(`Missing climate program source: ${ref}`);
    return value;
  };
  /** The lead player's numbers, read once a moment. */
  const stand = (): void => {
    let lead;
    for (const player of host.players.values()) if (!host.parked.has(player.id)) { lead = player; break; }
    if (lead === undefined) return;
    const { x, y, z } = lead.position;
    inputs['px'] = x; inputs['py'] = y; inputs['pz'] = z;
    inputs['crouched'] = Number(lead.crouching); inputs['mounted'] = Number(lead.modes.active('ride'));
    inputs['sheltered'] = Number(circles.some(([cx, cz, r]) => (cx - x) ** 2 + (cz - z) ** 2 < (r + margin) ** 2));
  };
  const empty: Readonly<Record<string, number>> = {};
  const run = (step: ClimateProgramStep, dt: number): void => {
    if (step.when !== undefined && read(step.when, dt, empty) === 0) return;
    const observed: Record<string, number> = {}, candidates: Record<string, number>[] = [];
    for (const [field, ref] of step.observe) observed[field] = read(ref, dt, empty);
    if (step.probe !== undefined) {
      const x = read(step.probe.x, dt, empty), z = read(step.probe.z, dt, empty), r = read(step.probe.radius, dt, empty);
      for (const t of grid.nearby(x, z, r)) if ((t.x - x) ** 2 + (t.z - z) ** 2 <= r * r) candidates.push({ x: t.x, z: t.z, top: t.top, index: t.index });
      candidates.sort((a, b) => ((a['x'] ?? 0) - x) ** 2 + ((a['z'] ?? 0) - z) ** 2 - (((b['x'] ?? 0) - x) ** 2 + ((b['z'] ?? 0) - z) ** 2) || (a['index'] ?? 0) - (b['index'] ?? 0));
      candidates.length = Math.min(candidates.length, PROBED); observed['count'] = candidates.length;
    }
    const decisions = step.program === undefined ? main : named.get(step.program) ?? main;
    const output = decisions.project(step.signal, observed, step.random ? chain.stream : undefined, candidates);
    for (const [answer, target] of step.write) {
      const value = output[answer]; if (value === undefined) continue;
      if (target === 'phaseT') { chain.phaseT = value; continue; }
      const dot = target.indexOf('.'), key = target.slice(dot + 1);
      if (target.startsWith('register.')) registers[key] = value;
      else if (BUILT_IN.has(key)) chain.n[key as 'wet'] = value;
      else { channels.values[key] = value; channels.written.add(key); }
    }
    for (const emit of step.emit) {
      if (output[emit.when] === undefined) continue;
      const fields: Record<string, number> = {};
      for (const [field, ref] of emit.fields) fields[field] = read(ref, dt, output);
      host.events.emit('weather:program', { row: row.id, event: emit.event, fields });
    }
  };
  const moment = (on: ClimateProgramStep['on'], dt: number): void => { stand(); for (const step of program.steps) if (step.on === on) run(step, dt); };
  chain.heard.enter = () => { moment('enter', 0); };
  chain.heard.force = () => { moment('force', 0); };
  chain.heard.step = dt => { moment('step', dt); };
  running.set(host, { chain, registers, channels: channels.values });
  let elapsed = 0;
  return { registers, beat: dt => {
    if (dt <= 0) return;
    elapsed += dt;
    if (elapsed + 1e-9 < 1 / program.hz) return;
    const step = elapsed; elapsed = 0;
    moment('beat', step);
  } };
}
