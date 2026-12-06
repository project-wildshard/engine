// WASM-HOST H14 (W12): the bench lines a page's frames up with its worker's ticks by time, whole or by module.
import { expect, test } from 'vitest';
// @ts-expect-error -- a script module with no declarations
import { frameTotals, helperPage, joinSplits, quantile, splitMeans, summarize } from '../src/scripts/script-frames-sim.mjs';

test("a frame's total is its own script time and the ticks that ended inside it", () => {
  const page = { origin: 1000, at: [0, 16, 32, 48], ms: [9, 0.2, 0.3, 0.1], tags: { 'view.a': [9, 0.1, 0.2, 0], 'view.b': [0, 0.1, 0.1, 0.1] } };
  const worker = { origin: 990, at: [5, 20, 25, 40, 70], ms: [7, 0.4, 0.5, 0.6, 9], tags: { 'sim.a': [7, 0.4, 0, 0.6, 9], 'sim.b': [0, 0, 0.5, 0, 0] } };
  // frames end at 1016, 1032, 1048; ticks at 995 (before the first interval), 1010, 1015 | 1030 | 1060 (after)
  const all = frameTotals(page, worker, null);
  expect(all.pageOnly).toEqual([0.2, 0.3, 0.1]);
  expect(all.workerOnly.map((v: number) => Number(v.toFixed(3)))).toEqual([0.9, 0.6, 0]);
  const a = frameTotals(page, worker, ['view.a', 'sim.a']);
  expect(a.totals.map((v: number) => Number(v.toFixed(3)))).toEqual([0.5, 0.8, 0]);
  expect(frameTotals(page, null, null).workerOnly).toEqual([0, 0, 0]);
});

test("a group's tag takes every module under it: a decision row's bindings, never a sibling row's", () => {
  const page = { origin: 0, at: [0, 16, 32], ms: [0, 0.3, 0.3], tags: { 'ring-a.view': [0, 0.1, 0.1], 'ring-ab.view': [0, 0.2, 0.2] } };
  const worker = { origin: 0, at: [10, 20], ms: [0.6, 0.6], tags: { 'ring-a.decision.actor.body0': [0.1, 0.1], 'ring-a.decision.actor.body1': [0.2, 0.2], 'ring-b.decision.actor.body0': [0.3, 0.3] } };
  expect(frameTotals(page, worker, ['ring-a.decision', 'ring-a.view']).totals.map((v: number) => Math.round(v * 10) / 10)).toEqual([0.4, 0.4]);
});

test('quantiles are nearest-rank and the summary counts frames over 1 ms', () => {
  expect(quantile([5, 1, 4, 2, 3], 0.5)).toBe(3);
  expect(quantile(Array.from({ length: 100 }, (_, i) => i + 1), 0.99)).toBe(99);
  expect(quantile([], 0.5)).toBe(null);
  const s = summarize({ totals: [0.5, 1.5, 0.2], pageOnly: [0.1, 1, 0.1], workerOnly: [0.4, 0.5, 0.1] });
  expect(s.total).toMatchObject({ frames: 3, max: 1.5, over1ms: 1 });
});

test('the frame split sums its drains and reads as ms per frame, and none when the panel owned it', () => {
  const a = { frames: 2, update: 6, render: 4, buckets: { physics: 3, animals: 1 }, subs: { pose: 0.5 }, other: { mixer: 2 } };
  const b = { frames: 2, update: 2, render: 4, buckets: { physics: 1, animals: 1 }, subs: { pose: 0.5 }, other: { mixer: 2, sky: 1 } };
  expect(splitMeans(joinSplits([a, b]))).toEqual({ frames: 4, update: 2, render: 2, buckets: { physics: 1, animals: 0.5 }, subs: { pose: 0.25 }, other: { mixer: 1, sky: 0.25 } });
  expect(joinSplits([a, null])).toBeNull();
  expect(splitMeans(null)).toBeNull();
});

test('only a preview this machine serves gets a helper page; a hosted base enters through the title', () => {
  expect(helperPage('https://play.wildshard.io/', 'nalati-grasslands')).toBeNull();
  expect(helperPage('http://127.0.0.1:1/', 'nalati-grasslands')).toBeNull();
});
