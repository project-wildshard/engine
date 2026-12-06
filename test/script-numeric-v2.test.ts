// WASM-HOST H13: ScriptHost runs a numeric script compiled for ABI v2 (a script-lane binding, item hook or director):
// the same call, effects, queries, failures and checkpoints as ABI v0, with 16 state slots for its continuation.
import { expect, test } from 'vitest';
import { ScriptHost } from '../src/shared/engine/script/host';
import { ScriptWorld } from '../src/shared/engine/script/effects';
import { numericGuest } from './fixtures/sdk-built/scriptGuests';

const COUNTER = `import * as n from './sdk/as/wsNumeric';
export function onTick(): void {
  const count = n.state(0) + 1.0; n.setState(0, count);
  const answers = n.query(410, 1);
  const parameter = answers > 0 ? n.reply(0) : 0.0;
  n.effect(1, 1, count, 0, 0);
  n.effect(1, 2, parameter + f64(n.events()) + n.input(4), 0, 0);
  if (n.input(4) == 9) unreachable();
}
`;
async function fixture() {
  const bytes = await numericGuest('counter', {'counter.ts': COUNTER});
  const world = new ScriptWorld({ fields: { 1: [0, 100], 2: [0, 100] }, archetypes: [], events: [9], maxEntities: 1 },
    [{ id: 1, name: 'owner', position: [0, 0, 0], fields: { 1: 0, 2: 0 }, frozen: false, interactive: true }]);
  const queries: number[][] = [];
  const host = new ScriptHost({ world, query: (kind, request) => { queries.push([kind, ...request]); return kind === 410 ? [7] : []; }, development: true, toast: () => {} });
  host.install('counter', bytes);
  return { host, world, queries };
}
const fields = (world: ScriptWorld): unknown => world.state().find(row => row.id === 1)?.fields;

test('an ABI v2 numeric module keeps state, answers queries and commits effects like ABI v0', async () => {
  const { host, world, queries } = await fixture();
  for (let tick = 0; tick < 3; tick++) {
    host.beginTick(tick);
    const result = host.call('counter', 1, [tick, 1 / 60, 0, 1, 2], tick === 2 ? [9, 1, 0, 0, 0, 0] : []);
    expect(result.ok).toBe(true);
    expect(fields(world)).toEqual({ 1: tick + 1, 2: 7 + 2 + (tick === 2 ? 1 : 0) });
  }
  expect(queries).toEqual([[410, 1, 0, 0, 0, 0, 0, 0, 0], [410, 1, 0, 0, 0, 0, 0, 0, 0], [410, 1, 0, 0, 0, 0, 0, 0, 0]]);
});

test('a trap keeps the committed state and counts one failure; checkpoints carry the slots, a v0 memory restarts them', async () => {
  const { host, world } = await fixture();
  host.beginTick(0); expect(host.call('counter', 1, [0, 1 / 60, 0, 1, 0]).ok).toBe(true);
  const saved = host.checkpoint();
  host.beginTick(1); expect(host.call('counter', 1, [1, 1 / 60, 0, 1, 9]).ok).toBe(false);
  expect(host.failureCount).toBe(1); expect(fields(world)).toEqual({ 1: 1, 2: 7 });
  host.resume('counter', 1);
  host.beginTick(2); host.call('counter', 1, [2, 1 / 60, 0, 1, 0]); expect(fields(world)).toEqual({ 1: 2, 2: 7 });

  host.restoreState(saved);
  host.beginTick(3); host.call('counter', 1, [3, 1 / 60, 0, 1, 0]); expect(fields(world)).toEqual({ 1: 2, 2: 7 });
  // W17: an old ABI v0 module memory never migrates; the v2 module starts its state over.
  host.restoreState({ ...saved, modules: saved.modules.map(row => ({ ...row, memory: new Array<number>(65536).fill(0) })) });
  host.beginTick(4); host.call('counter', 1, [4, 1 / 60, 0, 1, 0]); expect(fields(world)).toEqual({ 1: 1, 2: 7 });
});
