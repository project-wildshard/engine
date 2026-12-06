// WASM-HOST H21 (W26): the server's script budget. Modules of one divisor run on their own ticks, and every guest
// entry is metered, so a cell's reading carries its script time per tick.
import { expect, test, vi } from 'vitest';
import { scriptOrdinalV2, seatCadenceStart } from '../src/server/engine/script/scriptStagger';
import { inScript, scriptEnter, scriptLeave, takeScriptEntries, takeScriptMs } from '../src/shared/engine/script/scriptClock';
import { scriptReading } from '../src/server/host/dedicated/cellHost';
import { spawnV2Cell } from './fixtures/spawnV2Cell';

// state: 0 the absolute tick of its last call, 1 its calls
const PROGRAM = `import * as ws from './sdk/as/wsV2';export function onBinding():void{ws.setState(0,ws.absoluteTick(ws.currentTick()));ws.setState(1,ws.state(1)+1.0);}`;

test('two modules of one divisor run on different ticks, each on its own ordinal', async () => {
  const steps = ['c', 'a'], phases = steps.map(step => scriptOrdinalV2(step) % 6);
  expect(phases[0]).not.toBe(phases[1]);
  const { host, state } = await spawnV2Cell(PROGRAM, ['at', 'calls'] as const, steps);
  try {
    for (let tick = 0; tick < 61; tick++) host.step();
    const [first, second] = [state(0), state(1)];
    expect(first.calls).toBeGreaterThanOrEqual(9); expect(second.calls).toBeGreaterThanOrEqual(9);
    expect(first.at % 6).toBe(phases[0]); expect(second.at % 6).toBe(phases[1]);
    expect(first.at).not.toBe(second.at);
  } finally { host.dispose(); }
});

test('the ordinal is the declared identity, not a load order', () => {
  expect(scriptOrdinalV2('nalati.herd')).toBe(scriptOrdinalV2('nalati.herd'));
  const spread = new Set(Array.from({ length: 60 }, (_, i) => scriptOrdinalV2(`step.${String(i)}`) % 6));
  expect(spread.size).toBe(6);
});

test('the script clock counts nested guest entries once and resets on each take', () => {
  // a stepped clock: CI's loaded runners made a spun wall clock overshoot its bound (engine run 47603772020)
  let now = 0;
  const clock = vi.spyOn(globalThis.performance, 'now').mockImplementation(() => now);
  try {
    takeScriptMs();
    inScript(() => { now += 2; scriptEnter(); now += 2; scriptLeave(); now += 1; });
    now += 3; // host time between entries is not script time
    expect(takeScriptMs()).toBe(5);
    expect(takeScriptMs()).toBe(0);
    // an entry still open counts up to the take, and the rest after it
    scriptEnter(); now += 4; expect(takeScriptMs()).toBe(4); now += 1; scriptLeave();
    expect(takeScriptMs()).toBe(1);
  } finally { clock.mockRestore(); }
});

test('a guest step on a real host is metered', async () => {
  const { host } = await spawnV2Cell(PROGRAM, ['at', 'calls'] as const, ['c']);
  try {
    takeScriptMs(); for (let tick = 0; tick < 12; tick++) host.step();
    expect(takeScriptMs()).toBeGreaterThan(0);
  } finally { host.dispose(); }
});

test('a cell reading reports mean, p99 and max script ms per tick', () => {
  const ticks = Array.from({ length: 100 }, (_, i) => (i === 99 ? 5 : 0.1));
  expect(scriptReading(ticks)).toEqual({ mean: expect.closeTo(0.149, 3), p99: 5, max: 5 });
  expect(scriptReading([])).toEqual({ mean: 0, p99: 0, max: 0 });
});

test('the clock counts outermost guest entries, and a reading their spread and its steady ticks', () => {
  takeScriptEntries();
  scriptEnter(); scriptEnter(); scriptLeave(); scriptLeave(); inScript(() => undefined);
  expect(takeScriptEntries()).toBe(2);
  expect(takeScriptEntries()).toBe(0);
  takeScriptMs();
  // a tick its thread spent off its core (not steady) leaves the steady p99: the box's cores are its own
  const ticks = Array.from({ length: 100 }, (_, i) => (i === 99 ? 5 : 0.1)), calls = ticks.map((_, i) => (i % 6 === 0 ? 30 : 10));
  const steady = ticks.map((_, i) => i !== 99);
  expect(scriptReading(ticks, calls, steady)).toEqual({ mean: expect.closeTo(0.149, 3), p99: 5, max: 5, calls: expect.closeTo(13.4, 3), callsP99: 30,
    steadyP99: 0.1, steadyShare: 0.99 });
});

test('seats that start together take turns over the six steps of a 10 Hz cadence', () => {
  const firstFires: number[] = [];
  for (let seat = 0; seat < 60; seat++) {
    // a 100 ms gate stepped at 60 Hz, as the per-seat hosts run it, from the tick the seat starts on
    let elapsed = seatCadenceStart(`gate:player-${String(seat)}`, 1000), tick = 1000;
    for (;;) { tick++; elapsed += 1 / 60; if (elapsed >= 0.1 - 1e-9) break; }
    firstFires.push(tick % 6);
    expect(tick - 1000).toBeGreaterThanOrEqual(1); expect(tick - 1000).toBeLessThanOrEqual(6);
  }
  // every step takes some seats, none takes most of them
  const perStep = [0, 1, 2, 3, 4, 5].map(step => firstFires.filter(fire => fire === step).length);
  expect(Math.min(...perStep)).toBeGreaterThan(3); expect(Math.max(...perStep)).toBeLessThan(20);
  // a seat's start is its identity and the tick alone: a resumed room starts it where the live one would
  expect(seatCadenceStart('gate:player-7', 1003)).toBe(seatCadenceStart('gate:player-7', 1003));
  // and it keeps its turn whatever tick it starts on: its first projection lands on the same step
  const fire = (start: number): number => { let elapsed = seatCadenceStart('gate:player-7', start), tick = start; for (;;) { tick++; elapsed += 1 / 60; if (elapsed >= 0.1 - 1e-9) return tick % 6; } };
  expect(fire(2000)).toBe(fire(2003));
});
