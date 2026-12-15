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
import { titanBrainNames } from './titanBrainModule';
import { WIND_MEMORY, type WindRows } from './windLawReference';

/**
 * HOST-AUDIT HA18 (lane elites): the wind elite's law as Nalati writes it, an AssemblyScript module
 * (`fixtures/encounter-brain/windBrain.as`, Nalati's `behaviour/windBrain.as`) with one generated file, `windRows.as`:
 * the brain's memory and verb slots by its frame's ids, the frame fields and entries it reads, and the rows' numbers
 * (the spec, the rock, its stand, the head, the throw). Nalati's generator (`windBrain.ts`) writes the same file over
 * its folded module's names.
 */
const DIR = 'test/fixtures/encounter-brain';
const ARGS = 'abcde';
const FRAME = ['arg', 'flag', 'dt', 'stage', 'playerX', 'playerY', 'playerZ', 'bodyX', 'bodyY', 'bodyZ', 'headX', 'headY', 'headZ',
  'hitX', 'hitY', 'hitZ', 'scale', 'floorBody', 'floorPlayer', 'windX', 'windZ'] as const;
const ENTRIES = ['begin', 'reset', 'phase', 'think', 'hit', 'update'] as const;
const registry = (values: readonly string[]): Map<string, number> => new Map([...values].sort().map((name, index) => [name, index + 1] as const));
const num = (n: number): string => Object.is(n, -0) ? '-0.0' : Number.isInteger(n) ? `${String(n)}.0` : String(n);
type Names = Readonly<Record<string, string>>;

/** `windRows.as` over a module's alias books (`names`: alias to name, as its binding carries them). */
export function windRowsSource(rows: WindRows, brain: Brain, names: { readonly fields: Names; readonly channels: Names; readonly signals: Names }, binding: string): string {
  const alias = (book: Names, kind: string): ((name: string) => string) => {
    const of = new Map(Object.entries(book).map(([a, n]) => [n, a] as const));
    return name => { const a = of.get(name); if (a === undefined) throw new Error(`Wind frame has no ${kind} ${name}`); return `${kind}.${a}`; };
  };
  const fid = alias(names.fields, 'F'), cid = alias(names.channels, 'C'), sid = alias(names.signals, 'E');
  const at = new Map(brain.memory.map((slot, i) => [slot.field, i] as const));
  const slot = (name: string): number => { const i = at.get(`w.${name}`); if (i === undefined) throw new Error(`Wind memory has no ${name}`); return i; };
  const verbChannel = (i: number, arg?: number): string => cid(arg === undefined ? `verb.${String(i)}` : `verb.${String(i)}.${String(arg)}`);
  const { spec } = rows, groups = ['cruise', 'orbit', 'pose', 'tell', 'stoop', 'ground'] as const;
  const lines = ['// HA18 (lane elites, generated from the rows): the wind brain\'s memory, verb slots, frame and numbers.',
    `import {Field as F,Channel as C,Signal as E} from '${binding}';`,
    `export const MEMORY:i32=${String(brain.memory.length)},VERBS:i32=${String(brain.verbs)};`,
    `export const MEM_F:usize=memory.data<i32>([${brain.memory.map(s => fid(s.field)).join(',')}]);`,
    `export const MEM_C:usize=memory.data<i32>([${brain.memory.map(s => cid(s.field)).join(',')}]);`,
    `export const MEM_I:usize=memory.data<f64>([${brain.memory.map(s => num(s.initial)).join(',')}]);`,
    `export const VERB_C:usize=memory.data<i32>([${Array.from({ length: brain.verbs }, (_v, i) => [verbChannel(i), ...[...ARGS].map((_a, k) => verbChannel(i, k + 1))].join(',')).join(',')}]);`,
    `export const ${Object.entries(BRAIN_VERBS).map(([name, id]) => `V_${name}:i32=${String(id)}`).join(',')};`,
    `export const ${WIND_MEMORY.map(name => `M_${name}:i32=${String(slot(name))}`).join(',')};`,
    `export const ${FRAME.map(name => `F_${name}:i32=${fid(name)}`).join(',')};`,
    `export const ${brain.marks.map((_m, i) => `F_mark${String(i)}:i32=${fid(`mark.${String(i)}`)}`).join(',')};`,
    `export const ${ENTRIES.map(name => `E_${name}:i32=${sid(name)}`).join(',')};`,
    `export const S_initialCooldown:f64=${num(spec.initialCooldown)},S_lookTurn:f64=${num(spec.lookTurn)};`,
    ...groups.map(group => `export const ${Object.entries(spec[group]).map(([name, value]) => `S_${group}_${name}:f64=${num(value)}`).join(',')};`),
    `export const ROCK_X:f64=${num(rows.rock.x)},ROCK_Z:f64=${num(rows.rock.z)},ROCK_TOP:f64=${num(rows.rock.top)},SPAWN_X:f64=${num(rows.spawn.x)},SPAWN_Z:f64=${num(rows.spawn.z)};`,
    `export const HEAD_R:f64=${num(rows.headRadius)},KNOCK_V:f64=${num(rows.knock.speed * Math.max(rows.knock.min, Math.min(rows.knock.max, 1)))},KNOCK_S:f64=${num(rows.knock.seconds)};`];
  return `${lines.join('\n')}\n`;
}

/** The compile request of the wind module (its names-only row, registries, sources and options). */
export function windLawCompile(rows: WindRows, brain: Brain) {
  const names = titanBrainNames(brain), binding = './generated/windBrain';
  const sources = new Map([['behaviour/windBrain.as', readFileSync(`${DIR}/windBrain.as`, 'utf8')], ['behaviour/windRows.as', windRowsSource(rows, brain, names, binding)]]);
  return [{ id: 'windBrain', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/windBrain.as',
    binding: { shard: true }, pages: 1, onFail: 'hold', on: ['signal'], tick: null, reads: ['field', 'random'], commands: ['channel'], ...names,
    stateVersion: 1, state: [], params: {} },
  { fields: registry(Object.values(names.fields)), signals: registry(Object.values(names.signals)), channels: registry(Object.values(names.channels)) },
  sources, { asLineCeiling: 4000, outputCapacity: brainFrame(brain).outputCapacity }] as const;
}

/** The wind module for a brain row: lend it to a scope, then stand it on a host. */
export async function windLawModule(rows: WindRows, brain: Brain) {
  const args = windLawCompile(rows, brain), built = await pinnedReturnProjection(...args);
  const candidate = parseReturnProjectionV2({ ...(built.candidate as object), bytes: '' }), hash = candidate.artifact.hash, module = `blobs/wasm/${hash}.wasm`;
  const assets = new Map([[hash, built.binary]]);
  const moduleRow = { id: brain.program, module, side: 'sim', abi: 2, lane: 'project', pages: candidate.artifact.pages,
    ioBytes: candidate.artifact.ioBytes, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission } as const;
  const lend = (scope: Scope): void => { ReturnProgram.lendModules(scope, assets, [moduleRow]); };
  const row = brainProgramRow(brain, moduleRow);
  return { lend, row, hash, assets, moduleRow, sources: args[2], program: (host: SimHost): ReturnProgram => { lend(host.scope); return ReturnProgram.native(host, row); } };
}
