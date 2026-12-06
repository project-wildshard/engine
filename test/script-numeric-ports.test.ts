// WASM-HOST H13: each ported numeric script (fixtures/numeric-ports: a sample shard's door, item hook and idle client
// script, from sharddev) makes the same effect records on ABI v2 as its ABI v0 source did, call
// for call, over the same inputs, events and parameter answers.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ScriptHost } from '../src/shared/engine/script/host';
import { ScriptWorld, type ScriptEffect, type EffectTransaction } from '../src/shared/engine/script/effects';
import { numericGuest } from './fixtures/sdk-built/scriptGuests';
import { sha256 } from '../src/shared/game/plugin/moduleHash';

class RecordingWorld extends ScriptWorld {
  readonly calls: ScriptEffect[][] = [];
  /** The content handle the host writes into input 3 (an item hook's item entity). */
  handle = 1;
  override contentHandle(): number { return this.handle; }
  constructor() { super({ fields: {}, archetypes: [], events: [], maxEntities: 1 }, [{ id: 1, name: 'owner', position: [0, 0, 0], fields: {}, frozen: false, interactive: true }]); }
  override prepare(effects: readonly ScriptEffect[]): EffectTransaction {
    this.calls.push(effects.map(row => ({ ...row }))); return { spawns: 0, events: [], commit: () => {} };
  }
}
const source = (name: string): string => readFileSync(new URL(`./fixtures/numeric-ports/${name}.as`, import.meta.url), 'utf8');
async function run(bytes: Uint8Array, inputs: readonly (readonly number[])[], events: (tick: number) => number[], parameters: readonly number[]) {
  const world = new RecordingWorld();
  const host = new ScriptHost({ world, query: kind => kind === 410 ? parameters : [], development: true, toast: () => {} });
  host.install('script', bytes);
  for (const [tick, input] of inputs.entries()) { world.handle = input[3] ?? 1; host.beginTick(tick); expect(host.call('script', 1, input, events(tick)).ok).toBe(true); }
  return world.calls;
}
/** WASM-HOST H13: the sha256 of each ABI v0 source's effect records over these inputs, recorded before the engine stopped
 * running ABI v0 (keyed by script and its parameter answers). */
const V0_RECORDED: Readonly<Record<string, string>> = {
  'door:': 'b6fe358e9fc3fb6ac8191eb1a6f7b40f786880ca496c9fe97c5afeedbe3310c3',
  'items:': '393d96a557d3211996b62a8e9b9a8257c70282ad005902c7c691a284b3ffc3d1',
  'idle:0,0.06,1.6,0': '6f32fb1ae0d4d2504d280cd48ef5daf610450d29a8fde248c3552a3de339fb90',
  'idle:1,0.06,1.6,7': '21d58948dcaaf358631aa11cca6701be0cfdf047e22e838f691261bd1a7f990c',
  'idle:2,0.06,1.6,0': '3959a74d2bcdfa7680799db23bcea32873caa2bdc69d9e5fef87e9d121be188d',
};
const ticks = (row: (tick: number) => number[]): number[][] => Array.from({ length: 240 }, (_, tick) => row(tick));

test.each([
  { name: 'door', pages: 2, parameters: [], inputs: ticks(tick => [tick, 1 / 60, 0, 1, 0, 0, 0, 0, tick % 3 === 0 ? 1 : 0]), events: (tick: number) => tick % 5 === 0 ? [201, 1, 0, 0, 0, 0] : tick % 7 === 0 ? [9, 1, 0, 0, 0, 0] : [] },
  { name: 'items', pages: 64, parameters: [], inputs: ticks(tick => [tick, 1 / 60, tick % 5, tick % 2 === 0 ? 1001 : 1002, tick % 3, 0]), events: () => [] },
  ...[0, 1, 2].map(style => ({ name: 'idle', pages: 2, parameters: [style, 0.06, 1.6, style === 1 ? 7 : 0],
    inputs: ticks(tick => [tick, 2 / 60, tick < 200 ? 1 : 0, 1, 3.5, 0, -2.25, 0]), events: () => [] })),
])('$name makes the same effects on ABI v2 as on ABI v0', async ({ name, parameters, inputs, events }) => {
  const v2 = await run(await numericGuest(name, { [`${name}.ts`]: source(`${name}.v2`) }), inputs, events, parameters);
  expect(sha256(new TextEncoder().encode(JSON.stringify(v2)))).toBe(V0_RECORDED[`${name}:${parameters.join(',')}`]);
  expect(v2.some(call => call.length > 0)).toBe(true);
});
