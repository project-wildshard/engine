// oxlint-disable-next-line import/no-nodejs-modules -- The counting build is checked against the shipped v2 module bytes.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { admitScriptV2 } from '@wildshard/format/scriptAdmissionV2';
import { countingBuildV2 } from './fixtures/v2Count';
import { meterV2 } from './fixtures/v2Meter';
import { v2SplitCosts } from './fixtures/v2Split';
import { v2LaneCosts } from './fixtures/v2Path';
import { builtFolder } from './fixtures/engine-lift/folder';

// WASM-HOST H2b: src/scripts/wasm-fuel-ratio.ts reads v2's over-billing (fuel charged / instructions executed) by running
// each shipped module's counting build in the engine's own hosts. That reading is only true if the counting build charges
// exactly what the admitted bytes charge, counts every instruction once, and is the module the host instantiates.
const FUEL = 2_000_000;
const pins = (JSON.parse(readFileSync('test/pins/shardfiles.json', 'utf8')) as { shards: readonly { slug: string }[] }).shards.map(pin => pin.slug);
const shipped = pins.flatMap(slug => {
  const wasm = `${builtFolder(slug)}/blobs/wasm`;
  if (!existsSync(wasm)) return [];
  return readdirSync(wasm).flatMap(name => {
    const bytes = Uint8Array.from(readFileSync(`${wasm}/${name}`));
    try { return [{ slug, name, bytes, admitted: admitScriptV2(bytes) }]; } catch { return []; }
  });
});

test('every shipped v2 module has a counting build that charges what it charges and counts what it runs', () => {
  expect(shipped.length).toBeGreaterThan(0);
  for (const { name, bytes, admitted } of shipped) {
    const run = (source: Uint8Array<ArrayBuffer>): { charged: number; counter: WebAssembly.ExportValue | undefined } => {
      const memory = new WebAssembly.Memory({ initial: admitted.initialPages, maximum: admitted.maximumPages });
      const instance = new WebAssembly.Instance(new WebAssembly.Module(source), { env: { memory } }), init = instance.exports['ws_init'];
      if (typeof init !== 'function') throw new Error(`${name}: no ws_init`);
      return { charged: FUEL - Number(init(1, 2, FUEL)), counter: instance.exports['__count'] };
    };
    const original = run(bytes), counted = run(countingBuildV2(bytes)), split = run(countingBuildV2(bytes, { costs: v2SplitCosts })), path = run(countingBuildV2(bytes, { costs: v2LaneCosts(admitted.lane) }));
    expect(counted.charged, name).toBe(original.charged);
    expect(counted.counter, name).toBeInstanceOf(WebAssembly.Global);
    const executed = Number((counted.counter as WebAssembly.Global).value);
    expect(executed, name).toBeGreaterThan(0);
    expect(executed, `${name}: precharges never under-bill`).toBeLessThanOrEqual(counted.charged);
    // the H2c candidate re-bills the same instructions, so it runs the same count, and never charges less than it runs
    expect(Number((split.counter as WebAssembly.Global).value), name).toBe(executed);
    expect(split.charged, `${name}: the split never under-bills`).toBeGreaterThanOrEqual(executed);
    // (no upper bound: a run re-entered in a loop can bill past its region's precharge; Nalati r14's module does, 12571
    // against 12358 at init, so "never more than regions" was the candidate's hope, not a law)
    // WASM-HOST H2c: longest paths and lane splits re-price the module, so it counts the same and never under-bills
    expect(Number((path.counter as WebAssembly.Global).value), name).toBe(executed);
    expect(path.charged, `${name}: the longest path never under-bills`).toBeGreaterThanOrEqual(executed);
    expect(path.charged, `${name}: the longest path never bills more than regions`).toBeLessThanOrEqual(counted.charged);
  }
});

test('the meter hands a host the counting build and logs each work call', () => {
  const first = shipped[0]; if (first === undefined) throw new Error('No shipped v2 module');
  const meter = meterV2(new Map([['m', first.bytes]]));
  try {
    const memory = new WebAssembly.Memory({ initial: first.admitted.initialPages, maximum: first.admitted.maximumPages });
    const instance = new WebAssembly.Instance(new WebAssembly.Module(first.bytes), { env: { memory } }), init = instance.exports['ws_init'];
    expect(instance.exports['__count']).toBeUndefined();
    if (typeof init !== 'function') throw new Error('No ws_init');
    const remaining = Number(init(1, 2, FUEL));
    const [call] = meter.calls.get('m') ?? [];
    expect(call?.entry).toBe('ws_init');
    expect(call?.charged).toBe(FUEL - remaining);
    expect(call?.executed).toBeGreaterThan(0);
    expect(call?.charges).toBeGreaterThan(0);
  } finally { meter.restore(); }
});
