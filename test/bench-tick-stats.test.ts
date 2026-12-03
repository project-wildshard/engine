import { expect, test } from 'vitest';
import { across, median, relativeMad, summarize } from '../src/scripts/bench/tick-stats.mjs';

// ENGINE-BENCHMARKS EB15: the Node tick bench's arithmetic on fixture arrays.
test('one run: nearest-rank percentiles as the room proof reads them, and the mean', () => {
  const samples = Array.from({ length: 100 }, (_, index) => 100 - index);
  expect(summarize(samples)).toEqual({ p50: 51, p95: 96, p99: 100, mean: 50.5, max: 100, count: 100 });
  expect(() => summarize([])).toThrow('no timed ticks');
});

test('noise is the relative MAD of run medians: one slow run moves neither it nor the centre', () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 3, 2])).toBe(2.5);
  expect(relativeMad([10, 10, 10])).toBe(0);
  expect(relativeMad([9, 10, 11, 10, 10])).toBeCloseTo(0, 10);
  expect(relativeMad([9, 10, 11])).toBeCloseTo(0.1, 10);
  const calm = [1.00, 1.01, 0.99, 1.02, 0.98], spiked = [1.00, 1.01, 0.99, 1.02, 9.00];
  expect(median(spiked)).toBe(1.01);
  expect(relativeMad(spiked)).toBeCloseTo(0.01 / 1.01, 10);
  expect(relativeMad(calm)).toBeCloseTo(0.01, 10);
});

test('across runs: the same work is one digest and one byte count', () => {
  const run = (p50: number, digest = 'd', wireBytes = 7) => ({ p50, digest, wireBytes });
  expect(across([run(2), run(4), run(3)])).toEqual({ runs: 3, median: 3, noise: 1 / 3, sameWork: true, digests: ['d'], wireBytes: [7] });
  expect(across([run(2), run(2, 'e')]).sameWork).toBe(false);
  expect(across([run(2), run(2, 'd', 8)]).sameWork).toBe(false);
});
