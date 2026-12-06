// WASM-HOST H20, H21: one v2 spawn script on a real sim host, its guest a frozen sim program whose state slots are named.
import { readFileSync } from 'node:fs';
import * as v from 'valibot';
import { createSimHost, type SimHost } from '../../src/server/engine/sim';
import { installNativeSpawnScript, type SpawnScript } from '../../src/server/game/population/spawnScript';
import { installPopulationRoster } from '../../src/server/game/population/roster';
import { loadRapier } from '../../src/shared/engine/physics/rapier';
import { sha256 } from '../../src/shared/game/plugin/moduleHash';
import { readSpeciesPrograms, SpeciesSchema } from '@wildshard/format/speciesPrograms';
import { parseSpawnScript } from '@wildshard/format/spawnScripts';
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2';
import { layoutV2 } from '@wildshard/format/scriptWireV2';
import { sdkBuiltJson } from './sdk-built/snapshots';
import { frozenLegacyGuest, frozenSimGuest } from './sdk-built/scriptGuests';
import { SIM_LEVEL } from './sim-level/level';
import { flatPopulationEnvironment } from './population-environment';

const capacities = [...new Map([[1, 1], [2, 6], [3, 6], [5, 1], [6, 1], [7, 8], [8, 16], [9, 32], [10, 32], [21, 1], [22, 1]])].map(([kind, capacity]) => ({ kind, capacity }));
/** The fixed-memory layout every spawnV2Cell program is frozen for: 8 player rows, 16 edges, six state slots. */
export const SPAWN_V2_LAYOUT: ReturnType<typeof layoutV2> = layoutV2(2048, 1, new Map(capacities.map(row => [row.kind, row.capacity])));

async function scriptRows(program: string, step: string, names: readonly string[]) {
  const old = await frozenLegacyGuest(`export function ws_abi():i32{return 1;}export function ws_io():i32{return 16384;}
export function ws_init(lo:i32,hi:i32):void{}export function ws_handle():i32{return 0;}`, { abi: 1 });
  const modern = await frozenSimGuest(program, { io: 2048, ioBytes: SPAWN_V2_LAYOUT.bytes });
  return parseSpawnScript({ step, roster: 'fixture.roster', seed: 3, maximum: 1, controlState: 'sidestep', bytes: btoa(String.fromCodePoint(...old)),
    slots: [{ id: 'first', handle: 1, authority: 'observe' }], species: [{ id: 'boar', kind: 'boar', variant: 'boar' }],
    sites: [{ id: 'first', slot: 'first', point: [3, 4], face: 'player' }], spawns: [{ id: 'first', species: 'boar', site: 'first' }],
    fields: [], flags: [], cues: [], channels: [], moves: [], script: { id: step, abi: '1.0', side: 'sim', module: `blobs/wasm/${sha256(old)}.wasm`, source: `behaviour/${step}.as`, binding: { shard: true }, pages: 1, onFail: 'hold', tick: 10, on: ['tick'], reads: [], commands: [], stateVersion: 1,
      state: names.map(name => ({ name, type: 'f64' as const, default: 0, scope: 'binding' as const, min: -1e9, max: 1e9 })), params: {}, actors: { first: 'first' }, channels: {} },
    v2: { version: 1, artifact: { abi: 2, minor: SCRIPT_V2_REVISIONS.minor, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission, hash: sha256(modern), lane: 'sim', pages: 1, ioBytes: SPAWN_V2_LAYOUT.bytes },
      bytes: btoa(String.fromCodePoint(...modern)), io: 2048, capacities, divisor: 6, fuel: 100000, initFuel: 10000, self: 'first', columns: [] } });
}

export interface SpawnV2Cell<N extends string> { readonly host: SimHost; readonly runners: readonly SpawnScript[]; readonly state: (runner?: number) => Record<N, number> }
/** A sim host with one boar per step, each adopted by its own v2 spawn script running `program`. */
export async function spawnV2Cell<N extends string>(program: string, names: readonly N[], steps: readonly string[] = ['seats']): Promise<SpawnV2Cell<N>> {
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const host = createSimHost({ ...SIM_LEVEL, quests: [], entities: [] }, { rapier }), sample = SIM_LEVEL.entities[0];
  if (sample === undefined) throw new Error('Missing native recipe');
  flatPopulationEnvironment(host);
  const population = readSpeciesPrograms({ page: [], native: [v.parse(SpeciesSchema, sdkBuiltJson('query-boar.json'))], hunt: { limit: 32, player: 'host', fight: {}, bands: { states: [] }, hit: { namespace: 'fixture', tags: [] } } });
  const roster = installPopulationRoster(host, { population, nav: null, spawnY: 0, bake: { actors: [], parked: [{ ...sample, kind: 'boar', variant: 'boar' }], herds: [] } }, {
    version: 1, environment: 'fixture.habitat', step: 'fixture.roster', seed: 13, bodyCount: 0, limit: 32, scripted: 'sidestep', encounter: 'test', poseKinds: [], spawn: { x: 0, z: 0 }, fauna: [], identities: [], ordinary: {}, reserves: [], homes: [] });
  const runners: SpawnScript[] = [];
  for (const step of steps) {
    const boar = roster.spawn('boar', 3, 4, 0, 'boar'), runner = installNativeSpawnScript(host, { night: 0 }, await scriptRows(program, step, names), { scope: host.scope });
    runner.adopt('first', boar.entityId); runners.push(runner);
  }
  const state = (index = 0): Record<N, number> => {
    const runner = runners[index]; if (runner === undefined) throw new Error('No such runner');
    const row = runner.host.state(1); return Object.fromEntries(names.map(name => [name, Number(row[name])])) as Record<N, number>;
  };
  return { host, runners, state };
}
