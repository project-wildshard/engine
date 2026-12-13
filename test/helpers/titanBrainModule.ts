// oxlint-disable-next-line import/no-nodejs-modules -- the module's sources are fixture files.
import { readFileSync } from 'node:fs';
import { BRAIN_VERBS, brainChannels, brainEntries, brainFields, brainFrame, type Brain } from '@wildshard/format/encounterBrain';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import type { SimHost } from '@wildshard/engine/sim';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import { pinnedReturnProjection } from '../fixtures/sdk-built/scriptGuests';
import { brainProgramRow } from '../../src/server/engine/ai/encounterBrain';

/**
 * HOST-AUDIT HA18 (lane titan-8): the Storm Titan's law as Nalati writes it, an AssemblyScript module
 * (`fixtures/encounter-brain/titanBrain.as`, Nalati's `behaviour/titanBrain.as`) over titan's own projection sources
 * (`fixtures/encounter-brain/titan/`, Nalati's `behaviour/titan*.as`, verbatim): their generated binding is swapped for
 * `titanSub.as`, an in-module frame the law fills per sub-call, so the numbers stay Nalati's. Two generated files carry
 * what the rows fix: `titanSub.as` (the projections' names) and `titanRows.as` (the brain's memory and each projected
 * state's parameters, state slots and retention, by the brain's memory layout).
 */
const DIR = 'test/fixtures/encounter-brain';
const TITAN = ['titanCommands', 'titanClockFrame', 'titanSchedules', 'titanCombined', 'titan', 'titanRules', 'titanTrail'];
const ARGS = 'abcde';
const BINDING = './generated/nalatiTitanCombined';
const registry = (values: readonly string[]): Map<string, number> => new Map([...values].sort().map((name, index) => [name, index + 1] as const));
const ident = (name: string): string => name.replace(/\.(\w)/g, (_m, c: string) => c.toUpperCase()).replace(/[^A-Za-z0-9_]/g, '_');
const slotName = (field: string): string => `M_${field.replace(/[^A-Za-z0-9]/g, '_')}`;

/** The brain's frame names by the aliases its module's bindings carry. */
export function titanBrainNames(brain: Brain): { fields: Record<string, string>; channels: Record<string, string>; signals: Record<string, string> } {
  const memory = new Map(brain.memory.map((slot, i) => [slot.field, `m${String(i)}`] as const));
  const fields: Record<string, string> = {}, channels: Record<string, string> = {};
  for (const name of brainFields(brain)) fields[memory.get(name) ?? (name.startsWith('mark.') ? `mark${name.slice(5)}` : ident(name))] = name;
  for (const name of brainChannels(brain)) {
    const verb = /^verb\.(\d+)(?:\.(\d))?$/.exec(name);
    channels[memory.get(name) ?? (verb === null ? ident(name) : `v${verb[1] ?? ''}${verb[2] === undefined ? '' : ARGS[Number(verb[2]) - 1] ?? ''}`)] = name;
  }
  return { fields, channels, signals: Object.fromEntries(brainEntries(brain).map(name => [name, name])) };
}

/** Titan's projection sources, their binding swapped for the in-module frame. */
function titanSources(): Map<string, string> {
  return new Map(TITAN.map(name => [`behaviour/${name}.as`, readFileSync(`${DIR}/titan/${name}.as`, 'utf8').replaceAll(BINDING, './titanSub')]));
}

/** `titanSub.as`: the projections' Field, Channel and Signal names (as their sources use them) over one frame of 9 rows
 *  the law writes, its outputs with their written flags; `Read.random` draws the brain's own stream. */
export function titanSubSource(sources: ReadonlyMap<string, string>, binding: string): string {
  const used = (kind: string): string[] => [...new Set([...sources.values()].flatMap(text => [...text.matchAll(new RegExp(`\\b${kind}\\.(\\w+)`, 'g'))].map(m => m[1] ?? '')))].sort();
  const fields = used('Field'), channels = used('Channel'), signals = used('Signal');
  const en = (name: string, names: readonly string[]): string => `export enum ${name}{${names.map((n, i) => `${n}=${String(i + 1)}`).join(',')}}`;
  return [
    `import {Read as BrainRead} from '${binding}';`,
    '// HA18 (titan-8, generated): the projections\' binding inside the brain: a frame the law writes, outputs it reads.',
    en('Field', fields), en('Channel', channels), en('Signal', signals),
    `export const FIELDS:i32=${String(fields.length + 1)},CHANNELS:i32=${String(channels.length + 1)};`,
    `const FR:usize=memory.data(${String(9 * (fields.length + 1) * 8)}),OUT:usize=memory.data(${String((channels.length + 1) * 8)}),WR:usize=memory.data(${String(channels.length + 1)});`,
    'let ignX:f64=0,ignZ:f64=0,ignN:i32=0,draws:i32=0;',
    'export function ignited():i32{return ignN;}', 'export function ignitedX():f64{return ignX;}', 'export function ignitedZ():f64{return ignZ;}', 'export function drawn():i32{return draws;}',
    '@inline export function fr(actor:i32,id:i32,value:f64):void{store<f64>(FR+(<usize>(actor*FIELDS+id)<<3),value);}',
    'export function clearFrame(actors:i32):void{memory.fill(FR,0,<usize>(actors*FIELDS)<<3);memory.fill(WR,0,<usize>CHANNELS);ignN=0;}',
    '@inline export function out(id:i32):f64{return load<f64>(OUT+(<usize>id<<3));}',
    '@inline export function wrote(id:i32):bool{return load<u8>(WR+<usize>id)!=0;}',
    'export class Read{',
    '  static field(actor:i32,id:i32):f64{return load<f64>(FR+(<usize>(actor*FIELDS+id)<<3));}',
    '  static random():f64{draws++;return BrainRead.random();}}',
    'export class Do{',
    '  static channel(id:i32,value:f64):void{store<f64>(OUT+(<usize>id<<3),value);store<u8>(WR+<usize>id,1);}',
    '  static ignite(handle:i32,x:f64,z:f64):void{ignX=x;ignZ=z;ignN++;}',
    '  static dismount(handle:i32,on:bool):void{unreachable();}}',
    '',
  ].join('\n');
}

/** `titanRows.as`: the brain's memory (slot constants, its frame ids) and each projected state as straight code: `in_<g>`
 *  writes its parameters then its state into the frame, `keep_<g>(event)` retains what the call wrote, `reset_<g>` its
 *  initial state; a rider's take the base slot of its group. Events are their signal (the projections' `Signal`). */
export function titanRowsSource(data: ArenaScriptData, brain: Brain, sub: { fields: readonly string[]; channels: readonly string[] }): string {
  const at = new Map(brain.memory.map((slot, i) => [slot.field, i] as const));
  const slot = (field: string): number => { const i = at.get(field); if (i === undefined) throw new Error(`Titan memory has no ${field}`); return i; };
  const fid = (name: string): string => { if (!sub.fields.includes(name)) throw new Error(`Titan sources read no field ${name}`); return `Field.${name}`; };
  const cid = (name: string): string | undefined => sub.channels.includes(name) ? `Channel.${name}` : undefined;
  const lines: string[] = ['// HA18 (titan-8, generated from the rows): the brain\'s memory and the projected states it holds.',
    'import {Field as F,Channel as C} from \'./generated/titanBrain\';', 'import {Field,Channel,Signal,fr,out,wrote} from \'./titanSub\';'];
  lines.push(`export const MEMORY:i32=${String(brain.memory.length)};`);
  lines.push(`export const ${brain.memory.map((s, i) => `${slotName(s.field)}:i32=${String(i)}`).join(',')};`);
  lines.push(`export const MEM_F:usize=memory.data<i32>([${brain.memory.map((_s, i) => `F.m${String(i)}`).join(',')}]);`);
  lines.push(`export const MEM_C:usize=memory.data<i32>([${brain.memory.map((_s, i) => `C.m${String(i)}`).join(',')}]);`);
  lines.push(`export const MEM_I:usize=memory.data<f64>([${brain.memory.map(s => String(s.initial)).join(',')}]);`);
  lines.push(`export const VERB_C:usize=memory.data<i32>([${Array.from({ length: brain.verbs }, (_v, i) => [`C.v${String(i)}`, ...[...ARGS].map(a => `C.v${String(i)}${a}`)].join(',')).join(',')}]);`);
  lines.push(`export const ${Object.entries(BRAIN_VERBS).map(([name, id]) => `V_${name}:i32=${String(id)}`).join(',')};`);
  type Row = { initial: Readonly<Record<string, number>>; parameters?: Readonly<Record<string, number>>; retain?: Readonly<Record<string, string>>;
    retainEvents?: Readonly<Record<string, Readonly<Record<string, string>>>>; signals?: Readonly<Record<string, string>> };
  const group = (g: string, row: Row, prefix: (key: string) => string, base: boolean): void => {
    const keys = Object.keys(row.initial).sort(), m = (key: string): string => base ? `b+${String(slot(prefix(key)) - slot(prefix(keys[0] ?? '')))}` : String(slot(prefix(key)));
    const arg = base ? 'b:i32' : '';
    const params = Object.entries(row.parameters ?? {}).map(([k, v]) => `fr(0,${fid(k)},${String(v)});`).join('');
    const state = keys.filter(k => sub.fields.includes(k)).map(k => `fr(0,${fid(k)},mem(${m(k)}));`).join('');
    lines.push(`export function in_${g}(${arg}):void{${params}${state}}`);
    const retain = row.retain ?? Object.fromEntries(keys.map(k => [k, k]));
    const keep = (map: Readonly<Record<string, string>>): string => Object.entries(map).map(([ch, key]) => { const c = cid(ch); return c === undefined ? '' : `if(wrote(${c}))setMem(${m(key)},out(${c}));`; }).join('');
    const events = Object.entries(row.retainEvents ?? {}).map(([event, map]) => `if(signal==Signal.${row.signals?.[event] ?? event}){${keep(map)}}`).join('else ');
    lines.push(`export function keep_${g}(${base ? 'b:i32,' : ''}signal:i32):void{${keep(retain)}${events}}`);
    lines.push(`export function reset_${g}(${arg}):void{${keys.map(k => `setMem(${m(k)},${String(row.initial[k])});`).join('')}setMem(${base ? `b+${String(keys.length)}` : String(slot(`acc.${g}`))},0);}`);
  };
  lines.push('export const MEM_BASE:usize=memory.data(MEMORY*8),VERBS:i32='+String(brain.verbs)+';');
  lines.push('@inline export function mem(i:i32):f64{return load<f64>(MEM_BASE+(<usize>i<<3));}');
  lines.push('@inline export function setMem(i:i32,value:f64):void{store<f64>(MEM_BASE+(<usize>i<<3),value);}');
  group('life', data.script.fight, k => `life.${k}`, false);
  group('clocks', data.clocks.frame, k => `clocks.${k}`, false);
  group('support', data.support, k => `support.${k}`, false);
  group('gate', data.whirls.gate.law, k => `gate.${k}`, false);
  group('rider', { ...data.support, initial: { ...data.support.member, theta: 0 } }, k => `rider.0.${k}`, true);
  // the law's numbers and lines, from the rows (a line absent from the brain's list is -1)
  const line = (text: string): number => text.length === 0 ? -1 : brain.lines.indexOf(text);
  const d = data, num = (n: number): string => Number.isInteger(n) ? `${String(n)}.0` : String(n), f64s = (xs: readonly number[]): string => `memory.data<f64>([${xs.map(num).join(',')}])`;
  const i32s = (xs: readonly number[]): string => `memory.data<i32>([${xs.map(String).join(',')}])`;
  lines.push(`export const CX:f64=${num(d.arena.center.x)},CZ:f64=${num(d.arena.center.z)},RADIUS:f64=${num(d.place.arenaRadius)},BOLT_X:f64=${num(d.view.introBolt.x)},BOLT_Z:f64=${num(d.view.introBolt.z)};`);
  lines.push(`export const SPEAR_DAMAGE:f64=${num(d.tuning.spearDamage)},CHARGE_DAMAGE:f64=${num(d.tuning.chargeDamage)},CHAIN_DAMAGE:f64=${num(d.tuning.chainDamage)},WALL_DAMAGE:f64=${num(d.view.wallDamage)},EASE:f64=${num(d.whirls.ease)};`);
  lines.push(`export const SITES:i32=${String(d.supportSites.length)},SITE_X:usize=${f64s(d.supportSites.map(s => s.x))},SITE_Z:usize=${f64s(d.supportSites.map(s => s.z))},SITE_THETA:usize=${f64s(d.supportSites.map(s => s.theta))};`);
  lines.push(`export const SEEDS:i32=${String(d.seeds.length)},SEED_X:usize=${f64s(d.seeds.map(s => s.x))},SEED_Z:usize=${f64s(d.seeds.map(s => s.z))},PHASE_AT:usize=${f64s(d.phases.map(p => p.at))};`);
  lines.push(`export const POSE_I:usize=${f64s(Object.keys(d.pose).sort().map(k => d.pose[k as keyof typeof d.pose]))},POSE_M:i32=${String(slot(`pose.${Object.keys(d.pose).sort()[0] ?? ''}`))},POSES:i32=${String(Object.keys(d.pose).length)};`);
  lines.push(`export const L_SPEAR:i32=${String(line(d.lines.spear))},L_STUCK:i32=${String(line(d.lines.spearStuck))},L_CHARGE:i32=${String(line(d.lines.charge))},L_CHAIN:i32=${String(line(d.lines.chain))},L_WALL:i32=${String(line(d.lines.wall))};`);
  lines.push(`export const PHASE_LINE:usize=${i32s(d.phaseLines.map(line))},IMMUNE_LINE:usize=${i32s(d.immuneLines.map(line))},IMMUNES:i32=${String(d.immuneLines.length)},TIE_LINE:usize=${i32s(d.tieLines.map(line))},TIES:i32=${String(d.tieLines.length)};`);
  lines.push(`export const BREAK_LINE:usize=${i32s(d.supportSites.map((_s, i) => line(i > 0 ? d.lines.riderBreaks + d.view.remaining.replace('{count}', String(i)) : d.lines.lastRider)))};`);
  lines.push(`export const LAND_STRIKE:usize=memory.data<i32>([${d.clocks.landings.map(r => cid(r.strike) ?? '0').join(',')}]),LAND_HURT:usize=memory.data<i32>([${d.clocks.landings.map(r => cid(r.hurt) ?? '0').join(',')}]),LAND_X:usize=${i32s(d.clocks.landings.map(r => slot(`clocks.${r.x}`)))},LAND_Z:usize=${i32s(d.clocks.landings.map(r => slot(`clocks.${r.z}`)))},LANDINGS:i32=${String(d.clocks.landings.length)};`);
  lines.push(`export const CLEAR_M:usize=${i32s(Object.keys(d.clocks.clear).map(k => slot(`clocks.${k}`)))},CLEARS:i32=${String(Object.keys(d.clocks.clear).length)},CLEAR_V:usize=${f64s(Object.values(d.clocks.clear))};`);
  const gs = d.whirls.gate.slots;
  lines.push(`export const GATES:i32=${String(gs.length)},GATE_SHOWN:usize=${i32s(gs.map(s => slot(`gate.${s.shown}`)))},GATE_WEIGHT:usize=${i32s(gs.map(s => slot(`gate.${s.weight}`)))};`);
  const marks = Object.entries(d.support.actors?.memory ?? {});
  lines.push(`export const MARKS:i32=${String(marks.length)},MARK_I:usize=${i32s(marks.map(([s]) => brain.marks.indexOf(s)))},MARK_C:usize=memory.data<i32>([${marks.map(([, c]) => cid(c) ?? '0').join(',')}]);`);
  lines.push(`export const COMMIT_MODE:f64=${num(d.support.commit['mode'] ?? 0)},COMMIT_T:f64=${num(d.support.commit['t'] ?? 0)};`);
  lines.push(`export const RIDER_BASE:usize=memory.data<i32>([${data.supportSites.map((_s, i) => String(slot(`rider.${String(i)}.hit`))).join(',')}]),RIDER_STRIDE:i32=${String(slot('rider.1.hit') - slot('rider.0.hit'))};`);
  return lines.join('\n') + '\n';
}

/** The Titan's module for a brain row: lend it to a scope, then stand it on a host. */
/** The compile request of the Titan's module (its names-only row, registries, sources and options). */
export function titanBrainCompile(data: ArenaScriptData, brain: Brain) {
  const names = titanBrainNames(brain), sources = titanSources(), sub = titanSubSource(sources, './generated/titanBrain');
  const used = (kind: string): string[] => [...new Set([...sources.values()].flatMap(text => [...text.matchAll(new RegExp(`\\b${kind}\\.(\\w+)`, 'g'))].map(m => m[1] ?? '')))].sort();
  const all = new Map([...sources, ['behaviour/titanSub.as', sub], ['behaviour/titanRows.as', titanRowsSource(data, brain, { fields: used('Field'), channels: used('Channel') })],
    ['behaviour/titanBrain.as', readFileSync(`${DIR}/titanBrain.as`, 'utf8')]]);
  return [{ id: 'titanBrain', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/titanBrain.as',
    binding: { shard: true }, pages: 2, onFail: 'hold', on: ['signal'], tick: null, reads: ['field', 'random', 'groundHeight'], commands: ['channel'], ...names,
    stateVersion: 1, state: [], params: {} },
  { fields: registry(Object.values(names.fields)), signals: registry(Object.values(names.signals)), channels: registry(Object.values(names.channels)) },
  all, { asLineCeiling: 4000, outputCapacity: brainFrame(brain).outputCapacity }] as const;
}

export async function titanBrainModule(data: ArenaScriptData, brain: Brain) {
  const args = titanBrainCompile(data, brain), built = await pinnedReturnProjection(...args);
  const candidate = parseReturnProjectionV2({ ...(built.candidate as object), bytes: '' }), hash = candidate.artifact.hash, module = `blobs/wasm/${hash}.wasm`;
  const assets = new Map([[hash, built.binary]]);
  const moduleRow = { id: brain.program, module, side: 'sim', abi: 2, lane: 'project', pages: candidate.artifact.pages,
    ioBytes: candidate.artifact.ioBytes, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission } as const;
  const lend = (scope: Scope): void => { ReturnProgram.lendModules(scope, assets, [moduleRow]); };
  const row = brainProgramRow(brain, moduleRow);
  return { lend, row, hash, assets, moduleRow, sources: args[2], program: (host: SimHost): ReturnProgram => { lend(host.scope); return ReturnProgram.native(host, row); } };
}
