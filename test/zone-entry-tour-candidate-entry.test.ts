import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { tourDied } from '../src/scripts/page-release/staging-deploy.mjs';

// Meta FAST-ENGINE-RELEASE FER14: v0.1.110's go-live held twice because the candidate tour's import of
// staging-qa-candidate.mjs reaches zone-entry-tour.mjs again through flow.mjs. Under a top-level await of main()
// that cycle never settled: Node quit with exit 13 and no verdict. The candidate path must reach its own refusal.
test('the candidate tour reaches its own refusal instead of a stuck import', () => {
  const root = mkdtempSync(join(tmpdir(), 'fer14-root-')), out = mkdtempSync(join(tmpdir(), 'fer14-out-'));
  try {
    const run = spawnSync(process.execPath, ['src/scripts/zone-entry-tour.mjs', `--out=${out}`, `--expected-build=${'a'.repeat(40)}`,
      '--candidate=https://00000000-wildshard-play-staging.wildshard.workers.dev', `--root=${root}`],
    { encoding: 'utf8', timeout: 60_000, env: { ...process.env, BROWSER: 'none' } });
    expect(run.stderr).not.toContain('unsettled top-level await');
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('HOLD zone-entry:');
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
}, 90_000);

test('a tour that dies without a verdict says how, never a made-up leg', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fer14-log-'));
  try {
    const log = join(dir, 'zone-entry.log');
    writeFileSync(log, 'Warning: Detected unsettled top-level await at file:///x/zone-entry-tour.mjs:1062\n  try {\n\n');
    expect(tourDied(13, log)).toBe('The zone-entry tour exited 13 without a verdict: Warning: Detected unsettled top-level await at file:///x/zone-entry-tour.mjs:1062');
    writeFileSync(log, 'J476 zone-entry seed 1\nHOLD zone-entry: Browser admission exceeded five minutes; holders: 1\n');
    expect(tourDied(1, log)).toBe('The zone-entry tour exited 1 without a verdict: HOLD zone-entry: Browser admission exceeded five minutes; holders: 1');
    expect(tourDied(null, join(dir, 'missing.log'))).toBe('The zone-entry tour could not start: no output');
    expect(tourDied(1, log)).not.toContain('driftwood-isle -> far-reach');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
