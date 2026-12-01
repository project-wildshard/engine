// oxlint-disable-next-line import/no-nodejs-modules -- The test owns a small folder store.
import {mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, mkdtempSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The tests stage files in one folder of their own.
import {join, dirname, resolve} from 'node:path';
// oxlint-disable-next-line import/no-nodejs-modules -- Compare the exact bytes in the shardfile, not their names.
import {createHash} from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- Compare the bytes inside real cooked parts with loose files.
import {brotliDecompressSync} from 'node:zlib';
import {afterAll, expect, test, vi} from 'vitest';
import {readTar, writeTar} from '@wildshard/format/tar';
import {migrateShardfile} from '@wildshard/format/migrate';
import {parseOutputIndex} from '@wildshard/format/outputIndex';
import {folderStore} from '../src/cook/game/packStore';
import {folderTarball} from '../src/cook/game/folderTarball';
import {runCookJob} from '../src/cook/game/cookJob';
import {checkShardfile} from '../src/server/host/checkShardfile';
import {readServerPack} from '../src/shared/game/shardfile/serverPack';
import {INDEX_HEADERS, publishCooked, readVersionedCook, verifyCookReuse} from '../src/cook/game/publishCooked';
import {indexPurge, PURGE_BATCH} from '../src/cook/game/indexPurge';
import {sourceOnlyParts} from '../src/cook/game/cookObjectProvenance';
import {objectHeaders, type CookIndex} from '../src/cook/game/cookWorker';
import type {ObjectHeaders} from '../src/cook/game/packStore';
import {admittedRevisions, checkedCookedMember, cookedIndexKey, cookedObjectKey} from '../src/shared/game/shardfile/cookedPackPaths';
import {releaseCookedPack} from '../src/server/host/dedicated/packReader';
import {readSpawnManifest, type SpawnManifest} from '../src/shared/game/shardfile/spawnManifest';
import {legacyDouble} from '@wildshard/engine/test/FakeGame';

const scratch = resolve('tmp/codex-cookkeys');
mkdirSync(scratch, {recursive: true});
const root = mkdtempSync(join(scratch, 'publish-'));
afterAll(() => {rmSync(root, {recursive: true, force: true});});
const digest = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
const identity = {slug: 'fixture', shardVersion: '0.2.0', cookVersion: '1.0.0', cookHash: 'a'.repeat(64)};
const hash = 'b'.repeat(64), outputDigest = 'c'.repeat(64), mount = 'assets/fixture/image.png', generated = 'assets/spawn/manifest.json';

test('two cook versions keep the same shardfile files once and resolve generated output by version', async () => {
  const store = folderStore(join(root, 'r2')), putImmutable = vi.fn(store.putImmutable);
  const options = {store: {...store, putImmutable}, headers: () => ({type: 'application/octet-stream', cache: 'public'}),
    parallel: async <T,>(rows: readonly T[], run: (row: T) => Promise<void>) => {await Promise.all(rows.map(run));}};
  const make = (path: string, body: string): void => {
    const file = join(root, path); mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, body);
  };
  make(mount, 'from the shardfile');
  make(generated, 'from the cook');
  const index = legacyDouble<CookIndex>({slug: identity.slug, hash, check: {...legacyDouble<NonNullable<CookIndex['check']>>({pass: true})}});
  const files = [{path: mount, file: mount, common: true, mount: true}, {path: generated, file: generated}];
  const first = await publishCooked(options, identity, index, outputDigest, root, files);
  const versionTwo = {...identity, cookVersion: '1.1.0', cookHash: '1'.repeat(64)};
  const second = await publishCooked(options, versionTwo, index, outputDigest, root, files);
  const shared = cookedObjectKey(identity, first.objects, mount);
  // CK2 (J545): every file, the shardfile's and the cook's own, in the zone's store, the same key under both cooks.
  expect(shared).toBe(`shards/fixture/common/${digest('from the shardfile')}.png`);
  expect(second.mounts?.[`/${mount}`]).toBe(shared);
  expect(await store.list('shards/fixture/common/')).toHaveLength(2);
  expect(cookedObjectKey(versionTwo, second.objects, generated)).toBe(`shards/fixture/common/${digest('from the cook')}.json`);
  expect(second.objects).toEqual(first.objects);
  expect(second.cookHash).toBe(versionTwo.cookHash);
  expect(await readVersionedCook(store, versionTwo, hash)).toEqual(second);
  expect(await store.has(cookedIndexKey(identity))).toBe(true);
  expect(shared).toBeDefined();
  if (shared === undefined) throw new Error('Missing shared object');
  await expect(async () => {await store.putImmutable(shared, Buffer.from('other bytes'), options.headers());}).rejects.toThrow('Cook object bytes differ');
  expect(readFileSync(join(root, 'r2', shared), 'utf8')).toBe('from the shardfile');
});

test('CK1: headers come from the object key, so content-named copies are immutable', async () => {
  const at = join(root, 'ck1'), store = folderStore(join(at, 'r2')), seen = new Map<string, ObjectHeaders>();
  const asked: string[] = [];
  const options = {store: {...store, putImmutable: async (key: string, body: Uint8Array, headers: ObjectHeaders) => {
    seen.set(key, headers); await store.putImmutable(key, body, headers);
  }}, headers: (key: string) => {asked.push(key); return objectHeaders(key);},
  parallel: async <T,>(rows: readonly T[], run: (row: T) => Promise<void>) => {await Promise.all(rows.map(run));}};
  const jpg = 'assets/fixture/baked/tex/clouds.jpg', part = 'assets/spawn/parts/0123456789abcdef.pack.br';
  for (const [path, body] of [[jpg, 'cloud pixels'], [part, 'part bytes'], [generated, 'from the cook']] as const) {
    const file = join(at, path); mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, body);
  }
  const index = legacyDouble<CookIndex>({slug: identity.slug, hash, check: {...legacyDouble<NonNullable<CookIndex['check']>>({pass: true})}});
  const out = await publishCooked(options, identity, index, outputDigest, at, [
    {path: jpg, file: jpg, common: true, mount: true}, {path: part, file: part}, {path: generated, file: generated}]);
  const key = (path: string): string => out.objects[path] ?? '';
  expect(key(jpg)).toBe(`shards/fixture/common/${digest('cloud pixels')}.jpg`);
  expect(asked.sort()).toEqual(Object.values(out.objects).sort());
  expect(seen.get(key(jpg))).toEqual({type: 'image/jpeg', cache: 'public, max-age=31536000, immutable'});
  expect(seen.get(key(part))).toEqual({type: 'application/octet-stream', encoding: 'br', cache: 'public, max-age=31536000, immutable'});
  // CK2: the cook's own files are content-named in the zone store too, so they are immutable as well.
  expect(seen.get(key(generated))).toEqual({type: 'application/json', cache: 'public, max-age=31536000, immutable'});
  // FER2c (v0.1.108): a newer validator replaces the index in place, so the CDN may cache it a minute, never a year.
  expect(seen.get(cookedIndexKey(identity))?.cache).toBe('public, max-age=60');
  // The page path alone is not content-named: asking by it was the bug (142 live objects at max-age=300, 11-28).
  expect(objectHeaders(jpg).cache).toBe('public, max-age=300');
});

// Meta FAST-ENGINE-RELEASE FER16: v0.1.108 held when cooked.wildshard.io served 27 replaced indexes cached for a year.
test('FER16: a replaced index is put with the minute-long header and its URL purged; a new one is not purged', async () => {
  const at = join(root, 'fer16'), store = folderStore(join(at, 'r2')), puts: {key: string; cache: string; how: string}[] = [];
  const record = (how: string) => async (key: string, body: Uint8Array, headers: ObjectHeaders) => {
    puts.push({key, cache: headers.cache, how}); await (how === 'put' ? store.put : store.putImmutable)(key, body, headers);
  };
  const purged: string[][] = [];
  const options = {store: {...store, put: record('put'), putImmutable: record('putImmutable')}, headers: objectHeaders,
    parallel: async <T,>(rows: readonly T[], run: (row: T) => Promise<void>) => {await Promise.all(rows.map(run));},
    purge: async (keys: readonly string[]) => {await Promise.resolve(); purged.push([...keys]);}};
  mkdirSync(join(at, 'assets/spawn'), {recursive: true}); writeFileSync(join(at, generated), 'from the cook');
  const judged = (revision: string): CookIndex => ({slug: identity.slug, hash, verdict: {revision}, check: {pass: true}}) as unknown as CookIndex;
  const files = [{path: generated, file: generated}], key = cookedIndexKey(identity);
  await publishCooked(options, identity, judged('old-validator'), outputDigest, at, files);
  expect(purged, 'a first write has no cached copy to purge').toEqual([]);
  // The same bytes again under the same validator: nothing to replace.
  await publishCooked(options, identity, judged('old-validator'), outputDigest, at, files);
  expect(puts.filter(row => row.key === key).map(row => row.how)).toEqual(['putImmutable']);
  // A newer validator re-judges the same bytes: the index gains that row in place (FER14 keeps the old one), short-cached,
  // and its URL purged.
  await publishCooked(options, identity, judged('new-validator'), outputDigest, at, files);
  expect(puts.filter(row => row.key === key)).toEqual([{key, cache: INDEX_HEADERS.cache, how: 'putImmutable'}, {key, cache: 'public, max-age=60', how: 'put'}]);
  expect(purged).toEqual([[key]]);
  expect(admittedRevisions((await readVersionedCook(store, identity, hash)) ?? {})).toEqual(['old-validator', 'new-validator']);
});

test('FER16: the purge posts cooked.wildshard.io URLs 30 a call with the scoped token, and never fails a cook', async () => {
  const calls: {url: string; files: string[]; auth: string}[] = [];
  const answer = {ok: true};
  const send = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    await Promise.resolve();
    calls.push({url: String(url), files: (JSON.parse(String(init?.body)) as {files: string[]}).files, auth: new Headers(init?.headers).get('authorization') ?? ''});
    return Response.json(answer.ok ? {success: true, errors: []} : {success: false, errors: [{code: 10000, message: 'Authentication error'}]}, {status: answer.ok ? 200 : 403});
  }) as unknown as typeof fetch;
  const token = `fixture${'t'.repeat(32)}`, zone = 'f'.repeat(32), lines: string[] = [];
  const purge = indexPurge({env: {CLOUDFLARE_PURGE_TOKEN: token, CLOUDFLARE_PURGE_ZONE_ID: zone}, file: join(root, 'none.env'), fetch: send,
    log: line => {lines.push(line);}});
  const keys = Array.from({length: PURGE_BATCH + 2}, (_, n) => `shards/fixture/0.2.0/cooks/1.0.0/${'a'.repeat(64)}/index-${n}.json`);
  await purge(keys);
  expect(calls.map(call => call.files.length)).toEqual([30, 2]);
  expect(calls[0]?.url).toBe(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`);
  expect(calls[0]?.auth).toBe(`Bearer ${token}`);
  expect(calls[0]?.files[0]).toBe(`https://cooked.wildshard.io/${keys[0]}`);
  expect(lines.join('\n')).not.toContain(token);
  answer.ok = false;
  await expect(purge(keys.slice(0, 1))).resolves.toBeUndefined();
  expect(lines.at(-1)).toMatch(/index purge failed \(Cloudflare purge answered 403: 10000 Authentication error\)/u);
  // No token: the cook logs the skip and goes on (the box before `wildshard-config cook-purge`).
  const skipped: string[] = [];
  const none = indexPurge({env: {}, file: join(root, 'none.env'), fetch: send, log: line => {skipped.push(line);}});
  const before = calls.length;
  await none(keys.slice(0, 1));
  expect(calls).toHaveLength(before);
  expect(skipped).toEqual([expect.stringMatching(/^index purge skipped: no CLOUDFLARE_PURGE_TOKEN/u)]);
  // The MacBook's token file stands in for the environment.
  const file = join(root, 'cf-cook-purge.env');
  writeFileSync(file, `CLOUDFLARE_PURGE_TOKEN=${token}\nCLOUDFLARE_PURGE_ZONE_ID=${zone}\n`);
  answer.ok = true;
  await indexPurge({env: {}, file, fetch: send, log: () => undefined})(keys.slice(0, 1));
  expect(calls).toHaveLength(before + 1);
});

test('the full part digest can be rebuilt only with original members', () => {
  const raw = new Uint8Array(21), first = Buffer.from('first'), second = Buffer.from('other');
  raw.set(first); raw.set(second, 16);
  const url = '/assets/spawn/parts/example.pack.br';
  const part = {url, bytes: raw.length, hash: digest(raw)};
  const make = (tier: 'phone' | 'desktop', body: Uint8Array, offset: number): SpawnManifest =>
    ({version: 1, shard: identity.slug, tier, flow: 'client', totalBytes: body.length,
      files: [{url: `/${tier}.png`, bytes: body.length, hash: digest(body)}], parts: [{...part, members: [[0, offset]]}]});
  const phone = make('phone', first, 0), desktop = make('desktop', second, 16);
  const original = (path: string): Uint8Array => path === '/phone.png' ? first : second;
  expect(sourceOnlyParts([phone, desktop], original)).toEqual([url.slice(1)]);
  expect(sourceOnlyParts([phone], original)).toEqual([]);
  expect(sourceOnlyParts([phone, desktop], path => path === '/phone.png' ? first : undefined)).toEqual([]);
});

test('new hash verifies two independent zones and refuses changed bytes', async () => {
  const samples = [{slug: 'driftwood-isle', outputDigest: 'driftwood bytes'}, {slug: 'brasscap-mesa', outputDigest: 'brasscap bytes'}];
  const cook = vi.fn(async (slug: string) => {await Promise.resolve(); return samples.find(row => row.slug === slug)?.outputDigest ?? '';});
  await verifyCookReuse(samples, cook);
  expect(cook.mock.calls).toEqual([['driftwood-isle'], ['brasscap-mesa']]);
  await expect(verifyCookReuse(samples, slug => Promise.resolve(slug === 'driftwood-isle' ? 'driftwood bytes' : 'changed'))).rejects.toThrow('Cook output changed for brasscap-mesa');
});

test('a room reads the signed cook address and accepts the placement version for an advanced upload', () => {
  const legacy = {shards: [{slug: identity.slug, hash, shardVersion: identity.shardVersion}]};
  // RP5: a room reads only the cooked store, so a release with no cook names nothing it can read
  expect(() => releaseCookedPack(legacy, identity.slug)).toThrow('The release names no cook');
  const release = {...legacy, cook: {version: identity.cookVersion, hash: identity.cookHash}};
  expect(releaseCookedPack(release, identity.slug)).toEqual({ref: identity, hash});
  expect(releaseCookedPack({...release, shards: [{slug: identity.slug, shardVersion: identity.shardVersion}]}, identity.slug)).toEqual({ref: identity});
  const advanced = {hash: 'e'.repeat(64), shardVersion: '0.3.0-candidate.1'};
  expect(releaseCookedPack(release, identity.slug, advanced)).toEqual({ref: {...identity, shardVersion: advanced.shardVersion}, hash: advanced.hash});
  expect(() => releaseCookedPack(release, identity.slug, {hash: advanced.hash})).toThrow('Signed cook address is incomplete');
  expect(releaseCookedPack(release, identity.slug, undefined, 'file:///store/')).toEqual({ref: identity, hash, origin: 'file:///store/'});
});

test('a versioned cook stores no loose bytes that already belong to a client or server part', {timeout: 120_000}, async () => {
  const out = join(root, 'single-copy'), client = join(out, 'client');
  const original = readTar(folderTarball(resolve('test/fixtures/made-up-old')));
  const source = new Map(migrateShardfile(original, {hash: digest}).files);
  const header = source.get('shard.json'), staleReceipt = original.get('validation.json');
  if (header === undefined || staleReceipt === undefined) throw new Error('Test product needs a header and a receipt');
  const parse = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));
  const receipt = {...Object(parse(staleReceipt)), sourceHash: parseOutputIndex(parse(header)).build?.sourceHash, indexHash: digest(header)};
  source.set('validation.json', new TextEncoder().encode(JSON.stringify(receipt)));
  const report = await runCookJob(writeTar(source), out, {
    check: (shard, assets, sections) => checkShardfile(shard, assets, {sections}),
    versionedOutput: true, shardVersion: '1.2.3', wireBytes: (_url, bytes) => bytes.length, now: () => 0,
  });
  const packed = new Set<string>(), parts = new Set<string>(), headerHashes: string[] = [];
  const partBody = (url: string): Buffer => {
    const file = join(client, url.slice(1)); parts.add(file);
    return brotliDecompressSync(readFileSync(file));
  };
  for (const row of report.cook.manifests) {
    const manifest = readSpawnManifest(JSON.parse(readFileSync(join(client, row.url.slice(1)), 'utf8')));
    const header = manifest.files.find(file => file.url.startsWith(`/${report.header}?v=`));
    if (header === undefined) throw new Error('Manifest lost its header');
    headerHashes.push(header.hash);
    for (const part of manifest.parts ?? []) {
      const bytes = partBody(part.url);
      for (const [index, offset] of part.members) {
        const file = manifest.files[index];
        if (file === undefined) throw new Error('Missing part member');
        packed.add(digest(bytes.subarray(offset, offset + file.bytes)));
      }
    }
  }
  const server = readServerPack(JSON.parse(readFileSync(join(client, report.cook.server.index.slice(1)), 'utf8')));
  for (const part of [server, ...server.more ?? []]) {
    const bytes = partBody(part.url);
    for (const [, offset, size] of part.files) packed.add(digest(bytes.subarray(offset, offset + size)));
  }
  for (const dirent of readdirSync(client, {recursive: true, withFileTypes: true})) {
    const path = join(dirent.parentPath, dirent.name);
    if (dirent.isFile() && !parts.has(path)) expect(packed.has(digest(readFileSync(path))), path).toBe(false);
  }
  const alias = report.objects?.members?.[report.header];
  expect(alias).toBeDefined();
  if (alias === undefined) throw new Error('The header should use its server part');
  expect(new Set(headerHashes)).toEqual(new Set([alias.hash]));
  expect(report.receipt?.indexHash).toBe(alias.hash);
  expect(report.objects?.common).not.toContain(alias.part);
  expect(JSON.parse(new TextDecoder().decode(await checkedCookedMember(partBody(`/${alias.part}`), alias))))
    .toMatchObject({identity: {slug: report.slug}, cook: {path: 'cook.json'}});
});
