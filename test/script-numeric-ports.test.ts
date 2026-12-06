// WASM-HOST H13: each ported numeric script (fixtures/numeric-ports: the pastel-plain and ink-cel-valley door, item
// hook and idle client script, from sharddev) makes the same effect records on ABI v2 as its ABI v0 source did, call
// for call, over the same inputs, events and parameter answers.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ScriptHost } from '../src/shared/engine/script/host';
import { ScriptWorld, type ScriptEffect, type EffectTransaction } from '../src/shared/engine/script/effects';
import { frozenLegacyGuest, numericGuest } from './fixtures/sdk-built/scriptGuests';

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
const ticks = (row: (tick: number) => number[]): number[][] => Array.from({ length: 240 }, (_, tick) => row(tick));

test.each([
  { name: 'door', pages: 2, parameters: [], inputs: ticks(tick => [tick, 1 / 60, 0, 1, 0, 0, 0, 0, tick % 3 === 0 ? 1 : 0]), events: (tick: number) => tick % 5 === 0 ? [201, 1, 0, 0, 0, 0] : tick % 7 === 0 ? [9, 1, 0, 0, 0, 0] : [] },
  { name: 'items', pages: 64, parameters: [], inputs: ticks(tick => [tick, 1 / 60, tick % 5, tick % 2 === 0 ? 1001 : 1002, tick % 3, 0]), events: () => [] },
  ...[0, 1, 2].map(style => ({ name: 'idle', pages: 2, parameters: [style, 0.06, 1.6, style === 1 ? 7 : 0],
    inputs: ticks(tick => [tick, 2 / 60, tick < 200 ? 1 : 0, 1, 3.5, 0, -2.25, 0]), events: () => [] })),
])('$name makes the same effects on ABI v2 as on ABI v0', async ({ name, pages, parameters, inputs, events }) => {
  const v0 = await run(await frozenLegacyGuest(source(`${name}.v0`), { maximumPages: pages }), inputs, events, parameters);
  const v2 = await run(await numericGuest(name, { [`${name}.ts`]: source(`${name}.v2`) }), inputs, events, parameters);
  expect(v2).toEqual(v0);
  expect(v0.some(call => call.length > 0)).toBe(true);
});
