// ENGINE-BENCHMARKS EB15: the Node tick bench's arithmetic, pure, so test/bench-tick-stats.test.ts pins it on fixture
// arrays. One run is the 1,800 timed ticks of one fresh process; across runs the centre is the median of run medians and the
// noise is their relative median absolute deviation (MAD / median), a spread one slow run can't move.

/** @param {readonly number[]} values @returns {number} the median (the mean of the middle two for an even count) */
export function median(values) {
  if (values.length === 0) throw new Error('median of nothing');
  const sorted = values.slice().sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? /** @type {number} */ (sorted[middle]) : (/** @type {number} */ (sorted[middle - 1]) + /** @type {number} */ (sorted[middle])) / 2;
}
/** The nearest-rank percentile the room proof uses (test/fixtures/roomTick.ts `percentile`). @param {readonly number[]} sorted @param {number} at */
export const percentile = (sorted, at) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * at))] ?? Infinity;

/** @typedef {{ p50: number, p95: number, p99: number, mean: number, max: number, count: number }} RunSummary */
/** One run's ticks. @param {readonly number[]} samples @returns {RunSummary} */
export function summarize(samples) {
  if (samples.length === 0) throw new Error('a run with no timed ticks');
  const sorted = samples.slice().sort((a, b) => a - b);
  return { p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95), p99: percentile(sorted, 0.99), mean: sorted.reduce((sum, ms) => sum + ms, 0) / sorted.length,
    max: /** @type {number} */ (sorted.at(-1)), count: sorted.length };
}
/** Relative MAD: median(|x - median|) / median; 0 for one value. @param {readonly number[]} values */
export function relativeMad(values) {
  const centre = median(values);
  return centre === 0 ? 0 : median(values.map(value => Math.abs(value - centre))) / centre;
}
/** Across runs: the median of run medians, the noise, and whether every run did the same work (one digest, one wire count).
 * @param {readonly { p50: number, digest: string, wireBytes: number }[]} runs */
export function across(runs) {
  const medians = runs.map(run => run.p50), digests = [...new Set(runs.map(run => run.digest))], wire = [...new Set(runs.map(run => run.wireBytes))];
  return { runs: runs.length, median: median(medians), noise: relativeMad(medians), sameWork: digests.length === 1 && wire.length === 1, digests, wireBytes: wire };
}
