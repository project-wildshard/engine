// oxlint-disable-next-line import/no-nodejs-modules -- the module's sources are fixture files.
import { readFileSync } from 'node:fs';
import { BRAIN_VERBS, brainFrame, type Brain } from '@wildshard/format/encounterBrain';
import type { EncounterPatrolRows, EncounterScheduleRows } from '@wildshard/format/encounterRows';
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import type { SimHost } from '@wildshard/engine/sim';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import { pinnedReturnProjection } from '../fixtures/sdk-built/scriptGuests';
import { brainProgramRow } from '../../src/server/engine/ai/encounterBrain';
import { titanBrainNames } from './titanBrainModule';

/**
 * HOST-AUDIT HA18 (lane nal-fights): the night patrol's law as Nalati writes it, an AssemblyScript module
 * (`fixtures/encounter-brain/timedBrain.as`, Nalati's `behaviour/timedBrain.as`) over the weather module's own patrol
 * projections (`fixtures/encounter-brain/timed/weather.as`, Nalati's `behaviour/weather.as`, verbatim): its generated
 * binding is swapped for `timedSub.as`, an in-module frame the law fills per sub-call, so the numbers stay Nalati's.
 * Two generated files carry what the rows fix: `timedSub.as` (the projections' names) and `timedRows.as` (the brain's
 * memory by its layout, the rows' numbers, the projections' signals).
 */
const DIR = 'test/fixtures/encounter-brain';
const ARGS = 'abcde';
const BINDING = './generated/nalatiWeather';
const NIGHT_PHASES = ['dawn', 'day', 'golden', 'dusk', 'night'];
const registry = (values: readonly string[]): Map<string, number> => new Map([...values].sort().map((name, index) => [name, index + 1] as const));
const num = (n: number): string => Object.is(n, -0) ? '-0.0' : Number.isInteger(n) ? `${String(n)}.0` : String(n);
const f64s = (xs: readonly number[]): string => `memory.data<f64>([${xs.map(num).join(',')}])`;
const ident = (name: string): string => name.replace(/\.(\w)/g, (_m, c: string) => c.toUpperCase()).replace(/[^A-Za-z0-9_]/g, '_');

/** The law's own source and the weather projections it calls, their binding swapped for the in-module frame. */
export function timedSources(): Map<string, string> {
  return new Map([['behaviour/weather.as', readFileSync(`${DIR}/timed/weather.as`, 'utf8').replaceAll(BINDING, './timedSub')],
    ['behaviour/timedBrain.as', readFileSync(`${DIR}/timedBrain.as`, 'utf8')]]);
}
const used = (sources: ReadonlyMap<string, string>, kind: string): string[] =>
  [...new Set([...sources.values()].flatMap(text => [...text.matchAll(new RegExp(`\\b${kind}\\.(\\w+)`, 'g'))].map(m => m[1] ?? '')))].sort();

/** `timedSub.as`: the projections' Field, Channel and Signal names (as weather.as and the law use them) over one frame of
 *  9 rows the law writes, its outputs with their written flags; random, radial and its list are the brain's own. */
export function timedSubSource(sources: ReadonlyMap<string, string>, binding: string): string {
  const fields = used(sources, 'Field'), channels = used(sources, 'Channel'), signals = used(sources, 'Signal');
  const en = (name: string, names: readonly string[]): string => `export enum ${name}{${names.map((n, i) => `${n}=${String(i + 1)}`).join(',')}}`;
  return [
    `import {Read as BrainRead,List as BrainList} from '${binding}';`,
    '// HA18 (nal-fights, generated): the weather projections\' binding inside the brain: a frame the law writes, outputs it reads.',
    en('Field', fields), en('Channel', channels), en('Signal', signals),
    'export class Params{}',
    `export const FIELDS:i32=${String(fields.length + 1)},CHANNELS:i32=${String(channels.length + 1)};`,
    `const FR:usize=memory.data(${String(9 * (fields.length + 1) * 8)}),OUT:usize=memory.data(${String((channels.length + 1) * 8)}),WR:usize=memory.data(${String(channels.length + 1)});`,
    '@inline export function fr(actor:i32,id:i32,value:f64):void{store<f64>(FR+(<usize>(actor*FIELDS+id)<<3),value);}',
    'export function clearFrame(actors:i32):void{memory.fill(FR,0,<usize>(actors*FIELDS)<<3);memory.fill(WR,0,<usize>CHANNELS);}',
    '@inline export function out(id:i32):f64{return load<f64>(OUT+(<usize>id<<3));}',
    '@inline export function wrote(id:i32):bool{return load<u8>(WR+<usize>id)!=0;}',
    'export class Read{',
    '  static field(actor:i32,id:i32):f64{return load<f64>(FR+(<usize>(actor*FIELDS+id)<<3));}',
    '  static random():f64{return BrainRead.random();}',
    '  static radial(yaw:f64,radius:f64):i32{return BrainRead.radial(yaw,radius);}',
    '  static groundHeight(x:f64,z:f64):i32{unreachable();return 0;}}',
    'export class List{static at(index:i32):f64{return BrainList.at(index);}}',
    'export class Do{',
    '  static channel(id:i32,value:f64):void{store<f64>(OUT+(<usize>id<<3),value);store<u8>(WR+<usize>id,1);}}',
    '',
  ].join('\n');
}

/** What the law is told beyond the rows: the day phases a patrol rides in and the aim projection's signal. */
export interface TimedLawOptions { readonly phases: readonly string[]; readonly aim: string }

/** `timedRows.as`: the brain's memory (slot constants, its frame ids, the lines' and riders' strides), the rows' numbers
 *  (the patrol's parameters, its member and line defaults, the motion's parameters) and the projections' signals. */
export function timedRowsSource(patrol: EncounterPatrolRows, motion: EncounterScheduleRows, brain: Brain, options: TimedLawOptions,
  sub: { fields: readonly string[]; channels: readonly string[]; signals: readonly string[] }): string {
  const actors = patrol.actors;
  if (actors === undefined) throw new Error('A timed brain needs its rider rows');
  const at = new Map(brain.memory.map((slot, i) => [slot.field, i] as const));
  const slot = (field: string): number => { const i = at.get(field); if (i === undefined) throw new Error(`Timed memory has no ${field}`); return i; };
  const sig = (name: string): string => { if (!sub.signals.includes(name)) throw new Error(`Weather answers no signal ${name}`); return `Signal.${name}`; };
  const names = titanBrainNames(brain), alias = new Map(Object.entries(names.fields).map(([a, n]) => [n, a] as const));
  const fid = (name: string): string => { const a = alias.get(name); if (a === undefined) throw new Error(`Timed frame has no ${name}`); return `F.${a}`; };
  // the riders' and lines' memory, each a block of the same names at a fixed stride
  const block = (prefix: string, count: number): { names: string[]; base: number; stride: number } => {
    const names = brain.memory.filter(s => s.field.startsWith(`${prefix}0.`)).map(s => s.field.slice(prefix.length + 2));
    const base = slot(`${prefix}0.${names[0] ?? ''}`), stride = count > 1 ? slot(`${prefix}1.${names[0] ?? ''}`) - base : names.length;
    for (let k = 0; k < count; k++) names.forEach((name, o) => { if (slot(`${prefix}${String(k)}.${name}`) !== base + k * stride + o) throw new Error(`Timed memory ${prefix}${String(k)}.${name} is out of its block`); });
    if (stride !== names.length) throw new Error(`Timed memory ${prefix} blocks are not packed`);
    return { names, base, stride };
  };
  const riders = brain.track ?? 0, lineCount = new Set(brain.memory.filter(s => /^g\d+\./u.test(s.field)).map(s => s.field.split('.')[0])).size;
  const rider = block('r', riders), line = block('g', lineCount);
  const lines: string[] = ['// HA18 (nal-fights, generated from the rows): the brain\'s memory and the patrol\'s numbers.',
    'import {Field as F,Channel as C} from \'./generated/timedBrain\';', 'import {Field,Channel,Signal,fr} from \'./timedSub\';'];
  lines.push(`export const MEMORY:i32=${String(brain.memory.length)},VERBS:i32=${String(brain.verbs)},OUT_CAP:i32=${String(brainFrame(brain).outputCapacity)};`);
  lines.push(`export const MEM_F:usize=memory.data<i32>([${brain.memory.map((_s, i) => `F.m${String(i)}`).join(',')}]);`);
  lines.push(`export const MEM_C:usize=memory.data<i32>([${brain.memory.map((_s, i) => `C.m${String(i)}`).join(',')}]);`);
  lines.push(`export const MEM_I:usize=${f64s(brain.memory.map(s => s.initial))};`);
  lines.push(`export const VERB_C:usize=memory.data<i32>([${Array.from({ length: brain.verbs }, (_v, i) => [`C.v${String(i)}`, ...[...ARGS].map(a => `C.v${String(i)}${a}`)].join(',')).join(',')}]);`);
  lines.push(`export const ${Object.entries(BRAIN_VERBS).map(([name, id]) => `V_${name}:i32=${String(id)}`).join(',')};`);
  lines.push('export const MEM_BASE:usize=memory.data(MEMORY*8);');
  lines.push('@inline export function mem(i:i32):f64{return load<f64>(MEM_BASE+(<usize>i<<3));}');
  lines.push('@inline export function setMem(i:i32,value:f64):void{store<f64>(MEM_BASE+(<usize>i<<3),value);}');
  lines.push(`export const M_c_respawn:i32=${String(slot('c.respawn'))},M_c_phase:i32=${String(slot('c.phase'))},M_kills:i32=${String(slot('kills'))},M_c_elapsed:i32=${String(slot('c.elapsed'))},M_hold:i32=${String(slot('hold'))};`);
  lines.push(`export const ${['x', 'z', 'vx', 'vz', 'first'].map(n => `M_m_${n}:i32=${String(slot(`m.${n}`))}`).join(',')};`);
  lines.push(`export const RIDERS:i32=${String(riders)},R_BASE:i32=${String(rider.base)},R_STRIDE:i32=${String(rider.stride)},${rider.names.map((n, o) => `R_${n}:i32=${String(o)}`).join(',')};`);
  lines.push(`export const LINES:i32=${String(lineCount)},G_BASE:i32=${String(line.base)},G_STRIDE:i32=${String(line.stride)},${line.names.map((n, o) => `G_${n}:i32=${String(o)}`).join(',')};`);
  lines.push(`export const COUNT:i32=${String(actors.count)};`);
  const mask = options.phases.reduce((m, phase) => { const i = NIGHT_PHASES.indexOf(phase); if (i < 0) throw new Error(`No day phase ${phase}`); return m | (1 << i); }, 0);
  lines.push(`export const NIGHT_MASK:i32=${String(mask)};`);
  // a rider stood: the rows' member, then any of its names a retry wrote
  lines.push(`export const MEMBER_I:usize=${f64s(rider.names.map(n => patrol.member[n] ?? 0))};`);
  lines.push(`export const RIDER_CH:usize=memory.data<i32>([${rider.names.map(n => sub.channels.includes(n) ? `Channel.${n}` : '0').join(',')}]);`);
  lines.push(`export const ${line.names.filter(n => n !== 'on' && n !== 'seq').map(n => `GROUP_${n}:f64=${num(patrol.group[n] ?? 0)}`).join(',')};`);
  const params = (values: Readonly<Record<string, number>>): string => Object.entries(values).filter(([k]) => sub.fields.includes(k)).map(([k, v]) => `fr(0,Field.${k},${num(v)});`).join('');
  lines.push(`export function in_params():void{${params(patrol.parameters)}}`);
  lines.push(`export function in_motion():void{${params(motion.parameters)}}`);
  const adds = (what: string): string => `memory.data<i32>([${Array.from({ length: riders }, (_v, k) => fid(`add.${String(k)}.${what}`)).join(',')}])`;
  lines.push(`export const ADD_ALIVE:usize=${adds('alive')},ADD_HIDDEN:usize=${adds('hidden')},ADD_X:usize=${adds('x')},ADD_Z:usize=${adds('z')};`);
  const steering = Object.values(actors.steering).map(channel => { const o = rider.names.indexOf(channel); if (o < 0) throw new Error(`Riders keep no ${channel}`); return o; });
  lines.push(`export const STEERS:i32=${String(steering.length)},STEER_R:usize=memory.data<i32>([${steering.join(',')}]);`);
  const s = patrol.signals;
  lines.push(`export const SIG_cycle:i32=${sig(s.cycle)},SIG_empty:i32=${sig(s.empty)},SIG_dissolve:i32=${sig(s.dissolve)},SIG_member:i32=${sig(s.member)},SIG_fire:i32=${sig(s.fire)};`);
  lines.push(`export const SIG_retry:i32=${sig(s.retry)},SIG_start:i32=${sig(s.start)},SIG_slot:i32=${sig(s.slot)},SIG_group:i32=${sig(s.group)},SIG_target:i32=${sig(s.target)};`);
  lines.push(`export const SIG_motion:i32=${sig(motion.signal)},SIG_aim:i32=${sig(options.aim)};`);
  return lines.join('\n') + '\n';
}

/** The compile request of the patrol's module (its names-only row, registries, sources and options). */
export function timedLawCompile(patrol: EncounterPatrolRows, motion: EncounterScheduleRows, brain: Brain, options: TimedLawOptions) {
  const names = titanBrainNames(brain), sources = timedSources(), binding = './generated/timedBrain';
  const sub = timedSubSource(sources, binding);
  const all = new Map([...sources, ['behaviour/timedSub.as', sub],
    ['behaviour/timedRows.as', timedRowsSource(patrol, motion, brain, options, { fields: used(sources, 'Field'), channels: used(sources, 'Channel'), signals: used(sources, 'Signal') })]]);
  return [{ id: 'timedBrain', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/timedBrain.as',
    binding: { shard: true }, pages: 2, onFail: 'hold', on: ['signal'], tick: null, reads: ['field', 'random', 'radial'], commands: ['channel'], ...names,
    stateVersion: 1, state: [], params: {} },
  { fields: registry(Object.values(names.fields)), signals: registry(Object.values(names.signals)), channels: registry(Object.values(names.channels)) },
  all, { asLineCeiling: 4000, outputCapacity: brainFrame(brain).outputCapacity }] as const;
}

/** The patrol's module for a brain row: lend it to a scope, then stand it on a host. */
export async function timedLawModule(patrol: EncounterPatrolRows, motion: EncounterScheduleRows, brain: Brain, options: TimedLawOptions) {
  const args = timedLawCompile(patrol, motion, brain, options), built = await pinnedReturnProjection(...args);
  const candidate = parseReturnProjectionV2({ ...(built.candidate as object), bytes: '' }), hash = candidate.artifact.hash, module = `blobs/wasm/${hash}.wasm`;
  const assets = new Map([[hash, built.binary]]);
  const moduleRow = { id: brain.program, module, side: 'sim', abi: 2, lane: 'project', pages: candidate.artifact.pages,
    ioBytes: candidate.artifact.ioBytes, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission } as const;
  const lend = (scope: Scope): void => { ReturnProgram.lendModules(scope, assets, [moduleRow]); };
  const row = brainProgramRow(brain, moduleRow);
  return { lend, row, hash, assets, moduleRow, sources: args[2], program: (host: SimHost): ReturnProgram => { lend(host.scope); return ReturnProgram.native(host, row); } };
}
