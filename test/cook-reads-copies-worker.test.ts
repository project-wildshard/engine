// Meta COOK-READS-MIGRATED CM1, CM4, CM5: the cook worker reads the API's stored migrated copy of a head, falls back to the raw,
// and keys the cook by the raw revision. Split from cook-reads-copies.test.ts, which keeps the job's own tests, so each file
// stays under the 60 s CI file budget (v0.1.121's main ran the joined file in 129 s).
// oxlint-disable-next-line import/no-nodejs-modules -- Each worker writes a store and scratch of its own.
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {chainIdOf, FORMAT_MIGRATIONS} from '@wildshard/format/formatMigrations';
import {migrateShardfile} from '@wildshard/format/migrate';
import {readTar, writeTar} from '@wildshard/format/tar';
import {validationSourceBytes} from '@wildshard/format/validationReceipt';
import {SHARDFILE_VERSION} from '@wildshard/format/version';
import {type ExpectedCopy} from '../src/cook/game/cookProvenance';
import {apiSource, createCookWorker, indexKey, type CatalogueRow, type ShardfileSource} from '../src/cook/game/cookWorker';
import {folderStore} from '../src/cook/game/packStore';
import {readVersionedCook} from '../src/cook/game/publishCooked';
import {hashOf, legacyMigrationFixture, useCookHarness} from './fixtures/cookWorkerHarness';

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

describe('the cook worker reads the stored migrated copy', () => {
  const h = useCookHarness(legacyMigrationFixture.folder), {slug} = legacyMigrationFixture;
  const made = (): {raw: string; copy: Uint8Array; record: ExpectedCopy} => {
    const copy = writeTar(migrateShardfile(readTar(h.real), {hash: hashOf}).files);
    return {raw: hashOf(h.real), copy, record: {chainId: chainIdOf(FORMAT_MIGRATIONS, hashOf), digest: hashOf(copy)}};
  };
  /** A worker over a store of its own, its catalogue the one head, its log kept. */
  function worker(build: string, head: CatalogueRow, source: Pick<ShardfileSource, 'download'>, lines: string[]): ReturnType<typeof createCookWorker> {
    return createCookWorker({build, store: folderStore(join(h.scratch, `store-${build}`)), launcher: h.launcher(),
      serverPacks: join(h.scratch, `server-${build}`), scratch: join(h.scratch, `work-${build}`), log: line => { lines.push(line); },
      source: {heads: () => Promise.resolve([head]), download: source.download}});
  }

  it('cooks a listed copy, holds it, and falls back to the raw on a copy the job refuses', async () => {
    const {raw, copy, record} = made(), junk = writeTar(new Map([['junk.txt', new Uint8Array([1])]]));
    const from = (blobs: ReadonlyMap<string, Uint8Array>) => (hash: string): Promise<Uint8Array> => {
      const bytes = blobs.get(hash);
      return bytes === undefined ? Promise.reject(new Error('No such shardfile')) : Promise.resolve(bytes);
    };
    const head = {slug, hash: raw, uploadNumber: 1, expected: record}, lines: string[] = [];
    const download = from(new Map([[raw, h.real], [record.digest, copy]]));
    expect(await worker('copies', head, {download}, lines).recook(['staging'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from copy ${record.digest.slice(0, 12)}`);
    expect(await indexOf(folderStore(join(h.scratch, 'store-copies')), 'copies', raw)).toMatchObject({hash: raw, provenance: {source: 'copy', digest: record.digest}});
    expect(await worker('copies', head, {download}, lines).recook(['staging'])).toMatchObject([{state: 'present'}]);
    lines.length = 0;
    // A source that doesn't check hashes hands the job other bytes under the copy's hash: the job refuses them, not the shard.
    const unchecked = from(new Map([[raw, h.real], [record.digest, junk]]));
    expect(await worker('refused', head, {download: unchecked}, lines).recook(['staging'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: The copy's bytes are not ${record.digest.slice(0, 12)}`);
  }, 120_000);

  // CM4 (D2): cooked output is keyed by the raw, unmigrated revision. The catalogue labels the copy `<shard version>+migrated.N`
  // (api-server CP15); the worker reads the head as the raw's hash and the raw's shardVersion, with the copy's record. The
  // cook's keys under the raw revision are read in the next test.
  it('reads a listed copy as the raw hash and the raw shardVersion, never the copy label', async () => {
    const shardVersion = '2.3.4', original = withShardVersion(h.real, shardVersion), raw = hashOf(original);
    const copy = writeTar(migrateShardfile(readTar(original), {hash: hashOf}).files), chainId = chainIdOf(FORMAT_MIGRATIONS, hashOf);
    const block = {raw, shardVersion, uploadNumber: 4, formatVersion: SHARDFILE_VERSION, migrations: [{raw, format: SHARDFILE_VERSION, hash: hashOf(copy),
      chainId, status: 'ok', version: `${shardVersion}-migration1`, shardVersion: `${shardVersion}+migrated.1`}]};
    const api = apiSource('https://api.example', (async (url: string) => url.endsWith('/api/catalogue')
      ? Response.json({shards: [{slug, channels: {staging: block}}]}) : new Response(null, {status: 404})) as unknown as typeof fetch, undefined, true);
    expect(await api.heads('staging')).toEqual([{slug, hash: raw, uploadNumber: 4, shardVersion, expected: {chainId, digest: hashOf(copy)}}]);
  });

  // CM5: a raw cook whose own chain made the listed copy is that copy's cook, with the raw's verdict (a copy carries no
  // validation receipt; the chain drops it). v0.1.121's box recooked two such production heads from their copies at the key
  // the raw cooks held ("Cook output differs"), and v0.1.122's prefill made verdict-less indexes of them at a new cook hash.
  it('keeps a raw cook whose chain made the listed copy, and cooks the copy where nothing is held', async () => {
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
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: no copy listed`);
    // The raw cook's chain made the listed copy: it is that copy's cook, and it keeps the raw's verdict.
    expect(await at('d'.repeat(64), true, 'same-key-listed').recook(['live'])).toMatchObject([{state: 'present'}]);
    expect(lines.some(line => line.includes('from copy'))).toBe(false);
    expect(await at('e'.repeat(64), true, 'next-key').recook(['live'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from copy ${record.digest.slice(0, 12)}`);
    expect(await readVersionedCook(store, {slug, shardVersion, cookVersion: '1.37.0', cookHash: 'e'.repeat(64)}, raw))
      .toMatchObject({hash: raw, provenance: {source: 'copy', digest: record.digest}});
    // CM4 (D2): the version folder holds the index; the shard's content-named objects sit in its `common` folder.
    const keys = (await store.list('shards/')).map(row => row.key);
    expect(keys).toContain(`shards/${slug}/${shardVersion}/cooks/1.37.0/${'e'.repeat(64)}/index.json`);
    for (const key of keys) expect([`shards/${slug}/${shardVersion}/`, `shards/${slug}/common/`].some(at => key.startsWith(at)) && !key.includes('migrat')).toBe(true);
  }, 180_000);

  // Cook-ahead red at 3cba0871a8 (12-05): a validator move re-judges a held index by cooking its head again, and the key takes
  // only the output it holds. The raw cook CM5 holds for a head with a copy is re-judged from the raw, never the copy.
  it('re-judges a held raw cook from the raw when the head lists a copy', async () => {
    const shardVersion = '4.5.6', original = withShardVersion(h.real, shardVersion), raw = hashOf(original);
    const copy = writeTar(migrateShardfile(readTar(original), {hash: hashOf}).files);
    const record = {chainId: chainIdOf(FORMAT_MIGRATIONS, hashOf), digest: hashOf(copy)};
    const download = (hash: string): Promise<Uint8Array> => hash === raw ? Promise.resolve(original) : hash === record.digest
      ? Promise.resolve(copy) : Promise.reject(new Error('No such shardfile'));
    const store = folderStore(join(h.scratch, 'store-rejudge')), lines: string[] = [], cookHash = 'f'.repeat(64);
    const at = (validator: string, listed: boolean, run: string): ReturnType<typeof createCookWorker> => createCookWorker({
      build: run, store, launcher: h.launcher(), versioned: {store, cookVersion: '1.37.0', cookHash}, validator,
      serverPacks: join(h.scratch, `server-${run}`), scratch: join(h.scratch, `work-${run}`), log: line => { lines.push(line); },
      source: {heads: () => Promise.resolve([{slug, hash: raw, uploadNumber: 1, shardVersion, ...(listed ? {expected: record} : {})}]), download}});
    expect(await at('a'.repeat(64), false, 'rejudge-raw').recook(['live'])).toMatchObject([{state: 'cooked'}]);
    lines.length = 0;
    expect(await at('b'.repeat(64), true, 'rejudge-new-validator').recook(['live'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: the cook held at this key is the raw's`);
    expect(lines.some(line => line.includes('from copy') || line.includes('differs'))).toBe(false);
    const held = await readVersionedCook(store, {slug, shardVersion, cookVersion: '1.37.0', cookHash}, raw);
    expect(held?.provenance?.source).toBeUndefined();
  }, 180_000);

});
