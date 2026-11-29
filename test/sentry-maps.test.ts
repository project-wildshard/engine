// @vitest-environment node
// oxlint-disable-next-line import/no-nodejs-modules -- The map walk reads a real build-shaped folder in owned tmp.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths stay under the repository's tmp directory.
import { dirname, join, resolve } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { MAP_TOKEN_FILES, mapRoots, releaseScopeGap, SENTRY_CLI, sentryMapPlan, sentryToken, sentryTokenSource } from '../src/scripts/sentry-maps.mjs';
import { browserErrorDist, browserErrorRelease } from '../src/client/engine/telemetry/browserErrors';
import { WILDSHARD_IDENTITY } from '../src/client/game/identity';
import preview from '../.github/workflows/preview.yml?raw';
import workersHost from '../src/scripts/page-release/hosts/workers.mjs?raw';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function build(files: Record<string, string>): string {
  mkdirSync('tmp', { recursive: true });
  const root = mkdtempSync(resolve('tmp/sentry-maps-')); roots.push(root);
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(root, name); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, bytes);
  }
  return root;
}

test('the upload names the release and dist the page reports with', () => {
  const build = '6f09c8b-mwcf6bcs';
  const plan = sentryMapPlan({ dir: 'dist', version: '0.1.8', build, environment: 'preview', roots: ['b'] });
  expect(plan.release).toBe(browserErrorRelease(WILDSHARD_IDENTITY.fileSlug, '0.1.8'));
  expect(plan.dist).toBe(browserErrorDist(build));
  const long = 'x'.repeat(65);
  expect(sentryMapPlan({ dir: 'dist', version: '0.1.8', build: long, environment: 'staging', roots: ['b'] }).dist)
    .toBe(browserErrorDist(long));
});

test('one upload per folder of maps, under that folder\'s URL, between the release and its deploy', () => {
  const plan = sentryMapPlan({ dir: 'dist', version: '0.1.8', build: 'a'.repeat(40), environment: 'production', roots: ['assets', 'b'] });
  expect(plan.commands.map((command) => command.slice(0, 2).join(' ')))
    .toEqual(['releases new', 'sourcemaps upload', 'sourcemaps upload', 'deploys new']);
  const uploads = plan.commands.filter((command) => command[0] === 'sourcemaps');
  expect(uploads.map((command) => command[command.indexOf('--url-prefix') + 1])).toEqual(['~/assets', '~/b']);
  expect(uploads.map((command) => command.at(-1))).toEqual([join('dist', 'assets'), join('dist', 'b')]);
  for (const command of plan.commands) expect(command).toEqual(expect.arrayContaining(['--org', 'wildshard', '--project', 'wildshard-game']));
  expect(plan.commands.at(-1)).toEqual(expect.arrayContaining(['--env', 'production', '--release', 'wildshard@0.1.8']));
});

test('it refuses an unknown environment, a bad version, no build id and a build with no maps', () => {
  const ok = { dir: 'dist', version: '0.1.8', build: 'abc', environment: 'staging', roots: ['b'] };
  expect(() => sentryMapPlan({ ...ok, environment: 'development' })).toThrow(/environment/u);
  expect(() => sentryMapPlan({ ...ok, version: 'main' })).toThrow(/version/u);
  expect(() => sentryMapPlan({ ...ok, build: '' })).toThrow(/build/u);
  expect(() => sentryMapPlan({ ...ok, roots: [] })).toThrow(/no source maps/u);
});

test('the map walk finds the folders that hold maps, at any depth', () => {
  const dir = build({ 'b/c/entry-1.js': 'x', 'b/c/entry-1.js.map': '{}', 'b/abc/main.js': 'x', 'b/abc/main.js.map': '{}',
    'assets/w.js': 'x', 'assets/w.js.map': '{}', 'shardfiles/home/blob.bin': 'x', 'sw.js': 'x', 'version.json': '{}' });
  expect(mapRoots(dir)).toEqual(['assets', 'b']);
  expect(mapRoots(build({ 'b/c/entry.js': 'x', 'version.json': '{}' }))).toEqual([]);
});

test('the token comes from the environment first, then the private file, else none', () => {
  const dir = build({ 'token': ' file-token\n' });
  expect(sentryToken({ SENTRY_AUTH_TOKEN: ' env-token ' }, join(dir, 'token'))).toBe('env-token');
  expect(sentryToken({}, join(dir, 'token'))).toBe('file-token');
  expect(sentryToken({}, join(dir, 'absent'))).toBe('');
});

// PV28 (Jake, 2026-11-29): the organization token (org:ci) uploads maps; the read-only user token stays for reading issues.
test('a map upload takes the organization token first, then the read token; sentry-weekly reads with the read token', () => {
  const dir = build({ 'ci': ' ci-token\n', 'read': 'read-token\n', 'empty': '\n' });
  const files = [join(dir, 'ci'), join(dir, 'read')];
  expect(sentryToken({}, files)).toBe('ci-token');
  expect(sentryTokenSource({}, files)).toMatch(/\/ci$/u);
  expect(sentryToken({}, [join(dir, 'absent'), join(dir, 'read')])).toBe('read-token');
  expect(sentryTokenSource({}, [join(dir, 'empty'), join(dir, 'read')])).toMatch(/\/read$/u);
  expect(sentryToken({ SENTRY_AUTH_TOKEN: 'env' }, files)).toBe('env');
  expect(sentryToken({}, [join(dir, 'absent')])).toBe('');
  expect(MAP_TOKEN_FILES.map(file => file.split('/').at(-1))).toEqual(['sentry-ci-token', 'sentry-auth-token']);
  expect(readFileSync(join(import.meta.dirname, '../src/scripts/sentry-weekly.mjs'), 'utf8')).toContain('sentryToken(process.env, READ_TOKEN_FILE)');
});

test('preview releases through the Workers host, which sends the maps before it strips them, with the Sentry token', () => {
  expect(preview).toContain('node src/scripts/page-release.mjs preview build,upload,check,go-live --host=workers');
  const step = preview.slice(preview.lastIndexOf('- name:', preview.indexOf('src/scripts/page-release.mjs preview')));
  expect(step).toContain('SENTRY_AUTH_TOKEN: ${{ secrets.SENTRY_AUTH_TOKEN }}');
  expect(step).toContain('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}');
  const upload = workersHost.indexOf("'src/scripts/sentry-maps.mjs', 'dist', '--environment'");
  expect(upload).toBeGreaterThan(0);
  expect(upload).toBeLessThan(workersHost.indexOf('stripSourceMaps(dist)'));
  expect(SENTRY_CLI).toMatch(/^@sentry\/cli@\d+\.\d+\.\d+$/u);
});

// PV28: v0.1.101's staging build got a bare 403 from `releases new` with a read-only user token.
test('a token that cannot make a release is refused by name and missing scope', () => {
  const read = ['alerts:read', 'event:read', 'member:read', 'org:read', 'project:read', 'team:read'];
  expect(releaseScopeGap(read, '~/.config/wildshard/sentry-auth-token')).toBe('sentry-maps: the Sentry token from ' +
    '~/.config/wildshard/sentry-auth-token has alerts:read, event:read, member:read, org:read, project:read, team:read; ' +
    'a release needs project:releases (a user token) or org:ci (an organization token). Replace it, then rebuild');
  expect(releaseScopeGap(['org:ci'], 'x')).toBeNull();
  expect(releaseScopeGap([...read, 'project:releases'], 'x')).toBeNull();
  expect(releaseScopeGap(undefined, 'x')).toBeNull();
  expect(releaseScopeGap([], 'SENTRY_AUTH_TOKEN')).toContain('has no scopes');
  expect(sentryTokenSource({SENTRY_AUTH_TOKEN: 't'}, '/x/token')).toBe('SENTRY_AUTH_TOKEN');
  expect(sentryTokenSource({}, '/x/token')).toBe('/x/token');
});
