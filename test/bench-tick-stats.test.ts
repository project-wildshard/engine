import { expect, test } from 'vitest';
import { VERDICT, abba, across, compareVerdict, median, relativeMad, summarize, verdictLine } from '../src/scripts/bench/tick-stats.mjs';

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

// ENGINE-BENCHMARKS EB16: the compare's fixed verdict policy on fixture pairs.
const side = (p50: number, digest = 'd', wireBytes = 7) => ({ p50, digest, wireBytes });
const pairs = (a: readonly number[], b: readonly number[]) => a.map((value, index) => ({ a: side(value), b: side(b[index] ?? NaN) }));

test('ABBA order: each pair adjacent, sides alternating first', () => {
  expect(abba(5)).toEqual([['A', 'B'], ['B', 'A'], ['A', 'B'], ['B', 'A'], ['A', 'B']]);
  expect(VERDICT).toEqual({ floor: 0.02, noiseTimes: 3, agree: 4, pairs: 5 });
});

test('the line is max(2 %, 3 x noise)', () => {
  expect(verdictLine(0)).toBe(0.02);
  expect(verdictLine(0.005)).toBe(0.02);
  expect(verdictLine(0.01)).toBeCloseTo(0.03, 10);
});

test('A against A reads no change; 1 ms on a 2 ms tick reads slower 5 of 5', () => {
  const a = [2.00, 2.01, 1.99, 2.00, 2.02];
  expect(compareVerdict(pairs(a, [2.01, 1.99, 2.00, 2.02, 2.00])).verdict).toBe('no change');
  const slow = compareVerdict(pairs(a, a.map(value => value + 1)));
  expect(slow.verdict).toBe('slower');
  expect(slow.agree).toBe(5);
  expect(slow.ratio).toBeCloseTo(1.5, 2);
  expect(compareVerdict(pairs(a.map(value => value + 1), a)).verdict).toBe('faster');
});

test('past the line but only 3 of 5 pairs agree: no change', () => {
  const result = compareVerdict(pairs([2, 2, 2, 2, 2], [2.2, 2.2, 2.2, 1.9, 1.9]));
  expect(result.ratio).toBeCloseTo(1.1, 10);
  expect(result.verdict).toBe('no change');
  expect(result.agree).toBe(3);
});

test('4 of 5 agree but the median ratio is inside the line: no change', () => {
  expect(compareVerdict(pairs([2, 2, 2, 2, 2], [2.02, 2.02, 2.02, 2.02, 1.9])).verdict).toBe('no change');
});

test('noisy pair ratios raise the line: 5 % slower with 2 % pair noise is no change', () => {
  const a = [2, 2, 2, 2, 2], b = [2.10, 2.06, 2.14, 2.10, 2.18];
  const result = compareVerdict(pairs(a, b));
  expect(result.ratio).toBeCloseTo(1.05, 10);
  expect(result.noise).toBeCloseTo(0.02 / 1.05, 10);
  expect(result.line).toBeCloseTo(0.06 / 1.05, 10);
  expect(result.verdict).toBe('no change');
});

test('D7: a host that swings run medians 2x between pairs still reads a steady 25 % slower', () => {
  const a = [3.7, 7.6, 4.2, 6.1, 5.0], b = a.map(value => value * 1.25);
  const result = compareVerdict(pairs(a, b));
  expect(result.runNoise).toBeGreaterThan(0.2);
  expect(result.noise).toBeCloseTo(0, 10);
  expect(result.line).toBe(0.02);
  expect(result.verdict).toBe('slower');
  expect(compareVerdict(pairs(a, a.map(value => value * 1.01))).verdict).toBe('no change');
});

test('different digests or wire bytes read not the same work, however fast', () => {
  const a = [2, 2, 2, 2, 2];
  expect(compareVerdict(a.map(value => ({ a: side(value), b: side(value / 2, 'other') }))).verdict).toBe('not the same work');
  expect(compareVerdict(a.map(value => ({ a: side(value), b: side(value / 2, 'd', 8) }))).verdict).toBe('not the same work');
  expect(() => compareVerdict([])).toThrow('no pairs');
});
