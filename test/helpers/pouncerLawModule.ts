// oxlint-disable-next-line import/no-nodejs-modules -- the module's source is a fixture file.
import { readFileSync } from 'node:fs';
import { BRAIN_VERBS, brainFrame, type Brain } from '@wildshard/format/encounterBrain';
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import type { SimHost } from '@wildshard/engine/sim';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import { pinnedReturnProjection } from '../fixtures/sdk-built/scriptGuests';
import { brainProgramRow } from '../../src/server/engine/ai/encounterBrain';
import { POUNCER_MEMORY } from '../../src/server/game/elites/eliteBrain';
import { titanBrainNames } from './titanBrainModule';
import type { PouncerRows } from './pouncerLawReference';

/**
 * HOST-AUDIT HA18 (lane elites-2): Aqbars' law as Nalati writes it, an AssemblyScript module
 * (`fixtures/encounter-brain/aqbarsBrain.as`, Nalati's `behaviour/aqbarsBrain.as`) with one generated file,
 * `aqbarsRows.as`: the brain's memory and verb slots by its frame's ids, the frame fields and entries it reads, and the
 * rows' numbers (the spec, the lair, the ledges, the head, the throw). Nalati's generator writes the same file over its
 * folded module's names.
 */
const DIR = 'test/fixtures/encounter-brain';
const ARGS = 'abcde';
const FRAME = ['arg', 'flag', 'dt', 'stage', 'present', 'playerX', 'playerY', 'playerZ', 'bodyX', 'bodyY', 'bodyZ', 'headX', 'headY', 'headZ',
  'hitX', 'hitY', 'hitZ', 'scale', 'floorBody', 'floorPlayer', 'attackPhase'] as const;
const ENTRIES = ['begin', 'reset', 'phase', 'think', 'act', 'hit', 'update'] as const;
const registry = (values: readonly string[]): Map<string, number> => new Map([...values].sort().map((name, index) => [name, index + 1] as const));
const num = (n: number): string => Object.is(n, -0) ? '-0.0' : Number.isInteger(n) ? `${String(n)}.0` : String(n);
type Names = Readonly<Record<string, string>>;

/** `aqbarsRows.as` over a module's alias books (`names`: alias to name, as its binding carries them). */
export function pouncerRowsSource(rows: PouncerRows, brain: Brain, names: { readonly fields: Names; readonly channels: Names; readonly signals: Names }, binding: string): string {
  const alias = (book: Names, kind: string): ((name: string) => string) => {
    const of = new Map(Object.entries(book).map(([a, n]) => [n, a] as const));
    return name => { const a = of.get(name); if (a === undefined) throw new Error(`Pouncer frame has no ${kind} ${name}`); return `${kind}.${a}`; };
  };
  const fid = alias(names.fields, 'F'), cid = alias(names.channels, 'C'), sid = alias(names.signals, 'E');
  const at = new Map(brain.memory.map((slot, i) => [slot.field, i] as const));
  const slot = (name: string): number => { const i = at.get(`p.${name}`); if (i === undefined) throw new Error(`Pouncer memory has no ${name}`); return i; };
  const verbChannel = (i: number, arg?: number): string => cid(arg === undefined ? `verb.${String(i)}` : `verb.${String(i)}.${String(arg)}`);
  const { spec } = rows, ledges = rows.ledges.slice(0, 6);
  const scalars = Object.entries(spec).filter((entry): entry is [string, number] => typeof entry[1] === 'number');
  const groups = Object.entries(spec).filter(([name, value]) => name !== 'fields' && typeof value === 'object') as [string, Record<string, number>][];
  const lines = ['// HA18 (lane elites-2, generated from the rows): the pouncer brain\'s memory, verb slots, frame and numbers.',
    `import {Field as F,Channel as C,Signal as E} from '${binding}';`,
    `export const MEMORY:i32=${String(brain.memory.length)},VERBS:i32=${String(brain.verbs)};`,
    `export const MEM_F:usize=memory.data<i32>([${brain.memory.map(s => fid(s.field)).join(',')}]);`,
    `export const MEM_C:usize=memory.data<i32>([${brain.memory.map(s => cid(s.field)).join(',')}]);`,
    `export const MEM_I:usize=memory.data<f64>([${brain.memory.map(s => num(s.initial)).join(',')}]);`,
    `export const VERB_C:usize=memory.data<i32>([${Array.from({ length: brain.verbs }, (_unused, i) => [verbChannel(i), ...[...ARGS].map((_arg, k) => verbChannel(i, k + 1))].join(',')).join(',')}]);`,
    `export const ${Object.entries(BRAIN_VERBS).map(([name, id]) => `V_${name}:i32=${String(id)}`).join(',')};`,
    `export const ${POUNCER_MEMORY.map(name => `M_${name}:i32=${String(slot(name))}`).join(',')};`,
    `export const ${FRAME.map(name => `F_${name}:i32=${fid(name)}`).join(',')};`,
    `export const ${ENTRIES.map(name => `E_${name}:i32=${sid(name)}`).join(',')};`,
    `export const ${scalars.map(([name, value]) => `S_${name}:f64=${num(value)}`).join(',')};`,
    ...groups.map(([group, values]) => `export const ${Object.entries(values).map(([name, value]) => `S_${group}_${name}:f64=${num(value)}`).join(',')};`),
    `export const LEDGE_N:i32=${String(ledges.length)};`,
    `export const LEDGES:usize=memory.data<f64>([${(ledges.length === 0 ? ['0'] : ledges.flatMap(l => [l.x, l.y, l.z, l.r]).map(num)).join(',')}]);`,
    `export const LAIR_X:f64=${num(rows.lair.x)},LAIR_Z:f64=${num(rows.lair.z)},AWARE_R:f64=${num(rows.awareRadius)},AGGRO:f64=${num(rows.aggro)};`,
    `export const HEAD_R:f64=${num(rows.headRadius)},KNOCK_V:f64=${num(rows.knock.speed * Math.max(rows.knock.min, Math.min(rows.knock.max, 1)))},KNOCK_S:f64=${num(rows.knock.seconds)};`];
  return `${lines.join('\n')}\n`;
}

/** The compile request of the pouncer module (its names-only row, registries, sources and options). */
export function pouncerLawCompile(rows: PouncerRows, brain: Brain) {
  const names = titanBrainNames(brain), binding = './generated/aqbarsBrain';
  const sources = new Map([['behaviour/aqbarsBrain.as', readFileSync(`${DIR}/aqbarsBrain.as`, 'utf8')], ['behaviour/aqbarsRows.as', pouncerRowsSource(rows, brain, names, binding)]]);
  return [{ id: 'aqbarsBrain', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/aqbarsBrain.as',
    binding: { shard: true }, pages: 1, onFail: 'hold', on: ['signal'], tick: null, reads: ['field', 'groundHeight'], commands: ['channel'], ...names,
    stateVersion: 1, state: [], params: {} },
  { fields: registry(Object.values(names.fields)), signals: registry(Object.values(names.signals)), channels: registry(Object.values(names.channels)) },
  sources, { asLineCeiling: 4000, outputCapacity: brainFrame(brain).outputCapacity }] as const;
}

/** The pouncer module for a brain row: lend it to a scope, then stand it on a host. */
export async function pouncerLawModule(rows: PouncerRows, brain: Brain) {
  const args = pouncerLawCompile(rows, brain), built = await pinnedReturnProjection(...args);
  const candidate = parseReturnProjectionV2({ ...(built.candidate as object), bytes: '' }), hash = candidate.artifact.hash, module = `blobs/wasm/${hash}.wasm`;
  const assets = new Map([[hash, built.binary]]);
  const moduleRow = { id: brain.program, module, side: 'sim', abi: 2, lane: 'project', pages: candidate.artifact.pages,
    ioBytes: candidate.artifact.ioBytes, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission } as const;
  const lend = (scope: Scope): void => { ReturnProgram.lendModules(scope, assets, [moduleRow]); };
  const row = brainProgramRow(brain, moduleRow);
  return { lend, row, hash, assets, moduleRow, sources: args[2], program: (host: SimHost): ReturnProgram => { lend(host.scope); return ReturnProgram.native(host, row); } };
}
