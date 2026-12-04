// Meta COOK-READS-MIGRATED CM1, D9: the cook reads the API's stored migrated copy of a raw upload instead of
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
import {CopyRefusedError, runCookJob, ShardfileRefusedError, type CookJobPorts} from '../src/cook/game/cookJob';
import {cookRoute, routeHolds, type ExpectedCopy} from '../src/cook/game/cookProvenance';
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
    expect(routeHolds(raw, expected, fromRaw)).toBe(false);
    expect(routeHolds(raw, expected, {...fromRaw, source: 'copy'})).toBe(true);
    expect(routeHolds(raw, {chainId: 'identity', digest: raw}, fromRaw)).toBe(true);
    expect(routeHolds(raw, undefined, fromRaw)).toBe(true);
  });

  it('cooks a listed copy with no chain run, keyed and vouched as the raw, the same tree as the raw cook', async () => {
    const {raw, copy, record} = made(), count = counted();
    const own = {...record, chainId: chainIdOf(count.migrations, hashOf)};
    const fromRaw = await runCookJob(h.real, join(h.scratch, 'raw'), ports({}));
    const report = await runCookJob(copy, join(h.scratch, 'copy'), ports({migrations: count.migrations, copyOf: raw, expected: own}));
    expect(count.runs()).toBe(0);
    expect(report.hash).toBe(raw);
    expect(report.provenance).toEqual({chainId: own.chainId, digest: record.digest, source: 'copy'});
    // A raw this validator refuses already cooked the chain's copy, in memory: the stored copy is the same bytes.
    expect(fromRaw.provenance?.digest).toBe(record.digest);
    expect(tree(join(h.scratch, 'copy'))).toEqual(tree(join(h.scratch, 'raw')));
  }, 120_000);

  it('cooks raw bytes the record vouches for with no chain run, and runs it when the record does not vouch', async () => {
    const today = writeTar(migrateShardfile(readTar(h.real), {hash: hashOf}).files), count = counted();
    const same = {chainId: chainIdOf(count.migrations, hashOf), digest: hashOf(today)}, vouching = [{chainId: 'identity', digest: hashOf(today)}, same];
    for (const [at, expected] of vouching.entries()) {
      const report = await runCookJob(today, join(h.scratch, `vouched-${at}`), ports({migrations: count.migrations, expected}));
      expect(report.provenance).toEqual({chainId: chainIdOf(count.migrations, hashOf), digest: hashOf(today), applied: []});
    }
    expect(count.runs()).toBe(0);
    // A record for other bytes vouches for nothing: the chain runs, and its digest refuses the record.
    await expect(runCookJob(today, join(h.scratch, 'unvouched'), ports({migrations: count.migrations, expected: {...same, digest: '0'.repeat(64)}})))
      .rejects.toThrow(ShardfileRefusedError);
    expect(count.runs()).toBe(1);
  }, 120_000);

  it('refuses a copy made by another chain, by slug, before any output', async () => {
    const {raw, copy, record} = made(), other = {...record, chainId: 'a'.repeat(64)};
    await expect(runCookJob(copy, join(h.scratch, 'other-chain'), ports({copyOf: raw, expected: other, shardVersion: '1.2.3',
      check: () => Promise.reject(new Error('the check ran'))})))
      .rejects.toThrow(`${slug} shardVersion 1.2.3: migration chain mismatch (cook ${record.chainId}, API ${other.chainId})`);
  }, 60_000);

  it('hands a copy it cannot take back to the worker, not as the shard\'s refusal', async () => {
    const {raw, copy, record} = made(), junk = writeTar(new Map([['junk.txt', new Uint8Array([1])]]));
    const run = (bytes: Uint8Array, expected: ExpectedCopy): Promise<unknown> =>
      runCookJob(bytes, join(h.scratch, 'refused-copy'), ports({copyOf: raw, expected}));
    await expect(run(junk, {...record, digest: hashOf(junk)})).rejects.toThrow(CopyRefusedError);
    await expect(run(copy, {...record, digest: '0'.repeat(64)})).rejects.toThrow(CopyRefusedError);
    await expect(run(junk, {...record, digest: hashOf(junk)})).rejects.not.toThrow(ShardfileRefusedError);
  }, 60_000);

  // CM2 (D5): an original over the API's copy cap (api-server ADDITIVE_BYTES, 24 MB) has an identity record and no copy. When
  // today's validator refuses it, the cook runs the chain itself; an identity record under the cap still refuses that (CM3).
  it('cooks an identity raw over the copy cap through the chain, and refuses one under it', async () => {
    const raw = hashOf(h.real), identity = {chainId: 'identity', digest: raw}, warned: string[] = [];
    const over = await runCookJob(h.real, join(h.scratch, 'over-cap'), ports({expected: identity, copyCapBytes: 1000, warn: line => { warned.push(line); }}));
    expect(over.provenance?.overCopyCap).toBe(true);
    expect(over.provenance?.applied?.length).toBeGreaterThan(0);
    expect(warned.some(line => line.startsWith('from raw: over the copy cap'))).toBe(true);
    await expect(runCookJob(h.real, join(h.scratch, 'under-cap'), ports({expected: identity, shardVersion: '1.2.3'})))
      .rejects.toThrow(`${slug} shardVersion 1.2.3: migration chain mismatch (cook ${chainIdOf(FORMAT_MIGRATIONS, hashOf)}, API identity)`);
  }, 120_000);
});
