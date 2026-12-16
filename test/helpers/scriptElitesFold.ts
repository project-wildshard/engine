// oxlint-disable-next-line import/no-nodejs-modules -- the module's source is a fixture file.
import { readFileSync } from 'node:fs';
import { BRAIN_VERBS, brainChannels, brainEntries, brainFields, brainFrame, type Brain } from '@wildshard/format/encounterBrain';
import { scriptIdentifier } from '@wildshard/format/decisionScripts';
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import type { SimHost } from '@wildshard/engine/sim';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import { brainProgramRow, type BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import { pinnedReturnProjection } from '../fixtures/sdk-built/scriptGuests';
import { pineEliteParams, type EliteLaw } from './scriptEliteWorld';
import { BLACKPAW_ROWS, BULL_ROWS, GHOST_ROWS, IRONHIDE_ROWS, lawBrain, type LawRows } from './scriptEliteLaws';

/**
 * HOST-AUDIT HA18 (lane pine-elites-3): Pine Hollow's four elite laws folded into one module, `pine.elites`, as Pine
 * writes it (`fixtures/encounter-brain/scriptElitesFold.as`, Pine's `behaviour/pineElites.as`), with one generated file,
 * `pineElitesRows.as`: each law's memory (frame field, channel, initial) by the module's ids, the verb channels, the
 * frame's fields and entries, and each law's numbers (its guest's params). Each law's brain shares the module (`shares`:
 * the other laws' names), so one module instance answers all four fights. Pine's generator writes the same file.
 */
const DIR = 'test/fixtures/encounter-brain';
export const PINE_ELITES_PROGRAM = 'pine.elites';
/** The four laws: the elite, its rows, and the guest's params the module reads (by name, `<PREFIX>_<param>`). */
export const PINE_ELITE_LAWS: readonly { readonly id: string; readonly rows: LawRows; readonly params: readonly string[] }[] = [
  { id: 'blackpaw', rows: BLACKPAW_ROWS, params: ['mouthX', 'mouthZ', 'burstX', 'burstZ'] },
  { id: 'ironhide', rows: IRONHIDE_ROWS, params: ['lairX', 'lairZ', 'lairRadius', 'awareRadius'] },
  { id: 'ghost-stag', rows: GHOST_ROWS, params: ['lairX', 'lairZ', 'lairRadius', 'awareRadius', 'bound', 'leashRadius'] },
  { id: 'imperial-bull', rows: BULL_ROWS, params: ['lairX', 'lairZ', 'lairRadius', 'awareRadius', 'main', 'rival0', 'bound'] },
];
/** The frame fields the module reads (`F_<name>`, `script.` dropped). */
const FRAME = ['arg', 'flag', 'dt', 'alive', 'hidden', 'bodyX', 'bodyZ', 'playerX', 'playerZ', 'attackPhase', 'addsAlive', 'script.strikeTime', 'script.seed',
  'script.lastHit', 'script.targetYaw', 'script.self', 'script.target', 'script.distance', 'script.clock', 'script.call', 'script.callYaw', 'script.dusk',
  'script.night'] as const;
const ENTRIES = ['begin', 'act', 'update'] as const;
const ARGS = 5;
const num = (n: number): string => Object.is(n, -0) ? '-0.0' : Number.isInteger(n) ? `${String(n)}.0` : String(n);
/** A name's alias in the module's books: its binding identifier (`bp.mode` is `bpMode`, `verb.0.1` is `verb01`). */
const alias = (name: string): string => scriptIdentifier(name);
const sorted = (names: Iterable<string>): string[] => [...new Set(names)].sort();
type Kind = 'fields' | 'channels' | 'signals';
const own = (brain: Brain, kind: Kind): string[] => kind === 'fields' ? brainFields(brain) : kind === 'channels' ? brainChannels(brain) : brainEntries(brain);

/** Each law's brain alone (the rows' own, on the folded program). */
export function pineEliteBrainsAlone(): Brain[] { return PINE_ELITE_LAWS.map(law => lawBrain(law.rows, PINE_ELITES_PROGRAM)); }
/** The module's names (every law's), and each law's brain sharing the module. */
export function pineElitesShared(): { readonly names: Readonly<Record<Kind, readonly string[]>>; readonly brains: readonly Brain[] } {
  const alone = pineEliteBrainsAlone(), kinds: readonly Kind[] = ['fields', 'channels', 'signals'];
  const names = Object.fromEntries(kinds.map(kind => [kind, sorted(alone.flatMap(brain => own(brain, kind)))])) as Record<Kind, string[]>;
  const outputCapacity = Math.max(...alone.map(brain => brainFrame(brain).outputCapacity));
  const brains = alone.map(brain => {
    const beyond = (kind: Kind): string[] => names[kind].filter(name => !own(brain, kind).includes(name));
    return { ...brain, shares: { fields: beyond('fields'), channels: beyond('channels'), signals: beyond('signals'), outputCapacity } };
  });
  return { names, brains };
}

/** `pineElitesRows.as` over the module's names, from the brains and each elite's params. */
export function pineElitesRowsSource(params: (id: string) => Readonly<Record<string, number>>, binding: string): string {
  const { names } = pineElitesShared(), fid = (name: string): string => { if (!names.fields.includes(name)) throw new Error(`No field ${name}`); return `F.${alias(name)}`; };
  const cid = (name: string): string => { if (!names.channels.includes(name)) throw new Error(`No channel ${name}`); return `C.${alias(name)}`; };
  const slots = PINE_ELITE_LAWS.flatMap(law => law.rows.slots.map(slot => ({ field: `${law.rows.prefix}.${slot.name}`, initial: slot.initial })));
  const at = PINE_ELITE_LAWS.reduce<number[]>((list, law) => [...list, (list.at(-1) ?? 0) + law.rows.slots.length], [0]);
  const verbs = Math.max(...PINE_ELITE_LAWS.map(law => law.rows.verbs));
  const verbChannels = Array.from({ length: verbs }, (_unused, i) => [`verb.${String(i)}`, ...Array.from({ length: ARGS }, (_arg, k) => `verb.${String(i)}.${String(k + 1)}`)]).flat();
  const numbers = PINE_ELITE_LAWS.flatMap(law => law.params.map(key => {
    const value = params(law.id)[key]; if (value === undefined) throw new Error(`Pine elite ${law.id} has no param ${key}`);
    return `${law.rows.prefix.toUpperCase()}_${key}:f64=${num(value)}`;
  }));
  const lines = ['// HA18 (lane pine-elites-3, generated from the brain rows): the pine.elites module\'s memory, verbs, frame and numbers.',
    `import {Field as F,Channel as C,Signal as E} from '${binding}';`,
    `export const LAWS:i32=${String(PINE_ELITE_LAWS.length)},VERBS:i32=${String(verbs)};`,
    `export const LAW_AT:usize=memory.data<i32>([${at.join(',')}]);`,
    `export const MEM_F:usize=memory.data<i32>([${slots.map(s => fid(s.field)).join(',')}]);`,
    `export const MEM_C:usize=memory.data<i32>([${slots.map(s => cid(s.field)).join(',')}]);`,
    `export const MEM_I:usize=memory.data<f64>([${slots.map(s => num(s.initial)).join(',')}]);`,
    `export const VERB_C:usize=memory.data<i32>([${verbChannels.map(cid).join(',')}]);`,
    `export const ${Object.entries(BRAIN_VERBS).map(([name, id]) => `V_${name}:i32=${String(id)}`).join(',')};`,
    `export const ${FRAME.map(name => `F_${name.replace('script.', '')}:i32=${fid(name)}`).join(',')};`,
    `export const ${ENTRIES.map(name => `E_${name}:i32=E.${alias(name)}`).join(',')};`,
    `export const ${numbers.join(',')};`];
  return `${lines.join('\n')}\n`;
}

/** The compile request of the module (its names-only row, registries, sources and options). */
export function pineElitesCompile(params: (id: string) => Readonly<Record<string, number>>) {
  const { names, brains } = pineElitesShared(), binding = './generated/pineElites';
  const book = (list: readonly string[]): Record<string, string> => Object.fromEntries(list.map(name => [alias(name), name]));
  const registry = (list: readonly string[]): Map<string, number> => new Map(list.map((name, index) => [name, index + 1] as const));
  const sources = new Map([['behaviour/pineElites.as', readFileSync(`${DIR}/scriptElitesFold.as`, 'utf8')], ['behaviour/pineElitesRows.as', pineElitesRowsSource(params, binding)]]);
  const outputCapacity = brains[0]?.shares?.outputCapacity ?? 0;
  return [{ id: 'pineElites', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/pineElites.as',
    binding: { shard: true }, pages: 1, onFail: 'hold', on: ['signal'], tick: null, reads: ['field', 'random', 'groundHeight'], commands: ['channel'],
    fields: book(names.fields), channels: book(names.channels), signals: book(names.signals), stateVersion: 1, state: [], params: {} },
  { fields: registry(names.fields), signals: registry(names.signals), channels: registry(names.channels) },
  sources, { asLineCeiling: 4000, outputCapacity }] as const;
}

/** The module for the elites' params: each law's shared brain, and its program on a host (one instance per host). */
export async function pineElitesModule(params: (id: string) => Readonly<Record<string, number>>) {
  const args = pineElitesCompile(params), built = await pinnedReturnProjection(...args), { brains } = pineElitesShared();
  const candidate = parseReturnProjectionV2({ ...(built.candidate as object), bytes: '' }), hash = candidate.artifact.hash, module = `blobs/wasm/${hash}.wasm`;
  const assets = new Map([[hash, built.binary]]);
  const moduleRow = { id: PINE_ELITES_PROGRAM, module, side: 'sim', abi: 2, lane: 'project', pages: candidate.artifact.pages,
    ioBytes: candidate.artifact.ioBytes, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission } as const;
  const scopes = new WeakMap<SimHost, Scope>();
  const brain = (id: string): Brain => {
    const at = PINE_ELITE_LAWS.findIndex(law => law.id === id), row = brains[at];
    if (row === undefined) throw new Error(`No Pine elite law ${id}`);
    return row;
  };
  /** The law's program on `host`: the module lent to a scope of its own under the host's, joined by every law. */
  const program = (id: string, host: SimHost): BrainProgram => {
    const scope = scopes.get(host) ?? host.scope.child('pine-elites-law');
    if (!scopes.has(host)) { ReturnProgram.lendModules(scope, assets, [moduleRow]); scopes.set(host, scope); }
    return ReturnProgram.framed({ scope, groundHeightAt: (x: number, z: number) => host.groundHeightAt(x, z) } as unknown as SimHost, brainProgramRow(brain(id), moduleRow));
  };
  return { hash, assets, moduleRow, sources: args[2], brain, program, bytes: built.binary };
}

let pinned: ReturnType<typeof pineElitesModule> | undefined;
/** The elite `id`'s law as the folded module over the pinned Pine's params, lent as a room's brain. */
export async function pineElitesLaw(id: string): Promise<EliteLaw> {
  pinned ??= pineEliteParams().then(pineElitesModule);
  const module = await pinned, law = PINE_ELITE_LAWS.find(row => row.id === id);
  if (law === undefined) throw new Error(`No Pine elite law ${id}`);
  return { rows: law.rows, brain: module.brain, program: (_params, host) => module.program(id, host) };
}
