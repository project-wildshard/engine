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
import { HERD_MEMORY } from '../../src/server/game/elites/eliteHerdBrain';
import { titanBrainNames } from './titanBrainModule';

/**
 * HOST-AUDIT HA18 (lane elites-4): argymaq's law as Nalati writes it, an AssemblyScript module
 * (`fixtures/encounter-brain/argymaqBrain.as`, Nalati's `behaviour/argymaqBrain.as`) with one generated file,
 * `argymaqRows.as`: the brain's memory and verb slots by its frame's ids, and the frame fields and entry it reads.
 * Nalati's generator writes the same file over its folded module's names.
 */
const DIR = 'test/fixtures/encounter-brain';
const ARGS = 'abcde';
const FRAME = ['arg', 'flag', 'dt', 'playerX', 'playerY', 'playerZ', 'bodyX', 'bodyY', 'bodyZ'] as const;
const ENTRIES = ['update'] as const;
const registry = (values: readonly string[]): Map<string, number> => new Map([...values].sort().map((name, index) => [name, index + 1] as const));
const num = (n: number): string => Object.is(n, -0) ? '-0.0' : Number.isInteger(n) ? `${String(n)}.0` : String(n);
type Names = Readonly<Record<string, string>>;

/** `argymaqRows.as` over a module's alias books (`names`: alias to name, as its binding carries them). */
export function herdRowsSource(brain: Brain, names: { readonly fields: Names; readonly channels: Names; readonly signals: Names }, binding: string): string {
  const alias = (book: Names, kind: string): ((name: string) => string) => {
    const of = new Map(Object.entries(book).map(([a, n]) => [n, a] as const));
    return name => { const a = of.get(name); if (a === undefined) throw new Error(`Herd frame has no ${kind} ${name}`); return `${kind}.${a}`; };
  };
  const fid = alias(names.fields, 'F'), cid = alias(names.channels, 'C'), sid = alias(names.signals, 'E');
  const at = new Map(brain.memory.map((slot, i) => [slot.field, i] as const));
  const slot = (name: string): number => { const i = at.get(`g.${name}`); if (i === undefined) throw new Error(`Herd memory has no ${name}`); return i; };
  const verbChannel = (i: number, arg?: number): string => cid(arg === undefined ? `verb.${String(i)}` : `verb.${String(i)}.${String(arg)}`);
  const lines = ['// HA18 (lane elites-4, generated from the row): the herd brain\'s memory, verb slots and frame.',
    `import {Field as F,Channel as C,Signal as E} from '${binding}';`,
    `export const MEMORY:i32=${String(brain.memory.length)},VERBS:i32=${String(brain.verbs)};`,
    `export const MEM_F:usize=memory.data<i32>([${brain.memory.map(s => fid(s.field)).join(',')}]);`,
    `export const MEM_C:usize=memory.data<i32>([${brain.memory.map(s => cid(s.field)).join(',')}]);`,
    `export const MEM_I:usize=memory.data<f64>([${brain.memory.map(s => num(s.initial)).join(',')}]);`,
    `export const VERB_C:usize=memory.data<i32>([${Array.from({ length: brain.verbs }, (_unused, i) => [verbChannel(i), ...[...ARGS].map((_arg, k) => verbChannel(i, k + 1))].join(',')).join(',')}]);`,
    `export const ${Object.entries(BRAIN_VERBS).map(([name, id]) => `V_${name}:i32=${String(id)}`).join(',')};`,
    `export const ${HERD_MEMORY.map(name => `M_${name}:i32=${String(slot(name))}`).join(',')};`,
    `export const ${FRAME.map(name => `F_${name.replace('.', '')}:i32=${fid(name)}`).join(',')};`,
    `export const ${ENTRIES.map(name => `E_${name}:i32=${sid(name)}`).join(',')};`];
  return `${lines.join('\n')}\n`;
}

/** The compile request of the herd module (its names-only row, registries, sources and options). */
export function herdLawCompile(brain: Brain) {
  const names = titanBrainNames(brain), binding = './generated/argymaqBrain';
  const sources = new Map([['behaviour/argymaqBrain.as', readFileSync(`${DIR}/argymaqBrain.as`, 'utf8')], ['behaviour/argymaqRows.as', herdRowsSource(brain, names, binding)]]);
  return [{ id: 'argymaqBrain', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/argymaqBrain.as',
    binding: { shard: true }, pages: 1, onFail: 'hold', on: ['signal'], tick: null, reads: ['field', 'random', 'groundHeight'], commands: ['channel'], ...names,
    stateVersion: 1, state: [], params: {} },
  { fields: registry(Object.values(names.fields)), signals: registry(Object.values(names.signals)), channels: registry(Object.values(names.channels)) },
  sources, { asLineCeiling: 4000, outputCapacity: brainFrame(brain).outputCapacity }] as const;
}

/** The herd module for a brain row: lend it to a scope, then stand it on a host. */
export async function herdLawModule(brain: Brain) {
  const args = herdLawCompile(brain), built = await pinnedReturnProjection(...args);
  const candidate = parseReturnProjectionV2({ ...(built.candidate as object), bytes: '' }), hash = candidate.artifact.hash, module = `blobs/wasm/${hash}.wasm`;
  const assets = new Map([[hash, built.binary]]);
  const moduleRow = { id: brain.program, module, side: 'sim', abi: 2, lane: 'project', pages: candidate.artifact.pages,
    ioBytes: candidate.artifact.ioBytes, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission } as const;
  const lend = (scope: Scope): void => { ReturnProgram.lendModules(scope, assets, [moduleRow]); };
  const row = brainProgramRow(brain, moduleRow);
  return { lend, row, hash, assets, moduleRow, sources: args[2], program: (host: SimHost): ReturnProgram => { lend(host.scope); return ReturnProgram.native(host, row); } };
}
