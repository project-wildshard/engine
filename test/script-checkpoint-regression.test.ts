import { beforeAll, expect, test } from 'vitest';
import { ScriptHost, type ScriptHostState } from '../src/shared/engine/script/host';
import { ScriptWorld } from '../src/shared/engine/script/effects';
import { numericGuest } from './fixtures/sdk-built/scriptGuests';

// WASM-HOST H13: the guest on ABI v2. Its continuation is its 16 state slots (128 bytes, no globals): slot 0 counts its
// calls, slot 1 steps by 3. ABI v2 runs no init, so the fixture's first call (tick 6) stands in for v0's seeded init.
let bytes: Uint8Array = new Uint8Array();
beforeAll(async () => {
  bytes = await numericGuest('checkpoint', { 'checkpoint.ts': `import * as n from './sdk/as/wsNumeric';
export function onTick(): void { n.setState(0, n.state(0) + 1); n.setState(1, n.state(1) + 3); }` });
});
/** Slot `index` of a saved v2 continuation. */
const slot = (memory: readonly number[], index: number): number => new Float64Array(Uint8Array.from(memory.slice(index * 8, index * 8 + 8)).buffer)[0] ?? Number.NaN;
function fixture(): ScriptHost {
  const world = new ScriptWorld({ fields: {}, archetypes: [], events: [9], maxEntities: 1 },
    [{ id: 1, name: 'checkpoint', position: [0, 0, 0], fields: {}, frozen: false, interactive: true }]);
  const host = new ScriptHost({ world, query: () => [] });
  host.install('z-first', bytes, 13, 17); host.install('a-second', bytes, 29, 31);
  host.beginTick(6); for (const name of ['z-first', 'a-second']) expect(host.call(name, 1, [6]).ok).toBe(true);
  host.beginTick(7); host.enqueue({ type: 9, target: 1, value: -0 });
  return host;
}
/** Frozen original byte/global conversion, applied to detached public snapshots. */
function originalModules(host: ScriptHost): ScriptHostState['modules'] {
  return ['z-first', 'a-second'].map(name => {
    const state = host.snapshot(name);
    return { name, memory: Array.from(state.memory), globals: [...state.globals].map(([key, value]) => ({
      name: key, type: typeof value === 'bigint' ? 'bigint' as const : 'number' as const, value: String(value),
    })), failures: 0, disabled: false };
  });
}

test('checkpoint JSON preserves every byte, globals and insertion order', () => {
  const host = fixture(), checkpoint = host.checkpoint();
  expect(checkpoint.modules).toEqual(originalModules(host));
  expect(host.checkpointText()).toBe(JSON.stringify(checkpoint));
  expect(JSON.stringify(checkpoint)).toBe(JSON.stringify({ tick: 7,
    used: { effects: 0, spawns: 0, events: 0, queries: 0, fuel: 0 },
    pending: [{ type: 9, target: 1, value: -0 }], modules: originalModules(host) }));
  expect(checkpoint.modules.map(row => row.name)).toEqual(['z-first', 'a-second']);
  expect(slot(checkpoint.modules[0]?.memory ?? [], 0)).toBe(1);
  expect(slot(checkpoint.modules[0]?.memory ?? [], 1)).toBe(3);
  expect(checkpoint.modules[0]?.globals).toEqual([]);
});

test('retained checkpoint arrays never alias another checkpoint or the guest', () => {
  const host = fixture(), first = host.checkpoint(), second = host.checkpoint();
  const module = first.modules[0], other = second.modules[0];
  if (module === undefined || other === undefined) throw new Error('Missing checkpoint module');
  expect(module.memory).not.toBe(other.memory);
  Reflect.set(module.memory, 6, 200);
  expect(slot(other.memory, 0)).toBe(1);
  expect(slot([...host.snapshot(module.name).memory], 0)).toBe(1);
  host.beginTick(8); expect(host.call(module.name, 1, [8]).ok).toBe(true);
  expect(slot([...host.snapshot(module.name).memory], 0)).toBe(2);
  expect(module.memory[6]).toBe(200); expect(slot(other.memory, 0)).toBe(1);
});

test('saved replay and invalid suffix restores retain exact continuation', () => {
  const host = fixture(), saved = host.checkpoint();
  host.beginTick(8); expect(host.call('z-first', 1, [8]).ok).toBe(true);
  const next = host.checkpoint(), before = JSON.stringify(next);
  const suffix = saved.modules[1]; if (suffix === undefined) throw new Error('Missing suffix');
  const bad = structuredClone(saved), badSuffix = bad.modules[1];
  if (badSuffix === undefined) throw new Error('Missing bad suffix');
  Reflect.set(badSuffix.memory, 127, 256);
  expect(() => host.restoreState(bad)).toThrow('Invalid module checkpoint');
  expect(JSON.stringify(host.checkpoint())).toBe(before);
  host.restoreState(saved);
  expect(JSON.stringify(host.checkpoint())).toBe(JSON.stringify(saved));
  host.beginTick(8); expect(host.call('z-first', 1, [8]).ok).toBe(true);
  expect(host.checkpoint()).toEqual(next);
});


test('reused private rollback buffers never alias retained public checkpoints', () => {
  const host = fixture(), retained = host.checkpoint(), wire = JSON.stringify(retained);
  for (let tick = 8; tick < 16; tick++) {
    host.beginTick(tick); expect(host.call('z-first', 1, [tick]).ok).toBe(true);
    expect(JSON.stringify(retained)).toBe(wire);
  }
  host.restoreState(retained);
  expect(host.checkpointText()).toBe(wire);
});
