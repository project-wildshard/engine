// oxlint-disable-next-line import/no-nodejs-modules -- The preview fixture writes and removes only its owned ./tmp directory.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Paths for the owned static HTTP fixture.
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { serviceWorkerCore, workerScripts, writeServiceWorker } from '../src/scripts/app-build/serviceWorker';
import { previewServer } from './fixtures/preview-server';

test('worker bootstrap names exact core bytes and changes for same-length edits', () => {
  const first = workerScripts('self.version = "first";'), next = workerScripts('self.version = "other";');
  expect(first.fileName).toMatch(/^sw-core\/[a-f0-9]{64}\.js$/u);
  expect(first.bootstrap).toBe(`importScripts("/${first.fileName}");\n`);
  expect(new TextEncoder().encode(first.bootstrap).length).toBeLessThan(1024);
  expect(next.fileName).not.toBe(first.fileName);
  expect(next.bootstrap).not.toBe(first.bootstrap);
  expect(workerScripts('self.version = "first";')).toEqual(first);
});

test('the plain emitter stamps the real worker without a boot bank or code-pack input', async () => {
  const document = { type: 'asset' as const, source: new TextEncoder().encode('<html><head></head></html>') };
  const bundle = { 'index.html': document, 'assets/app-aaaaaaaa.js': { type: 'chunk' as const, code: 'export const value=1;' } };
  const first = await serviceWorkerCore(bundle, process.cwd(), 'fixture');
  const next = await serviceWorkerCore({ ...bundle, 'assets/app-aaaaaaaa.js': { type: 'chunk', code: 'export const value=2;' } }, process.cwd(), 'fixture');
  expect(first.hashed).toEqual(['/assets/app-aaaaaaaa.js']);
  expect(first.assets).toBe('ws-assets-v1'); expect(first.build).toMatch(/^fixture-[a-f0-9]{10}$/u);
  expect(first.core).not.toContain('import { workerScope'); expect(first.core).not.toContain('__BUILD_ID__');
  expect(first.core).not.toContain('__SHELL_FILES__'); expect(first.core).not.toContain('__FILES__');
  expect(first.core).not.toContain('__DOCUMENT__');
  expect(first.core).toContain(`const DOCUMENT = ${JSON.stringify(new TextDecoder().decode(document.source))};`);
  expect(first.core).not.toContain('PREPARE_CODE_PACK'); expect(first.core).not.toContain('server-timing');
  expect(next.build).not.toBe(first.build); expect(workerScripts(next.core).fileName).not.toBe(workerScripts(first.core).fileName);
});

test('a build precaches its server book, and a new book is a new worker', async () => {
  const bundle = { 'index.html': { type: 'asset' as const, source: new TextEncoder().encode('<html><head></head></html>') } };
  const url = '/assets/spawn/server-fixture.json', bytes = new TextEncoder().encode('{"book":"server"}');
  const none = await serviceWorkerCore(bundle, process.cwd(), 'fixture'), first = await serviceWorkerCore(bundle, process.cwd(), 'fixture', { url, bytes });
  expect(none.core).not.toContain(url); expect(first.core).toContain(url);
  expect(first.hashed).not.toContain(url);
  expect((await serviceWorkerCore(bundle, process.cwd(), 'fixture', { url, bytes: new TextEncoder().encode('{}') })).build).not.toBe(first.build);
});

test('document bytes remain data even when they contain worker marker text', async () => {
  const html = `<!doctype html><html><body>π 😀 '__FILES__' '__BUILD_ID__' '__DOCUMENT__'</body></html>`;
  const {core} = await serviceWorkerCore({'index.html': {type: 'asset', source: new TextEncoder().encode(html)}}, process.cwd(), 'fixture');
  const literal = /^\s*(?:const|var) DOCUMENT = (.+);$/mu.exec(core)?.[1];
  if (literal === undefined) throw new Error('Missing document literal');
  expect(JSON.parse(literal)).toBe(html);
  // No bundle file here, so the only rows left are the deck portraits a worker fetches after control (none since SF12
  // moved the zone portraits into their shardfiles)
  const files = /^\s*(?:const|var) FILES = JSON\.parse\("\[(.*)\]"\);$/mu.exec(core)?.[1];
  expect(files).toBeDefined();
  expect(files?.split(',').filter(row => row !== '').every(row => row.includes('-portrait-'))).toBe(true);
});

test('worker updates revalidate unchanged bytes and fetch a changed script in full', async () => {
  mkdirSync(resolve('tmp'), { recursive: true });
  const root = mkdtempSync(resolve('tmp/pwa-update-'));
  mkdirSync(join(root, 'dist'));
  copyFileSync(resolve('public/_headers'), join(root, 'dist/_headers'));
  const file = join(root, 'dist/sw.js'), original = 'self.version = "first";';
  writeFileSync(file, original);
  const scripts = workerScripts(original);
  mkdirSync(join(root, 'dist/sw-core'));
  writeFileSync(join(root, 'dist', scripts.fileName), original);
  const server = await previewServer(root);
  try {
    const { base } = server;
    const url = new URL('sw.js', base), first = await fetch(url);
    const core = await fetch(new URL(scripts.fileName, base));
    expect(core.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(core.headers.get('vary')?.toLowerCase() ?? '').not.toContain('origin');
    expect(await core.text()).toBe(original);
    expect(first.status).toBe(200); expect(first.headers.get('cache-control')).toBe('no-store');
    expect(await first.text()).toBe(original);
    const firstTag = first.headers.get('etag');
    if (firstTag === null) throw new Error('Worker has no revalidation tag');
    for (const origin of [undefined, 'http://localhost:4312']) {
      const headers: Record<string, string> = origin === undefined ? {} : { origin };
      const copy = await fetch(url, { headers });
      expect(copy.headers.get('vary')?.toLowerCase() ?? '').not.toContain('origin');
      expect(copy.headers.get('access-control-allow-origin')).toBe('*');
      expect(copy.headers.get('etag')).toBe(firstTag);
      expect(await copy.text()).toBe(original);
      const unchanged = await fetch(url, { headers: { ...headers, 'if-none-match': firstTag } });
      expect(unchanged.status).toBe(304); expect((await unchanged.arrayBuffer()).byteLength).toBe(0);
    }
    const changed = 'self.version = "other";';
    expect(changed.length).toBe(original.length);
    writeFileSync(file, changed);
    const update = await fetch(url, { headers: { 'if-none-match': firstTag } });
    expect(update.status).toBe(200); expect(update.headers.get('cache-control')).toBe('no-store');
    expect(await update.text()).toBe(changed); expect(update.headers.get('etag')).not.toBe(firstTag);
    const nextTag = update.headers.get('etag');
    if (nextTag === null) throw new Error('Changed worker has no revalidation tag');
    const rechecked = await fetch(url, { headers: { 'if-none-match': nextTag } });
    expect(rechecked.status).toBe(304); expect((await rechecked.arrayBuffer()).byteLength).toBe(0);
  } finally {
    await server.close(); rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}, 20_000);

const page = (bank: Record<string, unknown>): { type: 'asset'; source: Uint8Array } => ({ type: 'asset', source: new TextEncoder().encode(
  `<html><head><script type="application/json" id="boot-module-files">${JSON.stringify(bank)}</script></head></html>`) });
/** The worker's baked page lists, FILES then SHELL_FILES. */
const bakedLists = (core: string): string[][] => [...core.matchAll(/(?:const|var) (?:FILES|SHELL_FILES) = JSON\.parse\(("(?:[^"\\]|\\.)*")\);/gu)]
  .map(match => JSON.parse(JSON.parse(match[1] ?? '""') as string) as string[]);

test('RETIRE-PACKS RP10: a page with no content set bakes no content list, and precaches its books from the page', async () => {
  const url = '/assets/spawn/server-fixture.json', bytes = new TextEncoder().encode('{"book":"server"}');
  for (const bank of [{}, { contentBase: '' }]) {
    const { core } = await serviceWorkerCore({ 'index.html': page(bank) }, process.cwd(), 'fixture', { url, bytes });
    expect(core).not.toMatch(/__CONTENT__|CONTENT_BASE|contentRead/u);
    expect(bakedLists(core)[0]).toContain(url);
  }
});

test('RETIRE-PACKS RP10: a page stamped with a content set is refused at build', async () => {
  for (const contentBase of ['https://cdn.example.test/content/0123456789abcdef/', 'https://cdn.example.test/', 'packs/']) {
    await expect(serviceWorkerCore({ 'index.html': page({ contentBase }) }, process.cwd(), 'fixture')).rejects.toThrow(/names a content set/u);
  }
});

test('PZ4: a split output precaches the books and hashed assets the split moved, from the page', async () => {
  mkdirSync(resolve('tmp'), { recursive: true });
  const root = mkdtempSync(resolve('tmp/pwa-split-')), out = join(root, 'dist');
  const put = (path: string, text: string): void => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };
  try {
    put(join(out, 'index.html'), new TextDecoder().decode(page({}).source));
    put(join(out, 'version.json'), '{"build":"split"}'); put(join(out, '.vite/manifest.json'), '{}');
    put(join(`${out}-content`, 'assets/boot-tables-abcdefgh.json'), '{}');
    put(join(`${out}-content`, 'assets/spawn/server-split.json'), '{"book":"server"}');
    await writeServiceWorker(out, process.cwd());
    const name = /importScripts\("\/(sw-core\/[a-f0-9]+\.js)"\)/u.exec(readFileSync(join(out, 'sw.js'), 'utf8'))?.[1] ?? '';
    const [files] = bakedLists(readFileSync(join(out, name), 'utf8'));
    for (const path of ['/assets/boot-tables-abcdefgh.json', '/assets/spawn/server-split.json']) expect(files).toContain(path);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
