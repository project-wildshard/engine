// ENGINE-BENCHMARKS EB15 and EB16: the Node tick bench's arithmetic, pure, so test/bench-tick-stats.test.ts pins it on fixture
// arrays. One run is the 1,800 timed ticks of one fresh process; across runs the centre is the median of run medians and the
// noise is their relative median absolute deviation (MAD / median), a spread one slow run can't move. EB16's compare verdict
// policy is fixed here and nowhere else.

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

/** EB16's fixed policy: a verdict needs the median pair ratio past this line and `agree` of every `pairs` pairs agreeing.
 * The noise is the spread of the pair ratios (D7), not of the run medians: hosted macOS swings a run median by 2x between
 * runs of the same code, but both runs of a pair swing together, so their ratio stays steady. */
export const VERDICT = /** @type {const} */ ({ floor: 0.02, noiseTimes: 3, agree: 4, pairs: 5 });
/** The line a pair ratio must pass: max(2 %, 3 × the pair ratios' noise). @param {number} noise */
export const verdictLine = noise => Math.max(VERDICT.floor, VERDICT.noiseTimes * noise);

/** The ABBA order of `pairs` pairs: A B, B A, A B, ... (each pair's two runs adjacent, so a drifting host cancels).
 * @param {number} pairs @returns {('A' | 'B')[][]} */
export function abba(pairs) {
  return Array.from({ length: pairs }, (_, index) => /** @type {('A' | 'B')[]} */ (index % 2 === 0 ? ['A', 'B'] : ['B', 'A']));
}

/**
 * EB16's verdict on paired runs. Each pair's ratio is B's run median over A's (above 1: B is slower). Different digests or wire
 * byte counts between A and B read `not the same work`, whatever the clock says. Else **slower** when the median ratio is past
 * 1 + line and 4 of 5 pairs (in that proportion) read above 1, **faster** when it is below 1 - line and as many read below 1,
 * and **no change** otherwise. The noise is the relative MAD of the pair ratios (ENGINE-BENCHMARKS D7, Jake's "2+3"); `runNoise`,
 * the larger of A's and B's own relative MAD across their runs, is reported only.
 * @param {readonly { a: { p50: number, digest: string, wireBytes: number }, b: { p50: number, digest: string, wireBytes: number } }[]} pairs
 * @returns {{ verdict: 'faster' | 'slower' | 'no change' | 'not the same work', ratio: number, line: number, noise: number, runNoise: number, ratios: number[], agree: number }}
 */
export function compareVerdict(pairs) {
  if (pairs.length === 0) throw new Error('a compare with no pairs');
  const ratios = pairs.map(pair => pair.b.p50 / pair.a.p50), ratio = median(ratios);
  const a = across(pairs.map(pair => pair.a)), b = across(pairs.map(pair => pair.b)), runNoise = Math.max(a.noise, b.noise);
  const noise = relativeMad(ratios), line = verdictLine(noise);
  const same = a.sameWork && b.sameWork && a.digests[0] === b.digests[0] && a.wireBytes[0] === b.wireBytes[0];
  const above = ratios.filter(value => value > 1).length, below = ratios.filter(value => value < 1).length;
  const need = Math.ceil(pairs.length * VERDICT.agree / VERDICT.pairs);
  if (!same) return { verdict: 'not the same work', ratio, line, noise, runNoise, ratios, agree: 0 };
  if (ratio > 1 + line && above >= need) return { verdict: 'slower', ratio, line, noise, runNoise, ratios, agree: above };
  if (ratio < 1 - line && below >= need) return { verdict: 'faster', ratio, line, noise, runNoise, ratios, agree: below };
  return { verdict: 'no change', ratio, line, noise, runNoise, ratios, agree: Math.max(above, below) };
}
