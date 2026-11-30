// @vitest-environment happy-dom
// RETIRE-PACKS-BUCKET RP10 (meta J555): PAGE-SIZE PZ3's content base, a boot-bank `contentBase` that moved every content read
// to a content set in the retired packs bucket, is gone. A page reads its content from its own origin, or from a cooked
// object (cooked-zones.test.ts) or a J138 home a build names; a stale `contentBase` in a bank moves nothing. A packs base a
// caller hands the spawn download or the solo server worker is still read under its own folder.
import {afterEach, expect, test, vi} from 'vitest';
import {bootBankText, contentURL, isContentOrigin, pageURL} from '../src/client/engine/boot/contentBase';
import {versionedUrl} from '../src/client/engine/boot/bytes';
import {downloadSpawnManifest, releaseSpawnMembers, setSpawnPacks, shardPackBase} from '../src/client/game/boot/spawnDownload';
import {prefetchEntryReads} from '../src/client/game/grid/entryReadPrefetch';
import {readServerFolder} from '../src/server/host/standalone/serverFolder';
import type {Rapier} from '../src/shared/engine/physics/rapier';
import {installAssetTables} from '../src/shared/engine/boot/tables';
import {readAssetTables} from '../src/client/app/assetTables';
import {titleAssetURL} from '../src/client/game/titleAssets';

const CDN = 'https://cdn.example.test/';
const SET = 'https://cdn.example.test/content/0123456789abcdef/';
const page = (): string => new URL('/', document.baseURI).href;
function bank(fields: Record<string, unknown>): void {
  document.getElementById('boot-module-files')?.remove();
  const script = document.createElement('script');
  script.type = 'application/json'; script.id = 'boot-module-files'; script.textContent = JSON.stringify(fields);
  document.head.append(script);
}
installAssetTables({bytes: {}, versions: {'/assets/pine-hollow/v.jpg': 'abcd1234'}, music: {}, sfx: {}, packs: {}});
afterEach(() => { document.getElementById('boot-module-files')?.remove(); releaseSpawnMembers(); setSpawnPacks(false); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test('the bank text is read once per element and text, and again when either is replaced (DF14)', () => {
  expect(bootBankText()).toBeUndefined();
  bank({common: []});
  const element = document.getElementById('boot-module-files');
  if (element === null) throw new Error('no bank');
  const read = vi.spyOn(element, 'textContent', 'get');
  expect(bootBankText()).toBe(JSON.stringify({common: []})); bootBankText(); bootBankText();
  expect(read).toHaveBeenCalledTimes(1);
  read.mockRestore();
  element.textContent = JSON.stringify({});
  expect(bootBankText()).toBe('{}');
  bank({common: [1]});
  expect(bootBankText()).toBe(JSON.stringify({common: [1]}));
  document.getElementById('boot-module-files')?.remove();
  expect(bootBankText()).toBeUndefined();
});

test('every reader keeps the page URL, and a stale content base in the bank moves nothing', () => {
  for (const fields of [{}, {contentBase: ''}, {contentBase: SET}, {contentBase: CDN}]) {
    bank(fields);
    for (const url of ['/shardfiles/driftwood-isle/', '/assets/spawn/packs-b.json', '/assets/tex/a/diffuse.jpg', '/programs/driftwood-isle.json']) expect(contentURL(url)).toBe(url);
    expect(versionedUrl('/assets/models/x/x.gltf')).toBe('/assets/models/x/x.gltf');
    expect(versionedUrl('/assets/pine-hollow/v.jpg')).toBe('/assets/pine-hollow/v.jpg?v=abcd1234');
    expect(shardPackBase('driftwood-isle')).toBe(document.baseURI);
    expect(isContentOrigin(new URL(CDN).origin)).toBe(false);
    expect(isContentOrigin(new URL(page()).origin)).toBe(true);
    expect(pageURL(`${SET}shardfiles/driftwood-isle/shard.json?v=1`)).toBe(`${SET}shardfiles/driftwood-isle/shard.json?v=1`);
    expect(titleAssetURL('/assets/title/main-crossroads-square.jpg').startsWith('/assets/title/main-crossroads-square')).toBe(true);
  }
});

test('a J138 home still wins for a shard it names', () => {
  bank({contentBase: CDN, spawnManifests: {home: {shards: ['cooked'], base: 'https://home.test/'}}});
  expect(shardPackBase('cooked')).toBe('https://home.test/');
  expect(shardPackBase('driftwood-isle')).toBe(document.baseURI);
});

test('the boot tables, the runtime product and the entry-read record are read from the page', async () => {
  bank({contentBase: SET});
  const asked: string[] = [];
  await readAssetTables({url: '/assets/boot-tables-01234567.json', bytes: 2, sha256: `01234567${'0'.repeat(56)}`}, url => { asked.push(url); return Promise.resolve(new Response('{}')); }).catch(() => undefined);
  expect(asked).toEqual(['/assets/boot-tables-01234567.json']);
  const {folderBase} = await import('../src/client/game/shardfile/runtimeFolder');
  expect(folderBase('driftwood-isle')).toBe(`${page()}shardfiles/driftwood-isle/`);
  const entry: string[] = [];
  await prefetchEntryReads('pine-hollow', 'phone', {source: {files: []}, readBlob: () => Promise.resolve(), fetchAsset: () => Promise.resolve(), reserve: () => null,
    fetchJson: url => { entry.push(url); return Promise.reject(new Error('none')); }}, new AbortController().signal);
  expect(entry).toEqual(['/assets/pine-hollow/entry-reads.json']);
});

test('the solo server worker reads its book and parts beside the shard base it is handed', async () => {
  for (const root of [CDN, SET]) {
    const asked: string[] = [];
    const book = JSON.stringify({book: 'server', build: 'b1', shards: {'driftwood-isle': {parts: [{url: '/assets/spawn/server/0123456789abcdef.pack.br', bytes: 1, hash: 'a'.repeat(64), files: [['shard.json', 0, 1, 'b'.repeat(64)]]}]}}});
    await readServerFolder(`${root}shardfiles/driftwood-isle/`, () => 'b1', url => { asked.push(url.href); return Promise.resolve(url.pathname.endsWith('.json') ? new TextEncoder().encode(book) : new Uint8Array([123])); }, {} as Rapier).catch(() => undefined);
    expect(asked[0]).toBe(`${root}assets/spawn/server-b1.json`);
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.filter(url => !url.startsWith(root))).toEqual([]);
  }
});

// last: the member layer keeps the first fetch it is installed over beneath it
test('the spawn download reads its manifest and parts on the packs base it is handed', async () => {
  bank({});
  const file = {url: '/shardfiles/setted/blobs/bin/b.bin', bytes: 4, hash: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'};
  const text = JSON.stringify({version: 1, shard: 'setted', tier: 'phone', flow: 'client', files: [file], totalBytes: 4,
    parts: [{url: '/assets/spawn/parts/9f86d081884c7d65.pack.br', bytes: 4, hash: file.hash, members: [[0, 0]]}]});
  const fetched: string[] = [];
  const job = downloadSpawnManifest({url: '/assets/spawn/setted-1234567890abcdef.json', bytes: text.length, totalBytes: 4, files: 1}, {cached: () => Promise.resolve(undefined),
    fetch: url => { fetched.push(url); return Promise.resolve(new Response(new URL(url).pathname.endsWith('.json') ? text : 'test')); }}, document.baseURI, CDN);
  await job.ready;
  expect(fetched.length).toBeGreaterThan(1);
  expect(fetched.filter(url => !url.startsWith(CDN))).toEqual([]);
});
