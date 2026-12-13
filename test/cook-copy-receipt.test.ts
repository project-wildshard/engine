// Meta COOK-READS-MIGRATED CM5, cook-ahead red since 12-06 02:53 and v0.1.123's prefill HOLD: at a new cook hash nothing is
// held, so the worker cooked open-plot-desert-ruin's and thin-ice's production heads from their API copies, whose chain drops
// the author's validation receipt, and both indexes had no verdict (a page leaves such a zone out). Where the raw carries a
// receipt, its cook is the copy's cook (CM5) and keeps the verdict: the worker cooks the raw.
// oxlint-disable-next-line import/no-nodejs-modules -- Each worker writes a store and scratch of its own.
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {chainIdOf, FORMAT_MIGRATIONS} from '@wildshard/format/formatMigrations';
import {migrateShardfile} from '@wildshard/format/migrate';
import {readTar, writeTar} from '@wildshard/format/tar';
import {validationSourceBytes} from '@wildshard/format/validationReceipt';
import {cookReceipt} from '../src/cook/game/cookJob';
import {createCookWorker} from '../src/cook/game/cookWorker';
import {folderStore} from '../src/cook/game/packStore';
import {readVersionedCook} from '../src/cook/game/publishCooked';
import {hashOf, legacyMigrationFixture, useCookHarness} from './fixtures/cookWorkerHarness';

/** The upload as an author's validated build ships it: its shardVersion in its index and a receipt for that index. */
function receipted(tarball: Uint8Array, shardVersion: string): Uint8Array {
  const files = new Map(readTar(tarball)), bytes = files.get('shard.json');
  if (bytes === undefined) throw new Error('Missing fixture index');
  const raw = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  const build = (typeof raw['build'] === 'object' && raw['build'] !== null ? raw['build'] : {}) as Record<string, unknown>;
  const sourceHash = typeof build['sourceHash'] === 'string' ? build['sourceHash'] : 'c'.repeat(64);
  const header = validationSourceBytes({...raw, shardVersion, build: {...build, sourceHash}});
  files.set('shard.json', header);
  files.set('validation.json', new TextEncoder().encode(JSON.stringify({sourceHash, indexHash: hashOf(header), residentBytes: 4096, postCost: {passes: 0}})));
  return writeTar(files);
}

describe('a copy without a receipt', () => {
  const h = useCookHarness(legacyMigrationFixture.folder), {slug} = legacyMigrationFixture;
  it('cooks the raw that carries one, which holds for the head', async () => {
    const shardVersion = '5.6.7', original = receipted(h.real, shardVersion), raw = hashOf(original);
    expect(cookReceipt(readTar(original))).toBeDefined();
    const copy = writeTar(migrateShardfile(readTar(original), {hash: hashOf}).files);
    expect(cookReceipt(readTar(copy))).toBeUndefined();
    const record = {chainId: chainIdOf(FORMAT_MIGRATIONS, hashOf), digest: hashOf(copy)};
    const download = (hash: string): Promise<Uint8Array> => hash === raw ? Promise.resolve(original) : hash === record.digest
      ? Promise.resolve(copy) : Promise.reject(new Error('No such shardfile'));
    const store = folderStore(join(h.scratch, 'store-receipt')), lines: string[] = [], cookHash = 'a'.repeat(64), validator = 'b'.repeat(64);
    const worker = createCookWorker({build: 'receipt', store, launcher: h.launcher(), versioned: {store, cookVersion: '1.37.0', cookHash}, validator,
      serverPacks: join(h.scratch, 'server-receipt'), scratch: join(h.scratch, 'work-receipt'), log: line => { lines.push(line); },
      source: {heads: () => Promise.resolve([{slug, hash: raw, uploadNumber: 1, shardVersion, expected: record}]), download}});
    expect(await worker.recook(['live'])).toMatchObject([{state: 'cooked'}]);
    expect(lines).toContain(`cook ${slug} ${raw.slice(0, 12)}: from raw: the copy has no validation receipt and its raw has one`);
    // The raw's chain made the listed copy, so its cook holds for the head (CM5). This made-up old raw only validates through
    // the chain, which drops its receipt as the API's does; the live desert-ruin and thin-ice raws validate as they are and
    // keep theirs, so their cooks carry the verdict (read 12-06 from the API's live heads).
    const index = await readVersionedCook(store, {slug, shardVersion, cookVersion: '1.37.0', cookHash}, raw);
    expect(index).toMatchObject({hash: raw, provenance: {digest: record.digest}});
    expect(index?.provenance?.source).toBeUndefined();
    // HA29 (v0.1.146's prefill HOLD, proof-stranger r3): the chain's copy keeps the raw's receipt, so the index has a verdict
    expect(index?.verdict?.revision, 'the raw\'s receipt is the copy\'s').toBe(validator);
  }, 180_000);
});
