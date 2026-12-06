// WASM-HOST H14 (W12): a thread's script time per frame or tick, split by module, as a bench drains it.
import { expect, test } from 'vitest';
import { ScriptSamples, inScript, takeScriptEntries, takeScriptMs } from '../src/shared/engine/script/scriptClock';

const spin = (ms: number): void => { const until = performance.now() + ms; while (performance.now() < until) { /* busy */ } };

test('each sample takes its thread\'s script time, and each tag its outermost share, aligned by sample', () => {
  takeScriptMs(); takeScriptEntries();
  const samples = new ScriptSamples(8);
  inScript(() => { spin(2); inScript(() => { spin(1); }, 'inner'); }, 'a');
  samples.record(10);
  samples.record(20);
  inScript(() => { spin(1); }, 'b');
  inScript(() => { spin(1); });
  samples.record(30);
  const { at, ms, tags } = samples.drain();
  expect(at).toEqual([10, 20, 30]);
  expect(ms[0]).toBeGreaterThanOrEqual(3); expect(ms[1]).toBe(0); expect(ms[2]).toBeGreaterThanOrEqual(2);
  expect(Object.keys(tags).sort()).toEqual(['a', 'b']); // a nested tag books nothing of its own
  expect(tags['a']?.length).toBe(3); expect(tags['b']).toEqual([0, 0, expect.any(Number)]);
  expect(tags['a']?.[0]).toBeGreaterThanOrEqual(3); expect(tags['b']?.[2]).toBeLessThan(ms[2] ?? 0);
  expect(samples.drain()).toEqual({ at: [], ms: [], tags: {} });
});

test('past its capacity the oldest samples go, their tags with them', () => {
  const samples = new ScriptSamples(2);
  inScript(() => { spin(1); }, 'a'); samples.record(1);
  samples.record(2);
  inScript(() => { spin(1); }, 'b'); samples.record(3);
  const { at, tags } = samples.drain();
  expect(at).toEqual([2, 3]);
  expect(tags['a']).toEqual([0, 0]); expect(tags['b']?.[0]).toBe(0); expect(tags['b']?.[1]).toBeGreaterThan(0);
});
