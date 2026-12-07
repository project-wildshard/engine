import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

const script = resolve(import.meta.dirname, '../scripts/ci-playwright-install.sh');

/** Run the install with a fake pnpm that logs its arguments; `withDeps` is what its --with-deps half does. */
function install(withDeps) {
  const root = mkdtempSync(join(resolve(import.meta.dirname, '../..'), 'tmp/ci-playwright-install-'));
  try {
    const bin = join(root, 'bin'), log = join(root, 'calls.log');
    mkdirSync(bin);
    writeFileSync(join(bin, 'pnpm'), `#!/usr/bin/env bash\necho "$*" >> "${log}"\ncase "$*" in *--with-deps*) ${withDeps};; esac\n`);
    chmodSync(join(bin, 'pnpm'), 0o755);
    const started = Date.now();
    const run = spawnSync('bash', [script, '--only-shell', 'chromium'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, WS_PLAYWRIGHT_DEPS_SECONDS: '1' } });
    return { status: run.status, out: run.stdout, seconds: (Date.now() - started) / 1000, calls: readFileSync(log, 'utf8').trim().split('\n') };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test('a fast --with-deps install is the only install', () => {
  const run = install('exit 0');
  expect(run.status).toBe(0);
  expect(run.calls).toEqual(['exec playwright install --with-deps --only-shell chromium']);
});

test('a failed --with-deps install falls back to the browser alone', () => {
  const run = install('exit 100');
  expect(run.status).toBe(0);
  expect(run.calls).toEqual(['exec playwright install --with-deps --only-shell chromium', 'exec playwright install --only-shell chromium']);
});

test('a --with-deps install past its time limit falls back too (a slow apt mirror, 2026-12-07)', () => {
  const run = install('sleep 30');
  expect(run.status).toBe(0);
  expect(run.seconds).toBeLessThan(15);
  expect(run.calls).toEqual(['exec playwright install --with-deps --only-shell chromium', 'exec playwright install --only-shell chromium']);
  expect(run.out).toContain('passed 1 s');
}, 30_000);
