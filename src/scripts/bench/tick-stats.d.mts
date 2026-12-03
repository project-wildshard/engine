/** ENGINE-BENCHMARKS EB15: the Node tick bench's arithmetic (tick-stats.mjs). */
export interface RunSummary { p50: number; p95: number; p99: number; mean: number; max: number; count: number }
export interface RunWork { p50: number; digest: string; wireBytes: number }
export function median(values: readonly number[]): number;
export function percentile(sorted: readonly number[], at: number): number;
export function summarize(samples: readonly number[]): RunSummary;
export function relativeMad(values: readonly number[]): number;
export function across(runs: readonly RunWork[]): { runs: number; median: number; noise: number; sameWork: boolean; digests: string[]; wireBytes: number[] };
