import { sha256 } from '../src/shared/game/plugin/moduleHash';
/** WASM-HOST H13: an event decision row ported to ABI v2 behaves exactly as its v1 build. The same authored
 * AssemblyScript (shard-dunes' skitterer pack, a spawn-group row with actor state, reads, random draws and
 * move/strike/stop/field commands) is compiled by sharddev under both ABIs; two DecisionHosts run it against one
 * scripted world and must stage the same commands, keep the same state and draw the same random stream. */
import { beforeAll, expect, test } from 'vitest';
import { decisionBindingMap, type DecisionRegistries } from '@wildshard/format/decisionBindings';
import { SCRIPT_V1_LISTS, SCRIPT_V1_READS, type ScriptV1Command } from '@wildshard/format/scriptAbiV1';
import type { DecisionScriptRow } from '@wildshard/format/decisionScripts';
import { DecisionHost, SCRIPT_WAKE_EVENT, type DecisionScript } from '../src/server/engine/script/decision';
import { decisionGuest, decisionWorld, runDecisionWorld, HARNESS_IDS } from './fixtures/decisionHarness';
import { pinnedDecisionRows } from './fixtures/sdk-built/scriptGuests';

const SOURCE = `import { Clock, Move, Strike, Field, State, Params, Do, Read } from './generated/sunscarSkittererDecision';
function ringMove(): i32 {
  if (State.ring == 0) return Move.ring0;
  if (State.ring == 1) return Move.ring1;
  if (State.ring == 2) return Move.ring2;
  return Move.ring3;
}
function hunt(): void {
  const target = Read.nearestPlayer(Clock.self);
  State.step = 2;
  if (target != 0) Do.move(Clock.self, ringMove(), target);
}
export function onStart(): void { State.ring = i32(Read.random() * 4); }
export function onTick(dt: f64): void {
  if (State.step == 5) return;
  const actor = Clock.self, target = Read.nearestPlayer(actor);
  const distance = target == 0 ? Params.sleep + 1 : Read.distance(actor, target);
  if (State.step == 0) {
    if (target != 0 && distance < Params.wake) { State.step = 1; State.far = 0; Do.move(actor, Move.surface); }
    return;
  }
  if (State.step == 1) return;
  State.far = distance > Params.sleep ? State.far + dt : 0;
  if (State.far > Params.rebury) { State.step = 0; Do.stop(actor); Do.move(actor, Move.burrow); return; }
  const strike = Read.strikeState(actor);
  if (State.step == 2 && target != 0 && distance < Params.bite && strike == 0) { State.step = 3; Do.strike(actor, Strike.bite, target); return; }
  if (State.step == 4 && !Read.moving(actor)) { Do.field(actor, Field.burrow, Read.random()); hunt(); }
}
export function onMoveDone(move: i32, ok: bool): void { if (move == Move.surface) hunt(); }
export function onStrikeDone(strike: i32, hit: bool): void { State.step = 4; Do.move(Clock.self, Move.retreat, 0); }
export function onDeath(by: i32): void { State.step = 5; }
export function onStop(): void { Do.stop(Clock.self); }
`;
const ROW = { id: 'sunscar.skitterer.decision', abi: '1.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/skitterer-decision.as',
  binding: { spawnGroup: 'sunscar.skitterers' }, pages: 1, onFail: 'hold', on: ['start', 'tick', 'move.done', 'strike.done', 'death', 'stop'], tick: 10,
  actors: { body0: 'sk.0', body1: 'sk.1', body2: 'sk.2' }, reads: ['nearestPlayer', 'distance', 'strikeState', 'random', 'moving'], commands: ['move', 'strike', 'stop', 'field'],
  moves: { burrow: 'sk.burrow', surface: 'sk.surface', retreat: 'sk.retreat', ring0: 'sk.ring.0', ring1: 'sk.ring.1', ring2: 'sk.ring.2', ring3: 'sk.ring.3' },
  fields: { burrow: 'burrow' }, strikes: { bite: 'sk.bite' }, params: { wake: 13, sleep: 34, rebury: 5, bite: 2.5 }, stateVersion: 1,
  state: [{ name: 'step', type: 'i32', default: 0, min: 0, max: 5, scope: 'actor' }, { name: 'far', type: 'f64', default: 0, min: 0, max: 600, scope: 'actor' },
    { name: 'ring', type: 'i32', default: 0, min: 0, max: 6, scope: 'actor' }] };
const registry = (names: readonly string[]): ReadonlyMap<string, number> => new Map(names.map((name, index) => [name, index + 1]));
const REGISTRIES: DecisionRegistries = { actors: registry(['sk.0', 'sk.1', 'sk.2']), moves: registry(['sk.burrow', 'sk.surface', 'sk.retreat', 'sk.ring.0', 'sk.ring.1', 'sk.ring.2', 'sk.ring.3']),
  strikes: registry(['sk.bite']), fields: registry(['burrow']) };
const AUTHORED = new Map([['behaviour/skitterer-decision.as', SOURCE]]);
const PLAYER = 0x7fffffff;

async function built(v2: boolean): Promise<{ row: DecisionScriptRow; bytes: Uint8Array }> {
  const out = await pinnedDecisionRows([{ ...ROW, abi: v2 ? '2.0' : '1.0' }], REGISTRIES, AUTHORED, { asLineCeiling: 100 }), row = out.rows[0], blob = out.blobs[0];
  if (row === undefined || blob === undefined) throw new Error('Missing frozen skitterer');
  return { row, bytes: blob.bytes };
}
let v2: { row: DecisionScriptRow; bytes: Uint8Array };
beforeAll(async () => { v2 = await built(true); });
/** WASM-HOST H13: what the ABI 1 build of this pack staged over 1200 ticks (600 calls), recorded before the engine stopped
 * running ABI 1: the sha256 of its trace and of its sampled states. */
const V1_RECORDED = { calls: 600, trace: '3bf708f19f15d4087d959347a57a01f8f528a6d5286b66dadfc9de866f48f1af',
  states: '0607f4bce94a434b41ddc850dba59346f601ae1e83e398c292a3ca45780ce490' };
const digest = (value: unknown): string => sha256(new TextEncoder().encode(JSON.stringify(value)));

interface Trace { tick: number; binding: number; commands: ScriptV1Command[] }
/** One host over a scripted world: every read is a pure function of the tick and its arguments. */
function run(bytes: Uint8Array, row: DecisionScriptRow, ticks: number): { trace: Trace[]; states: string[] } {
  const map = decisionBindingMap(row, REGISTRIES), module = 'blobs/wasm/skitterer.wasm';
  const script: DecisionScript = { ...row, side: 'sim', module, state: [...row.state], ids: map.ids, reads: row.reads.filter(name => Object.hasOwn(SCRIPT_V1_READS, name)) as DecisionScript['reads'],
    lists: row.reads.filter(name => Object.hasOwn(SCRIPT_V1_LISTS, name)) as DecisionScript['lists'] };
  const actors = Object.values(map.ids.actors ?? {}), trace: Trace[] = [];
  let tick = 0;
  const host: DecisionHost = new DecisionHost({ scripts: [script], bindings: actors.map((actor, index) => ({ id: index + 1, script: script.id, self: actor, actors: [actor], instance: 0 })),
    modules: new Map([[module, bytes]]), seed: [7, 11], world: { player: PLAYER,
      read: (op, a, b) => {
        if (op === SCRIPT_V1_READS.nearestPlayer) return (tick + a * 7) % 50 < 40 ? PLAYER : 0;
        if (op === SCRIPT_V1_READS.distance) return Math.abs(((tick * 0.37 + a * 5 + (b === PLAYER ? 0 : b)) % 40) - 1);
        if (op === SCRIPT_V1_READS.strikeState) return (tick + a) % 3 === 0 ? 0 : 2;
        if (op === SCRIPT_V1_READS.moving) return Number((tick + a) % 4 === 0);
        throw new Error(`Unscripted read ${op}`);
      },
      list: () => 0,
      prepare: (commands, context) => { trace.push({ tick, binding: context.binding.id, commands: commands.map(command => [...command] as unknown as ScriptV1Command) }); return { commit: () => undefined }; },
      failed: (_mode, _context, reason) => { throw new Error(`Skitterer failed: ${reason}`); } } });
  const states: string[] = [];
  for (const [index] of actors.entries()) { host.setEnabled(index + 1, true); host.enqueue(index + 1, [1, 0, 0, 0, 0, 0]); }
  for (tick = 1; tick <= ticks; tick++) {
    if (tick % 90 === 0) host.enqueue(1 + (tick / 90) % 3, [10, 1 + (tick / 90) % 3, 2, 1, 0, 0]);
    if (tick % 140 === 0) host.enqueue(1 + (tick / 140) % 3, [11, 1 + (tick / 140) % 3, 1, 1, 0, 0]);
    host.step(tick);
    if (tick % 6 === 0) states.push(JSON.stringify(host.snapshot().bindings.map(binding => [binding.slots, binding.rng, binding.failures])));
  }
  return { trace, states };
}

test('the skitterer pack stages the same commands, state and random stream under ABI v1 and v2', () => {
  const b = run(v2.bytes, v2.row, 1200);
  expect(b.trace.length).toBeGreaterThan(50);
  expect(b.trace.some(row => row.commands.some(command => command[0] === 2))).toBe(true);
  expect({ calls: b.trace.length, trace: digest(b.trace), states: digest(b.states) }).toEqual(V1_RECORDED);
});
test('a v2 decision module imports only its memory and runs no v1 ABI', () => {
  expect(v2.row.abi).toBe('2.0');
  const imports = WebAssembly.Module.imports(new WebAssembly.Module(Uint8Array.from(v2.bytes)));
  expect(imports.map(row => `${row.module}.${row.name}`)).toEqual(['env.memory']);
  expect(WebAssembly.Module.exports(new WebAssembly.Module(Uint8Array.from(v2.bytes))).map(row => row.name)).toContain('ws_step');
});

// The same path on the real shardfile host: ShardDecisions admits an abi '2.0' row by its v2 contract and runs it.
test('the shardfile decision host admits and runs an abi 2.0 row', async () => {
  const probe = await runDecisionWorld(decisionWorld(await decisionGuest('')));
  const registries = probe.decisions.registries; probe.dispose();
  const row = { id: 'controller', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/controller.as', binding: { shard: true }, onFail: 'hold',
    on: ['start'], reads: [], commands: ['field', 'flag'], stateVersion: 1, state: [], params: {}, actors: { a: 'actor.a', b: 'actor.b' }, fields: { phase: 'phase' }, flags: { done: 'done' } };
  const source = "import { Do, Actor, Field, Flag } from './generated/controller';\nexport function onStart(): void { Do.field(Actor.a, Field.phase, 2); Do.flag(Flag.done, true); }";
  const built = await pinnedDecisionRows([row], registries, new Map([['behaviour/controller.as', source]]), { asLineCeiling: 10 }), script = built.rows[0], blob = built.blobs[0];
  if (script === undefined || blob === undefined) throw new Error('Missing frozen controller');
  const world = decisionWorld(blob.bytes); world.script = { ...script, module: world.script.module };
  const run = await runDecisionWorld(world);
  try {
    run.decide();
    expect(run.decisions.publication().fields).toContainEqual({ actor: HARNESS_IDS.a, field: HARNESS_IDS.phase, value: 2 });
    expect(run.decisions.host.metrics()[0]).toMatchObject({ calls: 1, commands: 2, refusals: 0, disabled: false });
  } finally { run.dispose(); }
});

/** WASM-HOST H25 (Jake's W27): a v1 decision that subscribes `wake` hears the seconds its cell slept, once; one that
 * does not hears nothing (its glue traps on a kind it does not handle). The guest is not called here: until sharddev's
 * glue gains `onWake` (with the cutover's release, W16) the event is proven at the host's queue. */
// WASM-HOST H13: the binding runs the pack's ABI v2 build
test('WASM-HOST H25: only a subscribed v1 binding queues the wake event, and its timers and tick stay put', () => {
  const map = decisionBindingMap(v2.row, REGISTRIES), module = 'blobs/wasm/skitterer.wasm', actors = Object.values(map.ids.actors ?? {});
  const host = (on: readonly string[]): DecisionHost => {
    const script = { ...v2.row, on, side: 'sim', module, state: [...v2.row.state], ids: map.ids, reads: v2.row.reads.filter(name => Object.hasOwn(SCRIPT_V1_READS, name)),
      lists: v2.row.reads.filter(name => Object.hasOwn(SCRIPT_V1_LISTS, name)) } as unknown as DecisionScript;
    const made = new DecisionHost({ scripts: [script], bindings: actors.map((actor, index) => ({ id: index + 1, script: script.id, self: actor, actors: [actor], instance: 0 })),
      modules: new Map([[module, v2.bytes]]), seed: [7, 11], world: { player: PLAYER, read: () => 0, list: () => 0, prepare: () => ({ commit: () => undefined }),
        failed: (_mode, _context, reason) => { throw new Error(`Skitterer failed: ${reason}`); } } });
    for (const [index] of actors.entries()) { made.setEnabled(index + 1, true); made.enqueue(index + 1, [1, 0, 0, 0, 0, 0]); }
    for (let tick = 1; tick <= 12; tick++) made.step(tick);
    return made;
  };
  const waking = host([...v2.row.on, 'wake']), before = waking.snapshot();
  waking.wake(42);
  const after = waking.snapshot();
  expect(after.bindings.map(row => row.pending)).toEqual(before.bindings.map(row => [...row.pending, [SCRIPT_WAKE_EVENT, 0, 42, 0, 0, 0]]));
  expect(after.bindings.map(row => [row.timers, row.slots, row.rng, row.lastCall])).toEqual(before.bindings.map(row => [row.timers, row.slots, row.rng, row.lastCall]));
  expect(after.tick).toBe(before.tick);
  const deaf = host(v2.row.on), quiet = deaf.snapshot(); deaf.wake(42); expect(deaf.snapshot()).toEqual(quiet);
});
