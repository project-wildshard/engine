// WASM-HOST H24 (MMO audit M10): one ABI-2 sim guest that misbehaves on purpose, and the smallest owner that drives it as
// OwnedSimBatchV2 does: capture through its own input inbox, then refuse a state candidate outside its declared domain
// (a call count: whole and never negative) before publishing. The guest cannot write a non-finite state: its compiler
// traps one.
import { layoutV2 } from '@wildshard/format/scriptWireV2';
import { SimBatchV2, type V2BatchResult } from '../../src/server/engine/script/simBatchV2';
import { InputInboxV2 } from '../../src/server/engine/script/inputInboxV2';
import * as v from 'valibot';
import { parseSpawnScript } from '@wildshard/format/spawnScripts';
import { SCRIPT_V2_REVISIONS } from '@wildshard/format/scriptAdmissionV2';
import { readSpeciesPrograms, SpeciesSchema } from '@wildshard/format/speciesPrograms';
import { createSimHost, type SimHost } from '../../src/server/engine/sim';
import { loadRapier } from '../../src/shared/engine/physics/rapier';
import { fixtureBytes } from '@wildshard/engine/test/nativeBytes';
import { installPopulationRoster } from '../../src/server/game/population/roster';
import { installNativeSpawnScript, type SpawnScript } from '../../src/server/game/population/spawnScript';
import { sha256 } from '../../src/shared/game/plugin/moduleHash';
import { frozenLegacyGuest, frozenSimGuest } from './sdk-built/scriptGuests';
import { sdkBuiltJson } from './sdk-built/snapshots';
import { flatPopulationEnvironment } from './population-environment';
import { SIM_LEVEL } from './sim-level/level';

/** One binding, one state slot, one parameter (`mode`) and two event rows. */
export const BAD_LAYOUT = layoutV2(1024, 1, new Map([[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [9, 2]]));
/** `mode` 0 counts its calls in its state; 1 traps; 2 writes a negative count; 3 loops until its fuel is spent. */
const PROGRAM = `import * as ws from './sdk/as/wsV2';
export function onBinding():void{
  const mode=i32(ws.parameter(0));
  if(mode==1)unreachable();
  if(mode==2){ws.setState(0,-1);return;}
  if(mode==3){let spent:f64=0;while(spent>=0)spent+=1;ws.setState(0,spent);return;}
  ws.setState(0,ws.state(0)+1);
}`;
export function badModuleBytes(): Promise<Uint8Array> { return frozenSimGuest(PROGRAM, { io: BAD_LAYOUT.io, ioBytes: BAD_LAYOUT.bytes }); }

/** The four ways a module goes bad, each its own module: `retired` is a sound guest whose inbox holds an event naming an
 *  actor that has since left. */
export const BAD_MODES = { trap: 1, invalid: 2, fuel: 3, retired: 0 } as const;
export type BadMode = keyof typeof BAD_MODES;
const EVENT = 5, FUEL = 50_000;

export interface BadOwner { readonly batch: SimBatchV2; readonly results: V2BatchResult[]; state: number; step: () => void }
/** A module and its owner, stepped once per authoritative tick from 0. Nothing it does throws. */
export function badOwner(bytes: Uint8Array, mode: BadMode | 'good', fuel = FUEL): BadOwner {
  const batch = new SimBatchV2(bytes, { layout: BAD_LAYOUT, ordinal: 0, handle: 1, divisor: 2, bindings: [{ identity: 'bad', handle: 1 }], fuel, initFuel: 10_000, seed: [1, 2], output: [] });
  const inbox = new InputInboxV2(BAD_LAYOUT, { bindings: new Set(['bad']), players: new Set(), actions: new Map(), eventKinds: new Set([EVENT]), lagTicks: 0 });
  // The wolf was observed when this arrived; by the module's first call it has left the world.
  if (mode === 'retired') inbox.event(0, { binding: 'bad', kind: EVENT, subject: 'wolf', player: null, values: [0, 0, 0, 0] });
  const value = mode === 'good' ? 0 : BAD_MODES[mode], stateOut = BAD_LAYOUT.regions[2];
  if (stateOut === undefined) throw new Error('Missing state bank');
  let tick = 0;
  const owner: BadOwner = { batch, results: [], state: 0, step: () => {
    const at = tick++;
    owner.results.push(batch.advance(at, () => {
      const input = inbox.capture(at, new Map([['bad', { handle: 1, due: true, observed: new Map<number, string>() }]]), new Map());
      return { observations: { bindings: [{ identity: 'bad', handle: 1, self: 0, player: 0, observed: new Set<number>(), enabled: true, due: true, divisor: 2, fuel,
        previousTick: Math.max(0, at - 2), currentTick: at, state: [owner.state], parameters: [{ name: 'mode', value }], fields: [], sample: { atTick: at, target: 0 } }],
        players: [], edges: input.edges, events: input.events, actions: new Set<number>(), eventKinds: new Set([EVENT]) } };
    }, candidate => {
      const next = candidate.view.getFloat64(BAD_LAYOUT.io + stateOut.offset, true);
      if (!Number.isInteger(next) || next < 0) throw new Error('Invalid native v2 state candidate');
      return { commit: () => { owner.state = next; } };
    }));
  } };
  return owner;
}

// H24b: a v2 spawn script holding an actor its roster then retires. Before H24b its next tick threw "Retired v2 actor
// identity" out of SpawnScript.advance, into the cell's tick.
const SPAWN_LAYOUT = layoutV2(2048, 1, new Map([[1, 1], [2, 2], [3, 2], [5, 1], [6, 1], [7, 1], [9, 32], [10, 32], [13, 4], [21, 1], [22, 1]]));
/** A sound guest: each due call counts itself. Its v1 twin answers nothing, the queries test's own. */
async function spawnRows() {
  const old = await frozenLegacyGuest(`export function ws_abi():i32{return 1;}export function ws_io():i32{return 16384;}
export function ws_init(lo:i32,hi:i32):void{}export function ws_handle():i32{return 0;}`, { abi: 1 });
  const modern = await frozenSimGuest(`import * as ws from './sdk/as/wsV2';export function onBinding():void{ws.setState(0,ws.state(0)+1);}`, { io: SPAWN_LAYOUT.io, ioBytes: SPAWN_LAYOUT.bytes });
  const base64 = (bytes: Uint8Array): string => btoa(String.fromCodePoint(...bytes));
  return parseSpawnScript({ step: 'h24b.watch', roster: 'h24b.roster', seed: 3, maximum: 2, controlState: 'sidestep', bytes: base64(old),
    slots: [{ id: 'first', handle: 1, authority: 'observe' }, { id: 'second', handle: 2, authority: 'observe' }], species: [{ id: 'boar', kind: 'boar', variant: 'boar' }],
    sites: [{ id: 'first', slot: 'first', point: [3, 4], face: 'player' }, { id: 'second', slot: 'second', point: [1, 0], face: 'player' }], spawns: [{ id: 'first', species: 'boar', site: 'first' }, { id: 'second', species: 'boar', site: 'second' }],
    fields: [], flags: [], cues: [], channels: [], moves: [], script: { id: 'watch', abi: '1.0', side: 'sim', module: `blobs/wasm/${sha256(old)}.wasm`, source: 'behaviour/watch.as', binding: { shard: true }, pages: 1, onFail: 'hold', tick: 10, on: ['tick'], reads: [], commands: [], stateVersion: 1,
      state: [{ name: 'calls', type: 'i32', default: 0, scope: 'binding', min: 0, max: 100000 }, { name: 'spare', type: 'f64', default: 0, scope: 'binding', min: -1, max: 100 }], params: {}, actors: { first: 'first', second: 'second' }, channels: {} },
    v2: { version: 1, artifact: { abi: 2, minor: SCRIPT_V2_REVISIONS.minor, compilerRevision: SCRIPT_V2_REVISIONS.compiler, admissionRevision: SCRIPT_V2_REVISIONS.admission, hash: sha256(modern), lane: 'sim', pages: 1, ioBytes: SPAWN_LAYOUT.bytes },
      bytes: base64(modern), io: SPAWN_LAYOUT.io, capacities: [...SPAWN_LAYOUT.regions].filter(row => row.capacity > 0).map(row => ({ kind: row.kind, capacity: row.capacity })), divisor: 2, fuel: 100000, initFuel: 10000, self: 'first', columns: [] } });
}
export interface RetiringSpawn { readonly host: SimHost; readonly runner: SpawnScript; readonly failures: () => number; readonly calls: () => number; readonly retire: () => void }
/** The spawn script, its roster and its two boars on a small host of their own (step it with `host.advance`); `retire`
 *  takes the first boar out of the roster under the script. The caller disposes `host`. */
export async function retiringSpawn(): Promise<RetiringSpawn> {
  const rows = await spawnRows(), sample = SIM_LEVEL.entities[0];
  const rapier = await loadRapier(Uint8Array.from(fixtureBytes(new URL('../../public/assets/physics/rapier.wasm', import.meta.url))));
  const host = createSimHost({ ...SIM_LEVEL, quests: [], entities: [] }, { rapier });
  if (sample === undefined) throw new Error('Missing native recipe');
  flatPopulationEnvironment(host);
  const population = readSpeciesPrograms({ page: [], native: [v.parse(SpeciesSchema, sdkBuiltJson('query-boar.json'))], hunt: { limit: 32, player: 'host', fight: {}, bands: { states: [] }, hit: { namespace: 'fixture', tags: [] } } });
  const roster = installPopulationRoster(host, { population, nav: null, spawnY: 0, bake: { actors: [], parked: [{ ...sample, kind: 'boar', variant: 'boar' }], herds: [] } }, {
    version: 1, environment: 'fixture.habitat', step: 'h24b.roster', seed: 13, bodyCount: 0, limit: 32, scripted: 'sidestep', encounter: 'test', poseKinds: [], spawn: { x: 0, z: 0 }, fauna: [], identities: [], ordinary: {}, reserves: [], homes: [] });
  const first = roster.spawn('boar', 3, 4, 0, 'boar'), second = roster.spawn('boar', 1, 0, 0, 'boar');
  const runner = installNativeSpawnScript(host, { night: 0 }, rows, { scope: host.scope });
  runner.adopt('first', first.entityId); runner.adopt('second', second.entityId);
  const input = (): { failures: number } => v.parse(v.object({ v2Input: v.object({ failures: v.number() }) }), JSON.parse(runner.snapshot())).v2Input;
  return { host, runner, failures: () => input().failures, calls: () => Number(runner.host.state(1)['calls'] ?? 0), retire: () => { roster.retire(first); } };
}
