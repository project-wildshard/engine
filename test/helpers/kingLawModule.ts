// oxlint-disable-next-line import/no-nodejs-modules -- the module's source is a fixture file.
import { readFileSync } from 'node:fs';
import { brainFrame, type Brain } from '@wildshard/format/encounterBrain';
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import type { SimHost } from '@wildshard/engine/sim';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { StrikeSpec } from '../../src/shared/engine/ai/strikes';
import { pinnedReturnProjection } from '../fixtures/sdk-built/scriptGuests';
import { brainProgramRow } from '../../src/server/engine/ai/encounterBrain';
import { kingLawNames, kingLawRowsSource, type KingLane, type KingLawInputs } from './kingLawRows';

/**
 * HOST-AUDIT HA18 (lane pine-boss-2): the Antler King's ground law as Pine writes it, the AssemblyScript module
 * `fixtures/encounter-brain/kingLaw.as` (Pine's `behaviour/kingLaw.as`, verbatim) over `kingLawRows.as` generated from
 * the rows, compiled by the pinned sdk as Pine's build compiles it.
 */
const registry = (values: readonly string[]): Map<string, number> => new Map([...values].sort().map((name, index) => [name, index + 1] as const));

/** A lane strike's numbers as the law reads them. */
export function kingLane(spec: StrikeSpec): KingLane {
  const lane = spec.shape.kind === 'lane' ? spec.shape : undefined;
  return { lead: spec.motion?.track === 'lead' || lane === undefined, length: lane?.length ?? 0, width: lane?.width ?? 0, overshoot: spec.motion?.overshoot ?? 0,
    speed: spec.motion?.speed ?? 0, delay: spec.motion?.delay ?? 0, skid: spec.motion?.skid ?? spec.recover, active: spec.active, cooldown: spec.cooldown,
    cools: spec.cooldown > 0 && spec.independentCooldown !== true };
}

/** The compile request: the names-only row, its registries, the two sources and the options. */
export function kingLawCompile(inputs: KingLawInputs, brain: Brain) {
  const names = kingLawNames(brain);
  const sources = new Map([['behaviour/kingLaw.as', readFileSync('test/fixtures/encounter-brain/kingLaw.as', 'utf8')], ['behaviour/kingLawRows.as', kingLawRowsSource(inputs, brain)]]);
  return [{ id: 'kingLaw', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/kingLaw.as',
    binding: { shard: true }, pages: 2, onFail: 'hold', on: ['signal'], tick: null, reads: ['field', 'random', 'groundHeight'], commands: ['channel'], ...names,
    stateVersion: 1, state: [], params: {} },
  { fields: registry(Object.values(names.fields)), signals: registry(Object.values(names.signals)), channels: registry(Object.values(names.channels)) },
  sources, { asLineCeiling: 2130, outputCapacity: brainFrame(brain).outputCapacity }] as const;
}

/** The King's module for a brain row: its program on a host, the module lent to the host's scope first out of `assets`
 *  (the asset map the world was stood with: a scope lends one map; the module's bytes are added to it). */
export async function kingLawModule(inputs: KingLawInputs, brain: Brain, assets: Map<string, Uint8Array>) {
  const built = await pinnedReturnProjection(...kingLawCompile(inputs, brain));
  const candidate = parseReturnProjectionV2({ ...(built.candidate as object), bytes: '' }), hash = candidate.artifact.hash;
  assets.set(hash, built.binary);
  const moduleRow = { id: brain.program, module: `blobs/wasm/${hash}.wasm`, side: 'sim', abi: 2, lane: 'project', pages: candidate.artifact.pages,
    ioBytes: candidate.artifact.ioBytes, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission } as const;
  const row = brainProgramRow(brain, moduleRow);
  return { hash, moduleRow, program: (host: SimHost): ReturnProgram => { ReturnProgram.lendModules(host.scope, assets, [moduleRow]); return ReturnProgram.framed(host, row); } };
}
