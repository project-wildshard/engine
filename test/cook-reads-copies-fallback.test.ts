// Meta COOK-READS-MIGRATED CM1, CM2: the cook worker's raw fall-backs: a copy that fails its download, and an original over the
// API's copy cap. Split from cook-reads-copies.test.ts, which keeps the job's own tests, so each file
// stays under the 60 s CI file budget (v0.1.121's main ran the joined file in 129 s).
// oxlint-disable-next-line import/no-nodejs-modules -- Each worker writes a store and scratch of its own.
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {chainIdOf, FORMAT_MIGRATIONS} from '@wildshard/format/formatMigrations';
import {migrateShardfile} from '@wildshard/format/migrate';
import {readTar, writeTar} from '@wildshard/format/tar';
import {type ExpectedCopy} from '../src/cook/game/cookProvenance';
import {apiSource, createCookWorker, indexKey, type CatalogueRow, type ShardfileSource} from '../src/cook/game/cookWorker';
import {folderStore} from '../src/cook/game/packStore';
import {hashOf, legacyMigrationFixture, useCookHarness} from './fixtures/cookWorkerHarness';

const indexOf = async (store: ReturnType<typeof folderStore>, build: string, hash: string): Promise<Record<string, unknown>> => {
  const body = await store.get(indexKey(build, hash));
  if (body === undefined) throw new Error(`no index for ${hash.slice(0, 12)}`);
  return JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
};

describe('the cook worker falls back to the raw', () => {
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

  it('fails the download of a copy whose bytes are not its hash, and cooks the raw', async () => {
    const {raw, copy, record} = made(), lines: string[] = [];
    const bad = copy.slice(); bad[bad.length - 1] = 1;
    const served = new Map([[raw, h.real], [record.digest, bad]]);
    const api = apiSource('https://api.example', (async (url: string) => {
      const bytes = served.get(url.split('/').at(-1) ?? '');
      return bytes === undefined ? new Response(null, {status: 404}) : new Response(new Uint8Array(bytes));
    }) as unknown as typeof fetch);
    await expect(api.download(record.digest)).rejects.toThrow('Shardfile differs from its hash');
    expect(await worker('bad-copy', {slug, hash: raw, uploadNumber: 1, expected: record}, api, lines).recook(['staging']))
      .toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: the copy ${record.digest.slice(0, 12)} failed to download: Shardfile differs from its hash`);
  }, 120_000);

  // CM2 (D5): an original over the API's copy cap has an identity record and no copy; the worker says so and the index records it.
  it('cooks an identity raw over the copy cap from its raw, and says why', async () => {
    const raw = hashOf(h.real), identity = {chainId: 'identity', digest: raw};
    const lines: string[] = [], download = async (hash: string): Promise<Uint8Array> => { if (hash === raw) return h.real; throw new Error('No such shardfile'); };
    const capped = createCookWorker({build: 'capped', copyCapBytes: 1000, store: folderStore(join(h.scratch, 'store-capped')), launcher: h.launcher(),
      serverPacks: join(h.scratch, 'server-capped'), scratch: join(h.scratch, 'work-capped'), log: line => { lines.push(line); },
      source: {heads: () => Promise.resolve([{slug, hash: raw, uploadNumber: 1, expected: identity}]), download}});
    expect(await capped.recook(['staging'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: over the copy cap`);
    expect(await indexOf(folderStore(join(h.scratch, 'store-capped')), 'capped', raw)).toMatchObject({provenance: {overCopyCap: true}});
  }, 120_000);
});
