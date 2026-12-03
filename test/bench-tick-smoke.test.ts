// oxlint-disable-next-line import/no-nodejs-modules -- The bench is a script: this runs it as a lane does.
import { execFileSync } from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- The bench writes its report to a file.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The report goes in the system temp folder.
import { tmpdir } from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- The report goes in the system temp folder.
import { join } from 'node:path';
import { expect, test } from 'vitest';

// ENGINE-BENCHMARKS EB15: `tick.mjs --smoke` end to end on a pinned product: it builds the checkout's bundle, runs two fresh
// processes of 10 warm and 60 timed ticks, and both did the same work (one digest, one wire byte count).
test('the tick bench smoke: two fresh runs of 60 ticks do the same work', () => {
  const folder = mkdtempSync(join(tmpdir(), 'bench-tick-')), out = join(folder, 'report.json');
  try {
    execFileSync(process.execPath, ['src/scripts/bench/tick.mjs', 'sunscar-dunes', '--smoke', '--out', out], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 25_000 });
    const report = JSON.parse(readFileSync(out, 'utf8')) as { ticks: number; summary: { runs: number; sameWork: boolean; median: number; digests: string[] }; runs: { samples: number[]; moved: number }[] };
    expect(report.ticks).toBe(60);
    expect(report.summary.runs).toBe(2);
    expect(report.summary.sameWork).toBe(true);
    expect(report.summary.digests[0]).toMatch(/^[0-9a-f]{64}$/u);
    expect(report.summary.median).toBeGreaterThan(0);
    for (const run of report.runs) expect(run.samples).toHaveLength(60);
  } finally { rmSync(folder, { recursive: true, force: true }); }
}, 30_000);
