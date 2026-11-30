// @vitest-environment node
// Fix preview PV15: content sets are history, and RETIRE-PACKS-BUCKET RP10 (meta J555) removed what was left of them
// (content.mjs, content-reach.mjs, the client's content base) with the packs bucket. This guard fails if any release
// path publishes or stamps a content set again.
// oxlint-disable-next-line import/no-nodejs-modules -- The guard runs page-release.mjs itself.
import {spawnSync} from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- The guard reads the release sources and workflows.
import {existsSync, readFileSync, readdirSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Paths under the repo root.
import {join, resolve} from 'node:path';
import {expect, test} from 'vitest';

const root = resolve(import.meta.dirname, '..');
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8');

test('RP10: the content-set modules are gone', () => {
  for (const path of ['src/scripts/page-release/content.mjs', 'src/scripts/page-release/content-reach.mjs', 'src/scripts/page-release/stamp-content.mjs',
    'src/scripts/app-build/contentBase.mjs', 'src/scripts/content-prune.mjs']) expect(existsSync(resolve(root, path)), path).toBe(false);
});

test('PV15 guard: no release path publishes a content set or stamps a page with one', () => {
  const flow = read('src/scripts/page-release/flow.mjs'), release = read('src/scripts/page-release.mjs');
  for (const source of [flow, release]) {
    expect(source).not.toMatch(/WS_CONTENT_BASE|stamp-content|deps\.content\b|content\.publish|publishContent|r2Content|r2Copies/u);
  }
  const scripts = (dir: string): string[] => readdirSync(resolve(root, dir), {withFileTypes: true}).flatMap(entry =>
    entry.isDirectory() ? (entry.name === 'node_modules' ? [] : scripts(join(dir, entry.name)))
      : /\.(?:mjs|ts|mts)$/u.test(entry.name) && !entry.name.endsWith('.d.mts') ? [join(dir, entry.name)] : []);
  // No R2 writer in the release scripts or the cook names a `content/` key.
  const writers = [...scripts('src/scripts'), ...scripts('src/cook')]
    .filter(path => /PutObjectCommand|CopyObjectCommand|'object', 'put'|r2 object put|'PUT'/u.test(read(path)))
    .filter(path => /[`'"]\/?content\/|CONTENT_ROOT/u.test(read(path)));
  expect(writers).toEqual([]);
  // No workflow passes --content to a page release.
  for (const name of readdirSync(resolve(root, '.github/workflows'))) expect(read(join('.github/workflows', name))).not.toMatch(/page-release\.mjs[^\n]*--content\b/u);
});

test('PV15 guard: page-release refuses --content before any work', () => {
  const run = spawnSync(process.execPath, [resolve(root, 'src/scripts/page-release.mjs'), 'preview', 'build,upload', '--content', '--dry-run'],
    {cwd: root, encoding: 'utf8', timeout: 60_000});
  expect(run.status).toBe(2);
  expect(run.stderr).toMatch(/--content is retired: no channel publishes a content set \(fix preview PV15\)/u);
});
