// WASM-HOST H24 (MMO audit M10): one bad module stops only itself. Each owner counts a refusal around its guest (the
// capture, the guest, the validation of what it wrote) as that module's strike: three disable it, and none is thrown into
// the tick that asked. Before H24 a capture naming a retired actor was rethrown (simBatchV2.ts) and a return program's
// refusal reached its caller, and from there the worker's `failed`, which ends the process (Q77).
import { expect, test, vi } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import { ScriptModuleV2 } from '../src/shared/engine/script/moduleV2';
import { ScriptFaultError, SCRIPT_STRIKES } from '../src/shared/engine/script/scriptFault';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { OwnedSimBatchV2 } from '../src/server/engine/script/ownedSimBatchV2';
import { SCRIPT_WAKE_EVENT, type DecisionHost, type DecisionSnapshot } from '../src/server/engine/script/decision';
import { SCRIPT_V1_EVENTS } from '@wildshard/format/scriptAbiV1';
import { createSimHost } from '../src/server/engine/sim';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { fixtureBytes } from '@wildshard/engine/test/nativeBytes';
import { SIM_LEVEL } from './fixtures/sim-level/level';
import { BAD_LAYOUT, badModuleBytes, badOwner, retiringSpawn, type BadMode } from './fixtures/badModules';
import { lendLiveNalati, liveRiding } from './fixtures/liveNalati';

const REASONS: Record<BadMode, RegExp> = { trap: /unreachable/u, invalid: /Invalid native v2 state candidate/u, fuel: /unreachable/u, retired: /Stale v2 input event subject/u };

test('the fixture module is sound in good mode and fails four ways in the others', async () => {
  const bytes = await badModuleBytes(), good = badOwner(bytes, 'good');
  for (let tick = 0; tick < 8; tick++) good.step();
  // Due every other tick; each call adds one to its state, published at the next tick.
  expect(good.results.map(row => row.status)).toEqual(['staged', 'idle', 'staged', 'idle', 'staged', 'idle', 'staged', 'idle']);
  expect(good.state).toBe(4); expect(good.batch.failures).toBe(0);
  for (const mode of ['trap', 'invalid', 'fuel', 'retired'] as const) {
    const bad = badOwner(bytes, mode); bad.step();
    expect(bad.batch.failures, mode).toBe(1); expect(bad.batch.lastRefusal?.message, mode).toMatch(REASONS[mode]);
  }
  // The fuel mode spends whatever it is given: the sound mode finishes its call with fuel left, the fuel mode is refused
  // with fifty times as much.
  const staged = good.results[0];
  expect(staged?.status === 'staged' && staged.remaining > 0).toBe(true);
  const rich = badOwner(bytes, 'fuel', 2_500_000); rich.step();
  expect(rich.batch.failures).toBe(1);
});

test.each(['trap', 'invalid', 'fuel', 'retired'] as const)('a v2 module that fails (%s) every tick is disabled after three strikes, never throwing', async mode => {
  const bad = badOwner(await badModuleBytes(), mode);
  for (let tick = 0; tick < 12; tick++) expect(() => { bad.step(); }).not.toThrow();
  // A guest that failed is called again at once without its binding (v2's retry), so its tick still stages; a refused
  // capture has nothing to retry. Either way the third strike disables it, and a disabled module is never entered again.
  const first = mode === 'retired' ? 'refused' : 'staged';
  expect(bad.results.filter(row => row.status !== 'idle').map(row => row.status)).toEqual([first, first, 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 'disabled', 'disabled']);
  expect(bad.batch.failures).toBe(SCRIPT_STRIKES); expect(bad.batch.disabled).toBe(true);
  expect(bad.batch.lastRefusal?.message).toMatch(REASONS[mode]); expect(bad.state).toBe(0);
});

test('an owned v2 module whose native event names a retired actor strikes out instead of throwing', async () => {
  // Only what OwnedSimBatchV2 reads of its DecisionHost: a binding with one pending event about actor 9, who has left.
  let tick = 0;
  const enabled = vi.fn<(binding: number, on: boolean) => void>();
  const snapshot = (): DecisionSnapshot => ({ version: 1, tick, staged: [], bindings: [{ id: 1, script: 'bad', stateVersion: 1, slots: { n: 0 }, timers: {}, rng: 0, failures: 0, disabled: false, pending: [[5, 9, 0, 0, 0, 0]], lastCall: null }] });
  const host = { get externalTick() { return tick; }, pendingExternal: true, snapshot, setEnabled: enabled,
    prepareRestore: () => Object.assign(() => undefined, { validate: () => undefined }) } as unknown as DecisionHost;
  const owned = new OwnedSimBatchV2(await badModuleBytes(), { host, bindings: [{ binding: { id: 1, script: 'bad', self: 0, actors: [], instance: 0 },
    script: { id: 'bad', state: [{ name: 'n', type: 'number' }], params: {}, reads: [] } as never }], layout: BAD_LAYOUT, divisor: 2, fuel: 50_000, initFuel: 10_000, seed: [1, 2], eventKinds: new Set([5]) });
  const statuses: string[] = [];
  for (tick = 1; tick <= 4; tick++) statuses.push(owned.advance(tick, () => { throw new Error('No frame before the inbox'); }, new Map()).status);
  expect(statuses).toEqual(['refused', 'refused', 'disabled', 'disabled']);
  expect(owned.failure?.message).toBe('Missing native v2 binding'); expect(enabled).toHaveBeenCalledWith(1, false);
});

/** WASM-HOST H13: the live riding guest on its ABI v2 module, lent from the pin to the test's scope. */
function legacyApproach(scope: Scope): unknown { lendLiveNalati(scope); return liveRiding.approach; }

test('a return program counts its refusals as strikes and, once disabled, is refused without entering its guest', () => {
  const scope = new Scope('h24-return'), invoke = vi.spyOn(ScriptModuleV2.prototype, 'project');
  try {
    const program = ReturnProgram.page(legacyApproach(scope), scope);
    // An observation the guest reads and nobody sent: its read port refuses inside the guest
    const faults = Array.from({ length: SCRIPT_STRIKES }, () => { try { program.project('select', {}); } catch (error) { return error; } return undefined; });
    expect(faults.every(fault => fault instanceof ScriptFaultError)).toBe(true);
    expect(faults.map(fault => (fault as ScriptFaultError).disabling)).toEqual([false, false, true]);
    // ABI v1 refused the read at its port; a v2 guest finds the observation missing from its frame and traps
    expect((faults[0] as ScriptFaultError).message).toBe('unreachable');
    expect(program.strikes).toBe(SCRIPT_STRIKES); expect(program.disabled).toBe(true);
    invoke.mockClear();
    const later = ((): unknown => { try { program.project('select', { count: 0, px: 0, py: 0, pz: 0, bonded: 0, argymaq: 0 }); } catch (error) { return error; } return undefined; })();
    expect(later).toBeInstanceOf(ScriptFaultError); expect((later as ScriptFaultError).disabling).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  } finally { scope.dispose(); }
});

// H24b: a caller reads a channel its module never wrote. The select signal writes `index` and `active`, never `attempts`:
// before H24b the riding caller's v.parse threw a plain error into the cell's tick.
test('a channel the module never wrote is its strike, and a disabled module is refused before its guest runs', () => {
  const scope = new Scope('h24b-channel'), invoke = vi.spyOn(ScriptModuleV2.prototype, 'project');
  try {
    const program = ReturnProgram.page(legacyApproach(scope), scope), observed = { count: 0, px: 0, py: 0, pz: 0, bonded: 0, argymaq: 0 };
    const read = (): unknown => { try { return program.need(program.project('select', observed, undefined, []), 'attempts'); } catch (error) { return error; } };
    expect(program.need(program.project('select', observed, undefined, []), 'index')).toBe(-1);
    const faults = Array.from({ length: SCRIPT_STRIKES }, read);
    expect(faults.every(fault => fault instanceof ScriptFaultError)).toBe(true);
    expect(faults.map(fault => (fault as ScriptFaultError).disabling)).toEqual([false, false, true]);
    expect((faults[0] as ScriptFaultError).message).toBe('Missing return channel attempts');
    expect(program.disabled).toBe(true); invoke.mockClear();
    expect(read()).toBeInstanceOf(ScriptFaultError); expect(invoke).not.toHaveBeenCalled();
  } finally { invoke.mockRestore(); scope.dispose(); }
});

// H24b: a v2 spawn script holds an actor its roster then retires. Before H24b SpawnScript.advance threw "Retired v2 actor
// identity" on every tick after, out of its host step.
test('a v2 spawn script whose actor retired under it strikes out instead of throwing', { timeout: 30_000 }, async () => {
  const spawn = await retiringSpawn();
  try {
    for (let tick = 0; tick < 12; tick++) spawn.host.advance(1/60);
    expect(spawn.calls()).toBeGreaterThan(0); expect(spawn.failures()).toBe(0);
    spawn.retire();
    expect(() => { for (let tick = 0; tick < 12; tick++) spawn.host.advance(1/60); }).not.toThrow();
    expect(spawn.failures()).toBe(SCRIPT_STRIKES); expect(spawn.runner.failure).toBe('Retired v2 actor identity');
    // disabled: the guest is not called again (the last good tick's call committed on the tick after it)
    const calls = spawn.calls(); for (let tick = 0; tick < 12; tick++) spawn.host.advance(1/60);
    expect(spawn.calls()).toBe(calls); expect(spawn.failures()).toBe(SCRIPT_STRIKES);
  } finally { spawn.host.dispose(); }
});

test('the sim host skips only the step whose module refused; any other throw still ends the tick', async () => {
  const rapier = await loadRapier(Uint8Array.from(fixtureBytes(new URL('../public/assets/physics/rapier.wasm', import.meta.url))));
  const host = createSimHost({ ...SIM_LEVEL, quests: [], entities: [] }, { rapier });
  try {
    const ran: string[] = [], warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let strikes = 0;
    host.onStep('h24.bad', () => { strikes++; throw new ScriptFaultError('fixture', Math.min(strikes, SCRIPT_STRIKES), strikes === SCRIPT_STRIKES, new Error('refused')); });
    host.onStep('h24.after', () => { ran.push('before-bodies'); });
    host.onStep('h24.late', () => { ran.push('after-bodies'); }, undefined, 'afterBodies');
    for (let tick = 0; tick < 4; tick++) host.step();
    expect(ran).toHaveLength(8); expect(host.scriptFaults).toBe(4); expect(host.state.tick).toBe(4);
    // The strike that disables it is told once.
    expect(warn.mock.calls.filter(call => String(call[0]).includes('script.disabled'))).toHaveLength(1);
    host.onStep('h24.bug', () => { throw new Error('an engine bug'); });
    expect(() => { host.step(); }).toThrow('an engine bug');
  } finally { host.dispose(); }
});

/** WASM-HOST H25 (Jake's W27): an owned v2 module that subscribes `wake` gets one event per binding with the seconds its
 * cell slept, stamped at the tick it woke; one that does not gets none, and a full event bank drops it, never throws. */
test('an owned v2 module hears the wake event once per binding only when it subscribes', async () => {
  const tick = 7, bytes = await badModuleBytes();
  const snapshot = (): DecisionSnapshot => ({ version: 1, tick, staged: [], bindings: [1].map(id => ({ id, script: 'w', stateVersion: 1, slots: { n: 0 }, timers: {}, rng: 0, failures: 0, disabled: false, pending: [], lastCall: null })) });
  const host = { get externalTick() { return tick; }, pendingExternal: false, snapshot, setEnabled: () => undefined,
    prepareRestore: () => Object.assign(() => undefined, { validate: () => undefined }) } as unknown as DecisionHost;
  const owned = (kinds: readonly number[]): OwnedSimBatchV2 => new OwnedSimBatchV2(bytes, { host, bindings: [1].map(id => ({ binding: { id, script: 'w', self: 0, actors: [], instance: 0 },
    script: { id: 'w', state: [{ name: 'n', type: 'number' }], params: {}, reads: [] } as never })), layout: BAD_LAYOUT, divisor: 2, fuel: 50_000, initFuel: 10_000, seed: [1, 2], eventKinds: new Set(kinds) });
  const waking = owned([5, SCRIPT_WAKE_EVENT]);
  expect(waking.wake(tick, 42)).toBe(0);
  expect(waking.snapshot().input.events.map(row => [row.binding, row.kind, row.atTick, row.values[0]])).toEqual([['1', SCRIPT_WAKE_EVENT, tick, 42]]);
  expect(waking.wake(tick, 5)).toBe(0);
  expect(waking.wake(tick, 1)).toBe(1); // the bank holds two events: a third is dropped, not thrown
  const deaf = owned([5]); expect(deaf.wake(tick, 42)).toBe(0); expect(deaf.snapshot().input.events).toEqual([]);
});
// shard-format main names kind 20 `wake`; the engine's constant must be that number once it takes that format
test('the wake kind matches shard-format whenever the format names it', () => {
  expect((SCRIPT_V1_EVENTS as Readonly<Record<string, number>>)['wake'] ?? SCRIPT_WAKE_EVENT).toBe(SCRIPT_WAKE_EVENT);
  expect(Object.entries(SCRIPT_V1_EVENTS as Readonly<Record<string, number>>).filter(([name, kind]) => kind === SCRIPT_WAKE_EVENT && name !== 'wake')).toEqual([]);
});
