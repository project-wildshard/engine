/** WASM-HOST H8 (W9, W28): the decision row is the shard-owned sim row. It steps at 10 Hz unless it runs at 30 Hz
 * with a written reason, only an abi '2.0' row may, and only on a host that owns its clock; an `inputs` row alone
 * takes seats and their input edges, which wait for its next call and never outlive a seat or a restore.
 * The guest is the skitterer pack the v2 parity test pins (shard-dunes' authored source, sharddev's compiler). */
import { beforeAll, expect, test } from 'vitest';
import { decisionBindingMap, type DecisionRegistries } from '@wildshard/format/decisionBindings';
import { SCRIPT_V1_LISTS, SCRIPT_V1_READS } from '@wildshard/format/scriptAbiV1';
import type { DecisionScriptRow } from '@wildshard/format/decisionScripts';
import { DecisionHost, type DecisionScript } from '../src/server/engine/script/decision';
import { pinnedDecisionRows } from './fixtures/sdk-built/scriptGuests';
import { SKITTERER_AUTHORED, SKITTERER_REGISTRIES, SKITTERER_ROW } from './fixtures/skitterer';

const PLAYER = 0x7fffffff;
let v2: { row: DecisionScriptRow; bytes: Uint8Array };
beforeAll(async () => {
  const out = await pinnedDecisionRows([{ ...SKITTERER_ROW, abi: '2.0' }], SKITTERER_REGISTRIES, SKITTERER_AUTHORED, { asLineCeiling: 100 });
  const row = out.rows[0], blob = out.blobs[0];
  if (row === undefined || blob === undefined) throw new Error('Missing frozen skitterer');
  v2 = { row, bytes: blob.bytes };
});

function host(change: Partial<DecisionScript>, options: { externalDivisor?: 2 | 6 } = {}): { host: DecisionHost; calls: number[] } {
  const registries: DecisionRegistries = SKITTERER_REGISTRIES, map = decisionBindingMap(v2.row, registries), module = 'blobs/wasm/skitterer.wasm';
  const script = { ...v2.row, side: 'sim', module, state: [...v2.row.state], ids: map.ids, reads: v2.row.reads.filter(name => Object.hasOwn(SCRIPT_V1_READS, name)),
    lists: v2.row.reads.filter(name => Object.hasOwn(SCRIPT_V1_LISTS, name)), ...change } as unknown as DecisionScript;
  const actors = Object.values(map.ids.actors ?? {}), calls: number[] = [];
  const made = new DecisionHost({ scripts: [script], bindings: actors.map((actor, index) => ({ id: index + 1, script: script.id, self: actor, actors: [actor], instance: 0 })),
    modules: new Map([[module, v2.bytes]]), seed: [7, 11], ...options, world: { player: PLAYER, read: () => 0, list: () => 0,
      prepare: (_commands, context) => { if (context.binding.id === 1) calls.push(context.tick); return { commit: () => undefined }; },
      failed: (_mode, _context, reason) => { throw new Error(`Skitterer failed: ${reason}`); } } });
  for (const [index] of actors.entries()) made.setEnabled(index + 1, true);
  return { host: made, calls };
}

test('a row steps at 10 Hz, and at 30 Hz only with its written reason', () => {
  const slow = host({}), fast = host({ tick: 30, tickReason: 'a combo window is 50 ms' });
  for (let tick = 1; tick <= 60; tick++) { slow.host.step(tick); fast.host.step(tick); }
  expect(slow.calls.length).toBe(10);
  expect(fast.calls.length).toBe(30);
  expect(fast.calls.every(tick => tick % 2 === 0)).toBe(true);
});

test('30 Hz is refused without a reason, on an ABI 1 row, or under an external runner', () => {
  expect(() => host({ tick: 30 })).toThrow('fast sim rate');
  expect(() => host({ tick: 10, tickReason: 'x' })).toThrow('fast sim rate');
  expect(() => host({ tick: 30, tickReason: 'x', abi: '1.0' })).toThrow();
  expect(() => host({ tick: 30, tickReason: 'x' }, { externalDivisor: 6 })).toThrow('fast sim rate');
});

test('only an inputs row takes seats and edges, and an ABI 1 row cannot ask for them', () => {
  const plain = host({});
  expect(() => { plain.host.seat(1, []); }).toThrow('input edges');
  expect(() => { plain.host.input(1, []); }).toThrow('input edges');
  expect(() => host({ inputs: true, abi: '1.0' })).toThrow();
});
