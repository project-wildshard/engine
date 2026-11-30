// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER7: npm next's public listing is read detached; the train goes on once the publish run proves it.
// A made-up registry and clock only.
// oxlint-disable-next-line import/no-nodejs-modules -- The train's source is read for the detached start.
import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {nextVersion, tarballUrl, verifyListing} from '../src/scripts/npm-next-listing.mjs';

const version = nextVersion('v0.1.10', 'a'.repeat(40));

test('verified once npm names the version, its tarball and a matching SHA-512; RED after the deadline', async () => {
  expect(version).toBe('0.1.10-next.aaaaaaaa');
  let clock = 0, reads = 0;
  const now = () => clock, wait = (ms: number) => { clock += ms; return Promise.resolve(); };
  const listed = {version, dist: {tarball: tarballUrl(version), integrity: 'sha512-abc'}};
  const view = () => { reads += 1; return Promise.resolve(reads < 3 ? {version: '0.1.9-next.bbbbbbbb'} : listed); };
  expect(await verifyListing({version, view, sha512: () => Promise.resolve('abc'), now, wait})).toEqual({ok: true, integrity: 'sha512-abc'});
  expect(clock).toBe(30_000);
  clock = 0;
  expect(await verifyListing({version, view: () => Promise.resolve(listed), sha512: () => Promise.resolve('xyz'), now, wait, deadlineMs: 60_000}))
    .toEqual({ok: false, why: 'after 1 minutes the public 0.1.10-next.aaaaaaaa tarball does not match its SHA-512 yet'});
});

test('the train finishes while the listing check still runs: it starts it detached after the publish run proves npm next', () => {
  const train = readFileSync('src/scripts/release-train.ts', 'utf8');
  const proved = train.indexOf('if (!provesNpmNext(await watchRun(run');
  const started = train.indexOf("startDetached(root, join(saved, 'npm-next-listing.log')");
  expect(proved).toBeGreaterThan(0);
  expect(started).toBeGreaterThan(proved);
  expect(train).not.toContain("'view', '@wildshard/engine@next'");
  expect(train).toMatch(/spawn\(process\.execPath, args, \{ cwd, env: process\.env, detached: true, stdio: \['ignore', fd, fd\] \}\)\.unref\(\)/u);
});
