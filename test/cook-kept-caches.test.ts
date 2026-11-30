// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER2b: the MacBook's prefill threw its texture and part caches away with the train's scratch, so
// every prefill cooked cold (Nalati 672 s, 9.2 s warm). A job now reads and writes the caches its caller names, and the
// prefill names ~/.cache/wildshard/cook-cache, pruned of files no cook touched in 14 days. A made-up job only.
// oxlint-disable-next-line import/no-nodejs-modules -- The test owns its folders.
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {tmpdir} from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {join, resolve} from 'node:path';
import {afterAll, afterEach, expect, test} from 'vitest';
import {DEFAULT_LIMITS, encodeFolder, partFolder, runJob} from '../src/cook/game/cookRunJob';
import {cacheEnv, cookCaches, COOK_CACHE_DAYS, pruneCookCache} from '../src/scripts/cook-prefill.mjs';

const root = resolve('.'), scratch = mkdtempSync(join(tmpdir(), 'cook-kept-caches-'));
const saved = {parts: process.env['COOK_PART_CACHE'], encodes: process.env['COOK_ENCODE_CACHE']};
afterEach(() => {
  for (const [name, value] of [['COOK_PART_CACHE', saved.parts], ['COOK_ENCODE_CACHE', saved.encodes]] as const) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});
afterAll(() => { rmSync(scratch, {recursive: true, force: true}); });

test('a job reads and writes the part and encode caches its caller names, outside its jobs folder', {timeout: 30_000}, async () => {
  const kept = join(scratch, 'kept'), parts = join(kept, 'parts'), encodes = join(kept, 'encodes');
  process.env['COOK_PART_CACHE'] = parts; process.env['COOK_ENCODE_CACHE'] = encodes;
  const work = join(scratch, 'jobs', 'job-1'), tar = join(work, 'input.tar');
  mkdirSync(work, {recursive: true}); writeFileSync(tar, 'shardfile');
  const launcher = {root, execPath: process.execPath, loader: join(root, 'src/scripts/bake-loader.mjs'),
    script: join(root, 'test/fixtures/cook-job-caches.mjs'), wrap: [], limits: {...DEFAULT_LIMITS, seconds: 30}};
  const outcome = await runJob(launcher, tar, join(work, 'out'), 'fixture');
  if (outcome.kind !== 'cooked') throw new Error(`made-up job ${outcome.kind}: ${outcome.reason}`);
  expect((outcome.report as unknown as {caches: unknown}).caches).toEqual({parts, encodes});
  expect(readFileSync(join(parts, 'probe.br'), 'utf8')).toBe('part');
  expect(readFileSync(join(encodes, 'probe.ktx2'), 'utf8')).toBe('encode');
});

test('without a named cache, the jobs folder keeps its own as before', () => {
  delete process.env['COOK_PART_CACHE']; delete process.env['COOK_ENCODE_CACHE'];
  expect(partFolder('/w/jobs')).toBe('/w/jobs/cache');
  expect(encodeFolder('/w/jobs')).toBe('/w/jobs/cache/encodes');
});

test('the prefill names the MacBook\'s kept caches unless its caller named others, and prunes what no cook touched', () => {
  const caches = cookCaches('/h', '1.2.0');
  expect(caches).toEqual({encodes: '/h/.cache/wildshard/cook-cache/encodes', parts: '/h/.cache/wildshard/cook-cache/parts-1.2.0'});
  expect(cacheEnv({}, caches)).toEqual({COOK_ENCODE_CACHE: caches.encodes, COOK_PART_CACHE: caches.parts});
  expect(cacheEnv({COOK_ENCODE_CACHE: '/mine'}, caches).COOK_ENCODE_CACHE).toBe('/mine');
  const folder = join(scratch, 'prune'), now = Date.now(), day = 86_400_000;
  mkdirSync(join(folder, 'deep'), {recursive: true});
  for (const [name, age] of [['fresh.ktx2', 1], ['deep/old.ktx2', COOK_CACHE_DAYS + 1], ['edge.br', COOK_CACHE_DAYS - 1]] as const) {
    const file = join(folder, name); writeFileSync(file, name); utimesSync(file, (now - age * day) / 1000, (now - age * day) / 1000);
  }
  expect(pruneCookCache(folder, now)).toBe(1);
  expect(existsSync(join(folder, 'deep/old.ktx2'))).toBe(false);
  expect(existsSync(join(folder, 'fresh.ktx2')) && existsSync(join(folder, 'edge.br'))).toBe(true);
  expect(pruneCookCache(join(scratch, 'missing'), now)).toBe(0);
  // The prefill hands those folders to its jobs, not the scratch the train deletes.
  expect(readFileSync(join(root, 'src/scripts/cook-prefill.mjs'), 'utf8')).toMatch(/const kept = cacheEnv\(env, cookCaches\(\)\);[^]*Object\.assign\(process\.env, kept\)/u);
});
