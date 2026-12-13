// oxlint-disable-next-line import/no-nodejs-modules -- the module's source is a fixture file.
import { readFileSync } from 'node:fs';
import { BRAIN_ENTRIES, BRAIN_FIELDS, type Brain } from '@wildshard/format/encounterBrain';
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import type { SimHost } from '@wildshard/engine/sim';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import { pinnedReturnProjection } from '../fixtures/sdk-built/scriptGuests';
import { brainProgramRow } from '../../src/server/engine/ai/encounterBrain';

/**
 * HOST-AUDIT HA18 step 5: the Golden King's law as Nalati writes it, an AssemblyScript module
 * (`fixtures/encounter-brain/goldenKing.as`, the source Nalati ships as `behaviour/goldenKing.as`) compiled as the
 * brain's return projection (sharddev's real compiler, pinned under WS_FREEZE_GUESTS=1). Its frame is the brain's:
 * memory slot `i` is field and channel `m<i>`, verb `i` is channel `v<i>` with its arguments `v<i>a` to `v<i>e`, mark `i`
 * is field `mark<i>`; the arena's origin is a param (a module per arena frame).
 */
const SOURCE = readFileSync('test/fixtures/encounter-brain/goldenKing.as', 'utf8');
const ADMISSION = JSON.parse(readFileSync('test/fixtures/encounter-brain/admission-frame.json', 'utf8')) as { module: string; fields: string[]; channels: string[]; signals: string[] };
const ARGS = 'abcde';
const registry = (values: readonly string[]): Map<string, number> => new Map([...values].sort().map((name, index) => [name, index + 1] as const));

/** The program row's names for a brain: the aliases the module's bindings carry, by the brain's field and channel names. */
export function goldenKingNames(brain: Brain): { fields: Record<string, string>; channels: Record<string, string>; signals: Record<string, string> } {
  const fields: Record<string, string> = {}, channels: Record<string, string> = {};
  brain.memory.forEach((slot, i) => { fields[`m${String(i)}`] = slot.field; channels[`m${String(i)}`] = slot.field; });
  for (const name of BRAIN_FIELDS) fields[name] = name;
  brain.marks.forEach((_mark, i) => { fields[`mark${String(i)}`] = `mark.${String(i)}`; });
  for (let h = 0; h < 16; h++) { fields[`add${String(h)}Alive`] = `add.${String(h)}.alive`; fields[`add${String(h)}Hidden`] = `add.${String(h)}.hidden`; }
  for (let i = 0; i < brain.verbs; i++) {
    channels[`v${String(i)}`] = `verb.${String(i)}`;
    for (let k = 1; k <= 5; k++) channels[`v${String(i)}${ARGS[k - 1] ?? ''}`] = `verb.${String(i)}.${String(k)}`;
  }
  const signals: Record<string, string> = Object.fromEntries(Object.keys(BRAIN_ENTRIES).map(name => [name, name]));
  // a shared module's other names, each once (a name the King reads too is his)
  const share = (into: Record<string, string>, prefix: string, names: readonly string[] = []): void => {
    const have = new Set(Object.values(into)); names.filter(name => !have.has(name)).forEach((name, i) => { into[`${prefix}${String(i)}`] = name; });
  };
  share(fields, 'shareField', brain.shares?.fields); share(channels, 'shareChannel', brain.shares?.channels); share(signals, 'shareSignal', brain.shares?.signals);
  return { fields, channels, signals };
}

/**
 * HA18 (coordinator, Jake away): the eight-module cap is the per-level instance budget, so Nalati folds the King's law into
 * its admission projection. The King's brain row then shares that module's frame: its other names (Nalati's built
 * admission frame, `fixtures/encounter-brain/admission-frame.json`) and an output room of 128.
 */
export function folded(brain: Brain): Brain {
  const { fields, channels, signals } = ADMISSION;
  return { ...brain, program: ADMISSION.module, shares: { fields, channels, signals, outputCapacity: 128 } };
}

/** The King's module for a brain row and an arena origin: lend it to a scope, then stand it on a host. */
export async function goldenKingModule(brain: Brain, origin: { readonly x: number; readonly y: number; readonly z: number }) {
  const names = goldenKingNames(brain);
  const built = await pinnedReturnProjection({ id: 'goldenKing', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/goldenKing.as',
    binding: { shard: true }, pages: 1, onFail: 'hold', on: ['signal'], tick: null, reads: ['field', 'random'], commands: ['channel'], ...names,
    stateVersion: 1, state: [], params: { originX: origin.x, originY: origin.y, originZ: origin.z } },
  { fields: registry(Object.values(names.fields)), signals: registry(Object.values(names.signals)), channels: registry(Object.values(names.channels)) },
  new Map([['behaviour/goldenKing.as', SOURCE]]), { asLineCeiling: 600, outputCapacity: brain.shares?.outputCapacity ?? 128 });
  const candidate = parseReturnProjectionV2({ ...(built.candidate as object), bytes: '' }), hash = candidate.artifact.hash, module = `blobs/wasm/${hash}.wasm`;
  const assets = new Map([[hash, built.binary]]);
  // the product's `actors/return-scripts` row: the module, never its names
  const moduleRow = { id: brain.program, module, side: 'sim', abi: 2, lane: 'project', pages: candidate.artifact.pages,
    ioBytes: candidate.artifact.ioBytes, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission } as const;
  const lend = (scope: Scope): void => { ReturnProgram.lendModules(scope, assets, [moduleRow]); };
  // the engine stands the program from the brain and the module row alone (format 0.113 brainFrame)
  const row = brainProgramRow(brain, moduleRow);
  return { lend, row, moduleRow, hash, binary: built.binary, program: (host: SimHost): ReturnProgram => { lend(host.scope); return ReturnProgram.native(host, row); } };
}
