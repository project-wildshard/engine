/** CC59h: the decision-script test harness. A test writes a few lines of AssemblyScript, gets a real admitted
 * decision guest, and runs it through the real ShardDecisions host on a small shardfile, so each `Do.*` verb row can
 * have a failing test first.
 *
 * Tests load no compiler: the guest bytes are source-keyed snapshots in `sdk-built/script-guests` (scriptGuests.ts).
 * A new or changed guest source is pinned once with `WS_FREEZE_GUESTS=1 WS_SHARDDEV=<sharddev checkout>`, which runs
 * `src/scripts/freeze-script-guest.mjs` (sharddev's real compiler and fuel metering) and writes the snapshot to commit.
 *
 * Guest helpers, all in the guest's own memory (layout from `scriptLayout`):
 * - `events()`: inbox events this call; `ev(i, slot)`: slot 0..5 of event i (kind, subject, a, b, c, d).
 * - `emit(op, target, a, b, c)`: append one command (ids from `SCRIPT_COMMANDS`).
 * - `state(i)` / `setState(i, value)`: script state slot i; `self()`: the binding's own actor; `tick()`.
 * - `read(op, a, b)`: a read (ids from `SCRIPT_READS`; the row must list the read); `list(op, a, b)` and `listAt(i)` (v2).
 */
// oxlint-disable-next-line import/no-nodejs-modules -- the harness reads the shipped physics bytes and pins guests locally.
import { execFileSync } from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- see above.
import { readFileSync } from 'node:fs';
import { scriptLayout } from '@wildshard/format/scriptAbiIds';
import { parseDecisionScripts, type DecisionScriptRow } from '@wildshard/format/decisionScripts';
import { parseActorMoves } from '@wildshard/format/actorMoves';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { emptyShardfile } from '../../src/shared/host/author';
import { hashImmutableBytes } from '../../src/shared/host/immutable';
import { createShardfileSim, type ShardfileSimulation, type ShardfileSimPorts } from '../../src/server/game/shard/simulation';
import { prepareSimMechanics } from '../../src/server/game/shardfile/simMechanics';
import { loadRapier } from '../../src/shared/engine/physics/rapier';
import type { ShardDecisions } from '../../src/server/game/shardfile/decisions';
import { SIM_LEVEL } from './sim-level/level';
import { frozenDecisionGuestV2, frozenLegacyGuest } from './sdk-built/scriptGuests';
import { encounterPosts } from './encounterPosts';

/** The guest's I/O base address, the one every existing test guest uses. */
export const GUEST_IO = 16384;
/** Actor handles and ids the default world admits: `actor.a` is 1, `actor.b` is 2, field `phase` is 89. */
export const HARNESS_IDS = { a: 1, b: 2, phase: 89 } as const;

/** AssemblyScript source of a minimal decision guest; `body` runs on every call. */
export function guestSource(body: string, shape: { states?: number; params?: number } = {}): string {
  const io = scriptLayout(shape.states ?? 1, shape.params ?? 0), scratch = GUEST_IO + 4096;
  return `@external("env","ws_read") declare function read(op:i32,a:f64,b:f64):f64;
function tick():f64{return load<f64>(${GUEST_IO});}
function self():i32{return i32(load<f64>(${GUEST_IO + 24}));}
function events():i32{return i32(load<f64>(${GUEST_IO + 32}));}
function ev(i:i32,slot:i32):f64{return load<f64>(${GUEST_IO + io.inbox * 8}+usize(i*48+slot*8));}
function state(i:i32):f64{return load<f64>(${GUEST_IO + io.state * 8}+usize(i*8));}
function setState(i:i32,value:f64):void{store<f64>(${GUEST_IO + io.state * 8}+usize(i*8),value);}
function emit(op:i32,target:f64,a:f64,b:f64,c:f64):void{const n=i32(load<f64>(${scratch}));const at=${GUEST_IO + io.outbox * 8}+usize(n*40);
store<f64>(at,f64(op));store<f64>(at+8,target);store<f64>(at+16,a);store<f64>(at+24,b);store<f64>(at+32,c);store<f64>(${scratch},f64(n+1));}
export function ws_abi():i32{return 1;} export function ws_init(lo:i32,hi:i32):void{} export function ws_io():i32{return ${GUEST_IO};}
export function ws_handle():i32{store<f64>(${scratch},0);${body}
return i32(load<f64>(${scratch}));}`;
}

/** WASM-HOST H13: the same helpers over sharddev's ABI v2 decision core (the core the shipped decision glue runs on), so
 * `body` is written once and runs once per due binding, exactly as it ran in `ws_handle`. Reads the frame cannot answer
 * miss and are answered on the host's next round, as every v2 decision read is. */
// The list helpers join the prelude only for a body that lists, so every other guest's source (its frozen key) stays put
const LIST_HELPERS = '\nfunction list(op:i32,a:f64,b:f64):i32{return core.list(op,a,b);}\nfunction listAt(i:i32):f64{return core.listAt(i);}';
export function guestSourceV2(body: string): string {
  return `import * as core from './sdk/as/wsDecisionV2';
import * as v2 from './sdk/as/wsV2';
function read(op:i32,a:f64,b:f64):f64{return core.read(op,a,b);}${/\blist(?:At)?\(/u.test(body) ? LIST_HELPERS : ''}
function tick():f64{return core.header(0);}
function self():i32{return i32(core.header(3));}
function events():i32{return core.events();}
function ev(i:i32,slot:i32):f64{core.selectEvent(i);return core.event(slot);}
function state(i:i32):f64{return core.state(i);}
function setState(i:i32,value:f64):void{core.setState(i,value);}
function emit(op:i32,target:f64,a:f64,b:f64,c:f64):void{core.command(op,i32(target),a,b,c);}
function body():void{${body}
}
export function ws_abi():i32{return 2;} export function ws_io():i32{return 0;}
export function ws_init(lo:i32,hi:i32,fuel:i32):i32{return 0;}
export function ws_step(at:i32,fuel:i32):i32{v2.beginState();for(let b:i32=0;b<v2.count(1);b++){if(!v2.beginBinding(b))continue;core.begin();body();v2.endBinding();}return 0;}`;
}
/** The pinned ABI v2 bytes of one guest (`guestSourceV2`); pins it first under WS_FREEZE_GUESTS=1. Rows that run it are
 * abi '2.0' (`decisionWorld` writes its row so). */
export async function decisionGuest(body: string, _shape: { states?: number; params?: number } = {}): Promise<Uint8Array> {
  const source = guestSourceV2(body), options = { pages: 1 };
  try { return await frozenDecisionGuestV2(source, options); } catch (error) {
    if (process.env['WS_FREEZE_GUESTS'] !== '1') throw new Error(`Unpinned decision guest: rerun with WS_FREEZE_GUESTS=1 WS_SHARDDEV=<sharddev> to pin it (${String(error)})`);
    execFileSync(process.execPath, ['--import', './src/scripts/format-hook.mjs', 'src/scripts/freeze-script-guest.mjs'], { input: JSON.stringify(['compileDecisionGuestV2', [source, options]]), stdio: ['pipe', 'pipe', 'inherit'] });
    return frozenDecisionGuestV2(source, options);
  }
}
/** Any `compileScript` guest's pinned bytes (a legacy whole-creature brain, say); pins it first under WS_FREEZE_GUESTS=1. */
export async function pinnedGuest(source: string, options: Readonly<Record<string, unknown>>): Promise<Uint8Array> {
  try { return await frozenLegacyGuest(source, options); } catch (error) {
    if (process.env['WS_FREEZE_GUESTS'] !== '1') throw new Error(`Unpinned decision guest: rerun with WS_FREEZE_GUESTS=1 WS_SHARDDEV=<sharddev> to pin it (${String(error)})`);
    execFileSync(process.execPath, ['src/scripts/freeze-script-guest.mjs'], { input: JSON.stringify(['compileScript', [source, options]]), stdio: ['pipe', 'pipe', 'inherit'] });
    return frozenLegacyGuest(source, options);
  }
}

export interface DecisionWorld {
  source: Shardfile;
  assets: Map<string, Uint8Array>;
  sections: Map<string, unknown>;
  script: DecisionScriptRow;
}
type ScriptInput = Partial<Omit<DecisionScriptRow, 'id' | 'abi' | 'side' | 'module' | 'source'>>;
/** Two boars (`actor.a`, `actor.b`), a 7-damage `bump` strike, a boss encounter on each and one script row. */
export function decisionWorld(wasm: Uint8Array, script: ScriptInput = {}): DecisionWorld {
  const source = emptyShardfile({ slug: 'decision-harness', name: 'Decision Harness', author: 'Test', seed: 2, revision: 1 });
  const native = SIM_LEVEL.entities[0]; if (native === undefined) throw new Error('Missing creature fixture');
  source.rows.species = [{ id: 'boar', kind: 'boar', label: 'Boar', aggressive: false, lockable: true, dims: structuredClone(native.spec.dims),
    variants: [{ id: 'boar', label: 'Boar', rarity: 'common', weight: 1, scale: [1, 1], hp: 100, mods: structuredClone(native.spec.mods) }] }];
  source.rows.strikes = [{ id: 'bump', shape: { kind: 'sphere', radius: 3 }, windup: 0.02, active: 0.05, recover: 0.02, cooldown: 0.02, range: 3, damage: 7, tags: ['dmg.melee'], weight: 1, speed: 0 }];
  source.creatures.spawns = ['actor.a', 'actor.b'].map((id, index) => ({ id, species: 'boar', variant: 'boar', brain: null, strike: null, seed: index + 1, scale: 1, at: [0, 0, 5 + index * 2], yaw: 0 }));
  source.encounters = ['actor.a', 'actor.b'].map((entity, index) => ({ id: `encounter.${index}`, entity, kind: 'boss', panel: null, name: entity, title: 'Test', retry: 'Retry',
    arena: { at: [0, 0, 6], radius: 20 }, intro: 0, introShort: 0, phases: [{ at: 1, name: 'Fight', caption: 'Fight', speed: 0, stopDistance: 0, turnRate: 2 }] }));
  source.state.shared = [{ id: HARNESS_IDS.phase, name: 'phase', type: 'i32', privacy: 'public', default: 0, min: 0, max: 3 }];
  source.quests.flags = ['done'];
  const moves = parseActorMoves([{ id: 'approach', kind: 'stalk', speed: 1, turn: 2, ground: true, altitude: 0, standOff: 0, ready: { kind: 'band', tolerance: 0.05 } }]);
  const hash = hashImmutableBytes(wasm);
  const [row] = parseDecisionScripts([{ id: 'controller', abi: '2.0', side: 'sim', module: `blobs/wasm/${hash}.wasm`, source: 'behaviour/controller.as', binding: { shard: true }, onFail: 'hold',
    on: ['start', 'move.done', 'strike.done', 'hit', 'death'], reads: [], commands: ['move', 'strike', 'field', 'flag'], stateVersion: 1, state: [{ name: 'calls', type: 'i32', default: 0, scope: 'binding' }], params: {},
    actors: { a: 'actor.a', b: 'actor.b' }, moves: { approach: 'approach' }, strikes: { bump: 'bump' }, fields: { phase: 'phase' }, flags: { done: 'done' }, ...script }]);
  if (row === undefined) throw new Error('Missing harness script row');
  return { source, assets: new Map([[hash, wasm]]), sections: new Map<string, unknown>([['sim/scripts', [row]], ['actors/moves', moves],
    ['world/waypoints', encounterPosts(source.encounters.map(fight => ({ id: fight.id, at: [0, 0, 0] })), source.spawn)]]), script: row };
}

const rapier = loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
export interface DecisionRun {
  live: ShardfileSimulation; decisions: ShardDecisions;
  /** Fixed ticks; a decision call runs on every 6th and its commands commit on the tick after. */
  step: (ticks?: number) => void;
  /** Step through the next decision call and the tick that commits its commands. */
  decide: () => void;
  dispose: () => void;
}
/** Install the world on the real simulation host. */
export async function runDecisionWorld(world: DecisionWorld, ports: Partial<ShardfileSimPorts> = {}): Promise<DecisionRun> {
  // Re-read the row so a test can edit `world.script` after building the world.
  world.sections.set('sim/scripts', [world.script]);
  const live = createShardfileSim(world.source, world.assets, { sections: world.sections, rapier: await rapier, mechanics: await prepareSimMechanics(world.source), ...ports });
  const decisions = live.decisions; if (decisions === undefined) { live.dispose(); throw new Error('Missing decision host'); }
  const step = (ticks = 1): void => { for (let i = 0; i < ticks; i++) live.host.step(); };
  const decide = (): void => { do step(); while (live.host.state.tick % 6 !== 0); step(); };
  return { live, decisions, step, decide, dispose: () => { live.dispose(); } };
}
