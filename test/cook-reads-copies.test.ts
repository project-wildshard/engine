// Meta COOK-READS-MIGRATED CM1: under COOK_READS_COPIES the cook reads the API's stored migrated copy of a raw upload instead of
// running the format's chain on the raw. The made-up old product is refused by today's validator, so its copy is the chain's
// output; the API's record of it (chain id and digest) is what the catalogue lists beside the raw.
// oxlint-disable-next-line import/no-nodejs-modules -- The cooks write trees this test compares.
import {readdirSync, readFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Output trees compare by relative path.
import {join, relative} from 'node:path';
import {describe, expect, it} from 'vitest';
import {chainIdOf, FORMAT_MIGRATIONS, type FormatMigration} from '@wildshard/format/formatMigrations';
import {migrateShardfile} from '@wildshard/format/migrate';
import {readTar, writeTar} from '@wildshard/format/tar';
import {validationSourceBytes} from '@wildshard/format/validationReceipt';
import {SHARDFILE_VERSION} from '@wildshard/format/version';
import {CopyRefusedError, runCookJob, ShardfileRefusedError, type CookJobPorts} from '../src/cook/game/cookJob';
import {cookRoute, routeHolds, type ExpectedCopy} from '../src/cook/game/cookProvenance';
import {apiSource, COOK_READS_COPIES_DEFAULT, copyStagesOf, createCookWorker, indexKey, type CatalogueRow, type CookStage, type ShardfileSource} from '../src/cook/game/cookWorker';
import {folderStore} from '../src/cook/game/packStore';
import {readVersionedCook} from '../src/cook/game/publishCooked';
import {checkShardfile} from '../src/server/host/checkShardfile';
import {hashOf, legacyMigrationFixture, useCookHarness} from './fixtures/cookWorkerHarness';

const last = FORMAT_MIGRATIONS.at(-1);
if (last === undefined) throw new Error('the format ships no migration');

/** A step that counts the chain's runs: an original below its format runs `apply`, one at it asks `repairs`. */
function counted(): {readonly migrations: readonly FormatMigration[]; readonly runs: () => number} {
  let runs = 0;
  const step: FormatMigration = {id: 'cm1-test-count', to: last?.to ?? '', touches: 'data', affects: [],
    apply: () => { runs++; }, repairs: () => { runs++; return false; }};
  return {migrations: [...FORMAT_MIGRATIONS, step], runs: () => runs};
}
const check: CookJobPorts['check'] = (shard, assets, sections) => checkShardfile(shard, assets, {sections});
const ports = (extra: Partial<CookJobPorts>): CookJobPorts => ({check, wireBytes: (_url, bytes) => bytes.length, now: () => 0, ...extra});
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir, {recursive: true, withFileTypes: true})) {
    if (entry.isFile()) { const path = join(entry.parentPath, entry.name); out[relative(dir, path)] = hashOf(readFileSync(path)); }
  }
  return out;
}
/** The tarball with `shardVersion` written into its index, as an author's upload carries it. */
function withShardVersion(tarball: Uint8Array, shardVersion: string): Uint8Array {
  const files = new Map(readTar(tarball)), bytes = files.get('shard.json');
  if (bytes === undefined) throw new Error('Missing fixture index');
  const raw: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Invalid fixture index');
  files.set('shard.json', validationSourceBytes({...raw, shardVersion}));
  return writeTar(files);
}
const indexOf = async (store: ReturnType<typeof folderStore>, build: string, hash: string): Promise<Record<string, unknown>> => {
  const body = await store.get(indexKey(build, hash));
  if (body === undefined) throw new Error(`no index for ${hash.slice(0, 12)}`);
  return JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
};

describe('the cook reads the stored migrated copy (CM1)', () => {
  const h = useCookHarness(legacyMigrationFixture.folder), {slug} = legacyMigrationFixture;
  const made = (): {raw: string; copy: Uint8Array; record: ExpectedCopy} => {
    const copy = writeTar(migrateShardfile(readTar(h.real), {hash: hashOf}).files);
    return {raw: hashOf(h.real), copy, record: {chainId: chainIdOf(FORMAT_MIGRATIONS, hashOf), digest: hashOf(copy)}};
  };

  it('routes by the record: a copy unlike the raw downloads, anything else cooks the raw', () => {
    const raw = 'a'.repeat(64), copy = 'b'.repeat(64);
    expect(cookRoute(raw, undefined)).toEqual({kind: 'raw', why: 'no copy listed'});
    expect(cookRoute(raw, {chainId: 'identity', digest: raw})).toEqual({kind: 'raw', why: 'identity record'});
    expect(cookRoute(raw, {chainId: 'identity', digest: raw}, 24_000_000)).toEqual({kind: 'raw', why: 'identity record'});
    expect(cookRoute(raw, {chainId: 'identity', digest: raw}, 24_000_001)).toEqual({kind: 'raw', why: 'over the copy cap'});
    expect(cookRoute(raw, {chainId: 'c'.repeat(64), digest: raw})).toEqual({kind: 'raw', why: 'the copy is the raw'});
    expect(cookRoute(raw, {chainId: 'c'.repeat(64), digest: copy})).toEqual({kind: 'copy', hash: copy});
    const expected = {chainId: 'c'.repeat(64), digest: copy}, fromRaw = {chainId: 'c'.repeat(64), digest: copy, applied: ['x']};
    expect(routeHolds(false, raw, expected, fromRaw)).toBe(true);
    expect(routeHolds(true, raw, expected, fromRaw)).toBe(false);
    expect(routeHolds(true, raw, expected, {...fromRaw, source: 'copy'})).toBe(true);
    expect(routeHolds(true, raw, {chainId: 'identity', digest: raw}, fromRaw)).toBe(true);
  });

  it('cooks a listed copy with no chain run, keyed and vouched as the raw, the same tree as the raw cook', async () => {
    const {raw, copy, record} = made(), count = counted();
    const own = {...record, chainId: chainIdOf(count.migrations, hashOf)};
    const fromRaw = await runCookJob(h.real, join(h.scratch, 'raw'), ports({}));
    const report = await runCookJob(copy, join(h.scratch, 'copy'), ports({migrations: count.migrations, readsCopies: true, copyOf: raw, expected: own}));
    expect(count.runs()).toBe(0);
    expect(report.hash).toBe(raw);
    expect(report.provenance).toEqual({chainId: own.chainId, digest: record.digest, source: 'copy'});
    // A raw this validator refuses already cooked the chain's copy, in memory: the stored copy is the same bytes.
    expect(fromRaw.provenance?.digest).toBe(record.digest);
    expect(tree(join(h.scratch, 'copy'))).toEqual(tree(join(h.scratch, 'raw')));
  }, 120_000);

  it('cooks raw bytes the record vouches for with no chain run, and runs it with the switch off', async () => {
    const today = writeTar(migrateShardfile(readTar(h.real), {hash: hashOf}).files), count = counted();
    const same = {chainId: chainIdOf(count.migrations, hashOf), digest: hashOf(today)}, vouching = [{chainId: 'identity', digest: hashOf(today)}, same];
    for (const [at, expected] of vouching.entries()) {
      const report = await runCookJob(today, join(h.scratch, `vouched-${at}`), ports({migrations: count.migrations, readsCopies: true, expected}));
      expect(report.provenance).toEqual({chainId: chainIdOf(count.migrations, hashOf), digest: hashOf(today), applied: []});
    }
    expect(count.runs()).toBe(0);
    await runCookJob(today, join(h.scratch, 'switch-off'), ports({migrations: count.migrations, expected: same}));
    expect(count.runs()).toBe(1);
  }, 120_000);

  it('refuses a copy made by another chain, by slug, before any output', async () => {
    const {raw, copy, record} = made(), other = {...record, chainId: 'a'.repeat(64)};
    await expect(runCookJob(copy, join(h.scratch, 'other-chain'), ports({readsCopies: true, copyOf: raw, expected: other, shardVersion: '1.2.3',
      check: () => Promise.reject(new Error('the check ran'))})))
      .rejects.toThrow(`${slug} shardVersion 1.2.3: migration chain mismatch (cook ${record.chainId}, API ${other.chainId})`);
  }, 60_000);

  it('hands a copy it cannot take back to the worker, not as the shard\'s refusal', async () => {
    const {raw, copy, record} = made(), junk = writeTar(new Map([['junk.txt', new Uint8Array([1])]]));
    const run = (bytes: Uint8Array, expected: ExpectedCopy): Promise<unknown> =>
      runCookJob(bytes, join(h.scratch, 'refused-copy'), ports({readsCopies: true, copyOf: raw, expected}));
    await expect(run(junk, {...record, digest: hashOf(junk)})).rejects.toThrow(CopyRefusedError);
    await expect(run(copy, {...record, digest: '0'.repeat(64)})).rejects.toThrow(CopyRefusedError);
    await expect(run(junk, {...record, digest: hashOf(junk)})).rejects.not.toThrow(ShardfileRefusedError);
  }, 60_000);

  /** A worker over a store of its own, its catalogue the one head, its log kept. */
  function worker(build: string, readsCopies: boolean, head: CatalogueRow, source: Pick<ShardfileSource, 'download'>, lines: string[]): ReturnType<typeof createCookWorker> {
    return createCookWorker({build, readsCopies, store: folderStore(join(h.scratch, `store-${build}`)), launcher: h.launcher(),
      serverPacks: join(h.scratch, `server-${build}`), scratch: join(h.scratch, `work-${build}`), log: line => { lines.push(line); },
      source: {heads: () => Promise.resolve([head]), download: source.download}});
  }

  it('cooks a listed copy in the worker, recooks a raw cook of it once, and falls back to the raw', async () => {
    const {raw, copy, record} = made(), junk = writeTar(new Map([['junk.txt', new Uint8Array([1])]]));
    const from = (blobs: ReadonlyMap<string, Uint8Array>) => (hash: string): Promise<Uint8Array> => {
      const bytes = blobs.get(hash);
      return bytes === undefined ? Promise.reject(new Error('No such shardfile')) : Promise.resolve(bytes);
    };
    const download = from(new Map([[raw, h.real], [record.digest, copy]]));
    const head = {slug, hash: raw, uploadNumber: 1, expected: record}, lines: string[] = [];
    // Before the switch: the raw cook. With it: the same build cooks the head once more, from the copy (D4), then holds it.
    expect(await worker('copies', false, head, {download}, lines).recook(['staging'])).toMatchObject([{state: 'cooked'}]);
    expect(await indexOf(folderStore(join(h.scratch, 'store-copies')), 'copies', raw)).not.toHaveProperty('provenance.source');
    expect(await worker('copies', true, head, {download}, lines).recook(['staging'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from copy ${record.digest.slice(0, 12)}`);
    expect(await indexOf(folderStore(join(h.scratch, 'store-copies')), 'copies', raw)).toMatchObject({hash: raw, provenance: {source: 'copy', digest: record.digest}});
    expect(await worker('copies', true, head, {download}, lines).recook(['staging'])).toMatchObject([{state: 'present'}]);

    // An unlisted head and a copy the job can't take both cook the raw.
    lines.length = 0;
    expect(await worker('unlisted', true, {slug, hash: raw, uploadNumber: 1}, {download}, lines).recook(['staging'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: no copy listed`);
    lines.length = 0;
    // A source that doesn't check hashes hands the job other bytes under the copy's hash: the job refuses them, not the shard.
    const unchecked = from(new Map([[raw, h.real], [record.digest, junk]]));
    expect(await worker('refused', true, head, {download: unchecked}, lines).recook(['staging'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: The copy's bytes are not ${record.digest.slice(0, 12)}`);
  }, 240_000);

  it('fails the download of a copy whose bytes are not its hash, and cooks the raw', async () => {
    const {raw, copy, record} = made(), lines: string[] = [];
    const bad = copy.slice(); bad[bad.length - 1] = 1;
    const served = new Map([[raw, h.real], [record.digest, bad]]);
    const api = apiSource('https://api.example', (async (url: string) => {
      const bytes = served.get(url.split('/').at(-1) ?? '');
      return bytes === undefined ? new Response(null, {status: 404}) : new Response(new Uint8Array(bytes));
    }) as unknown as typeof fetch);
    await expect(api.download(record.digest)).rejects.toThrow('Shardfile differs from its hash');
    expect(await worker('bad-copy', true, {slug, hash: raw, uploadNumber: 1, expected: record}, api, lines).recook(['staging']))
      .toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: the copy ${record.digest.slice(0, 12)} failed to download: Shardfile differs from its hash`);
  }, 120_000);

  // CM4 (D2): cooked output is keyed by the raw, unmigrated revision. The catalogue labels the copy `<shard version>+migrated.N`
  // (api-server CP15); the cook keys its cook from the copy by the raw's hash and the raw's shardVersion, and checks the job's.
  it('keys a cook from a copy under the raw hash and the raw shardVersion, never the copy label', async () => {
    const shardVersion = '2.3.4', original = withShardVersion(h.real, shardVersion), raw = hashOf(original);
    const copy = writeTar(migrateShardfile(readTar(original), {hash: hashOf}).files), chainId = chainIdOf(FORMAT_MIGRATIONS, hashOf);
    const block = {raw, shardVersion, uploadNumber: 4, formatVersion: SHARDFILE_VERSION, migrations: [{raw, format: SHARDFILE_VERSION, hash: hashOf(copy),
      chainId, status: 'ok', version: `${shardVersion}-migration1`, shardVersion: `${shardVersion}+migrated.1`}]};
    const served = new Map([[raw, original], [hashOf(copy), copy]]);
    const api = apiSource('https://api.example', (async (url: string) => {
      if (url.endsWith('/api/catalogue')) return Response.json({shards: [{slug, channels: {staging: block}}]});
      const bytes = served.get(url.split('/').at(-1) ?? '');
      return bytes === undefined ? new Response(null, {status: 404}) : new Response(new Uint8Array(bytes));
    }) as unknown as typeof fetch, undefined, true);
    const [head] = await api.heads('staging');
    expect(head).toEqual({slug, hash: raw, uploadNumber: 4, shardVersion, expected: {chainId, digest: hashOf(copy)}});
    const store = folderStore(join(h.scratch, 'store-versioned')), lines: string[] = [], recipe = {cookVersion: '1.37.0', cookHash: 'c'.repeat(64)};
    const cook = createCookWorker({build: 'versioned', readsCopies: true, store, launcher: h.launcher(), source: api, versioned: {store, ...recipe},
      serverPacks: join(h.scratch, 'server-versioned'), scratch: join(h.scratch, 'work-versioned'), log: line => { lines.push(line); }});
    expect(await cook.recook(['staging'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from copy ${hashOf(copy).slice(0, 12)}`);
    const keys = (await store.list('shards/')).map(row => row.key);
    // The version folder holds the index; the shard's content-named objects sit in its `common` folder.
    expect(keys).toContain(`shards/${slug}/${shardVersion}/cooks/${recipe.cookVersion}/${recipe.cookHash}/index.json`);
    for (const key of keys) expect([`shards/${slug}/${shardVersion}/`, `shards/${slug}/common/`].some(at => key.startsWith(at)) && !key.includes('migrat')).toBe(true);
    expect(await readVersionedCook(store, {slug, shardVersion, ...recipe}, raw)).toMatchObject({hash: raw, provenance: {source: 'copy', digest: hashOf(copy)}});
    // The unversioned store keys the same cook by the raw hash: `index/<build>/<raw hash>.json` (the worker test above).
  }, 120_000);

  // CM5 (D4): a cook hash's index key is immutable. v0.1.121's box cooked two production heads from their copies at the cook hash
  // their raw cooks already held, and every publish failed "Cook output differs". The raw cook stands there; a new cook hash
  // cooks the copy.
  it('keeps a raw cook at its own cook hash once a copy is listed, and cooks the copy at the next', async () => {
    const shardVersion = '3.4.5', original = withShardVersion(h.real, shardVersion), raw = hashOf(original);
    const copy = writeTar(migrateShardfile(readTar(original), {hash: hashOf}).files);
    const record = {chainId: chainIdOf(FORMAT_MIGRATIONS, hashOf), digest: hashOf(copy)};
    const download = (hash: string): Promise<Uint8Array> => hash === raw ? Promise.resolve(original) : hash === record.digest
      ? Promise.resolve(copy) : Promise.reject(new Error('No such shardfile'));
    const store = folderStore(join(h.scratch, 'store-same-key')), lines: string[] = [];
    const at = (cookHash: string, listed: boolean, run: string): ReturnType<typeof createCookWorker> => createCookWorker({
      build: run, store, launcher: h.launcher(), versioned: {store, cookVersion: '1.37.0', cookHash},
      serverPacks: join(h.scratch, `server-${run}`), scratch: join(h.scratch, `work-${run}`), log: line => { lines.push(line); },
      source: {heads: () => Promise.resolve([{slug, hash: raw, uploadNumber: 1, shardVersion, ...(listed ? {expected: record} : {})}]), download}});
    expect(await at('d'.repeat(64), false, 'same-key-raw').recook(['live'])).toMatchObject([{state: 'cooked'}]);
    expect(await at('d'.repeat(64), true, 'same-key-listed').recook(['live']))
      .toMatchObject([{state: 'present', detail: 'the raw cook holds this cook hash; the copy cooks at the next one'}]);
    expect(lines.some(line => line.includes('from copy'))).toBe(false);
    expect(await at('e'.repeat(64), true, 'next-key').recook(['live'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from copy ${record.digest.slice(0, 12)}`);
    expect(await readVersionedCook(store, {slug, shardVersion, cookVersion: '1.37.0', cookHash: 'e'.repeat(64)}, raw))
      .toMatchObject({hash: raw, provenance: {source: 'copy', digest: record.digest}});
  }, 180_000);

  // CM2 (D5): an original over the API's copy cap (api-server ADDITIVE_BYTES, 24 MB) has an identity record and no copy. When
  // today's validator refuses it, the cook runs the chain itself; an identity record under the cap still refuses that (CM3).
  it('cooks an identity raw over the copy cap through the chain, and refuses one under it', async () => {
    const raw = hashOf(h.real), identity = {chainId: 'identity', digest: raw}, warned: string[] = [];
    const over = await runCookJob(h.real, join(h.scratch, 'over-cap'), ports({readsCopies: true, expected: identity, copyCapBytes: 1000, warn: line => { warned.push(line); }}));
    expect(over.provenance?.overCopyCap).toBe(true);
    expect(over.provenance?.applied?.length).toBeGreaterThan(0);
    expect(warned.some(line => line.startsWith('from raw: over the copy cap'))).toBe(true);
    await expect(runCookJob(h.real, join(h.scratch, 'under-cap'), ports({readsCopies: true, expected: identity, shardVersion: '1.2.3'})))
      .rejects.toThrow(`${slug} shardVersion 1.2.3: migration chain mismatch (cook ${chainIdOf(FORMAT_MIGRATIONS, hashOf)}, API identity)`);

    const lines: string[] = [], download = (hash: string): Promise<Uint8Array> => hash === raw ? Promise.resolve(h.real) : Promise.reject(new Error('No such shardfile'));
    const capped = createCookWorker({build: 'capped', readsCopies: true, copyCapBytes: 1000, store: folderStore(join(h.scratch, 'store-capped')), launcher: h.launcher(),
      serverPacks: join(h.scratch, 'server-capped'), scratch: join(h.scratch, 'work-capped'), log: line => { lines.push(line); },
      source: {heads: () => Promise.resolve([{slug, hash: raw, uploadNumber: 1, expected: identity}]), download}});
    expect(await capped.recook(['staging'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: over the copy cap`);
    expect(await indexOf(folderStore(join(h.scratch, 'store-capped')), 'capped', raw)).toMatchObject({provenance: {overCopyCap: true}});
  }, 120_000);

  // CM5 (D8): staging first. The switch names stages; a head reads its copy only when every stage advertising it is on, so a
  // head production also serves keeps its raw cook until production's release turns `live` on.
  it('reads copies only for heads every advertising stage of which is on', async () => {
    expect([...copyStagesOf(undefined)].sort()).toEqual([...COOK_READS_COPIES_DEFAULT].sort());
    expect([...COOK_READS_COPIES_DEFAULT].sort()).toEqual(['live', 'preview', 'staging']);
    expect([...copyStagesOf('1')].sort()).toEqual(['live', 'preview', 'staging']);
    expect([...copyStagesOf('0')]).toEqual([]);
    expect([...copyStagesOf('staging, preview')].sort()).toEqual(['preview', 'staging']);
    expect(() => copyStagesOf('prod')).toThrow('COOK_READS_COPIES names no stage prod');

    const {raw, copy, record} = made(), head = {slug, hash: raw, uploadNumber: 1, expected: record};
    const download = (hash: string): Promise<Uint8Array> => Promise.resolve(hash === raw ? h.real : copy);
    const staged = (build: string, at: readonly CookStage[], lines: string[]): ReturnType<typeof createCookWorker> => createCookWorker({
      build, readsCopies: ['staging', 'preview'], store: folderStore(join(h.scratch, `store-${build}`)), launcher: h.launcher(),
      serverPacks: join(h.scratch, `server-${build}`), scratch: join(h.scratch, `work-${build}`), log: line => { lines.push(line); },
      source: {heads: stage => Promise.resolve(at.includes(stage) ? [head] : []), download}});
    const stagingOnly: string[] = [], shared: string[] = [];
    expect(await staged('staging-only', ['staging'], stagingOnly).recook(['live', 'staging'])).toMatchObject([{state: 'cooked'}]);
    expect(stagingOnly).toContain(`cook ${slug} ${raw.slice(0, 12)}: from copy ${record.digest.slice(0, 12)}`);
    expect(await staged('shared', ['staging', 'live'], shared).recook(['live', 'staging'])).toMatchObject([{state: 'cooked'}]);
    expect(shared.some(line => line.includes('from copy') || line.includes('from raw'))).toBe(false);
    expect(await indexOf(folderStore(join(h.scratch, 'store-shared')), 'shared', raw)).not.toHaveProperty('provenance.source');
  }, 120_000);
});
