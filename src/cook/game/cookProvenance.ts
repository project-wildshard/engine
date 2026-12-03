/** SHARD-COMPAT FE9a: what the cook records of the copy it vouches for, as the API records a migrated copy (CP2b, CP7a): the
 * format the original was uploaded at, the migration chain engine's format runs on it, and the digest of what that chain makes
 * (the original's own SHA-256 when no step applies). A host that knows the API's digest under the same chain refuses a copy
 * whose digest differs, by slug: the two hosts ran the same code on the same bytes and must agree. */
import {migrateShardfile} from '@wildshard/format/migrate';
import type {FormatMigration} from '@wildshard/format/formatMigrations';
import {readTar, writeTar} from '@wildshard/format/tar';

/** `formatIn` and `applied` are the chain's, so a cook that ran none records neither (COOK-READS-MIGRATED CM1): a stored copy
 *  (`source: 'copy'`) records the API's digest under the cook's own chain id, and raw bytes the API's record vouches for (an
 *  identity record, or a copy whose bytes are the raw's) record the raw's digest with nothing applied. `overCopyCap` (CM2, D5):
 *  the cook ran the chain on an original the API keeps no copy of (identity, over `COPY_CAP_BYTES`): no API digest stands. */
export interface CookProvenance {readonly formatIn?: string; readonly chainId: string; readonly digest: string; readonly applied?: readonly string[]; readonly source?: 'copy'; readonly overCopyCap?: true}
/** The API's name for a record whose copy is the original itself (api-server `migrate/chain.ts` `IDENTITY`). */
export const IDENTITY = 'identity';
/** COOK-READS-MIGRATED CM2 (D5): api-server's `ADDITIVE_BYTES` (`migrate/format-chain.ts`), the largest original its Worker
 *  copies (128 MB holds the original, its copy and the tar at once). A bigger original gets the identity record and no copy,
 *  so the cook runs the chain itself when today's validator refuses it. Every identity record live on 12-03 is over it. */
export const COPY_CAP_BYTES = 24_000_000;
/** The API's record of the copy it serves for this original (`migrated_shardfiles`): its chain and digest. */
export interface ExpectedCopy {readonly chainId: string; readonly digest: string}

/** One chain run on an original, as `provenanceOf` reads it: what ran and, when a step applied, the copy's tar. */
export interface ChainedCopy {readonly from: string; readonly chainId: string; readonly applied: readonly string[]; readonly tar: () => Uint8Array}

/** COOK-READS-MIGRATED CM6: the provenance of a chain the cook already ran on `tarball`, so one cook runs it once. */
export function provenanceOf(chained: ChainedCopy, tarball: Uint8Array, hash: (bytes: Uint8Array) => string): CookProvenance {
  const digest = chained.applied.length === 0 ? hash(tarball) : hash(chained.tar());
  return {formatIn: chained.from, chainId: chained.chainId, digest, applied: chained.applied};
}

/** The chain's provenance for `tarball`, or undefined when the chain can't read it (the validator's refusal then stands). */
export function cookProvenance(tarball: Uint8Array, hash: (bytes: Uint8Array) => string, migrations?: readonly FormatMigration[]): CookProvenance | undefined {
  try {
    const chained = migrateShardfile(readTar(tarball), {hash, ...(migrations === undefined ? {} : {migrations})});
    return provenanceOf({...chained, tar: () => writeTar(chained.files)}, tarball, hash);
  } catch { return undefined; }
}

/** Why the copy disagrees with the API's, or undefined if there is no conflict. */
export function provenanceRefusal(slug: string, provenance: CookProvenance | undefined, expected: ExpectedCopy | undefined, shardVersion?: string): string | undefined {
  if (expected === undefined) return undefined;
  if (expected.chainId === IDENTITY && provenance?.overCopyCap === true) return undefined;
  // The API names the unchanged original "identity". The cook still
  // records its canonical chain ID even when that chain ran no steps.
  const matches = expected.chainId === 'identity'
    ? provenance?.applied?.length === 0
    : provenance?.chainId === expected.chainId;
  if (provenance === undefined || !matches) {
    return `${slug} shardVersion ${shardVersion ?? '(unavailable)'}: migration chain mismatch (cook ${provenance?.chainId ?? '(unreadable)'}, API ${expected.chainId})`;
  }
  if (expected.digest === provenance.digest) return undefined;
  return `${slug}: the migrated copy's digest ${provenance.digest} differs from the API's ${expected.digest} under chain ${provenance.chainId}`;
}


/** COOK-READS-MIGRATED CM1: how a cook reads a head under `COOK_READS_COPIES`. `copy` downloads the API's stored copy and runs no
 *  chain; `raw` cooks the upload, with no chain run when the record vouches for its bytes and the validator reads them. */
export type CookRoute = {readonly kind: 'copy'; readonly hash: string} | {readonly kind: 'raw'; readonly why: string};
export function cookRoute(raw: string, expected: ExpectedCopy | undefined, rawBytes?: number, cap: number = COPY_CAP_BYTES): CookRoute {
  if (expected === undefined) return {kind: 'raw', why: 'no copy listed'};
  if (expected.chainId === IDENTITY) return {kind: 'raw', why: rawBytes !== undefined && rawBytes > cap ? 'over the copy cap' : 'identity record'};
  if (expected.digest === raw) return {kind: 'raw', why: 'the copy is the raw'};
  return {kind: 'copy', hash: expected.digest};
}
/** CM1, D4: under `COOK_READS_COPIES` a head with a stored copy is cooked from it, so an index cooked from its raw (before the
 *  switch) is cooked again, once. Any other head keeps what it holds. */
export const routeHolds = (readsCopies: boolean, raw: string, expected: ExpectedCopy | undefined, held: CookProvenance | undefined): boolean =>
  !readsCopies || cookRoute(raw, expected).kind !== 'copy' || held?.source === 'copy';

/** One migrated copy the API lists in a channel block (`channels.<name>.migrations`). */
export interface ListedCopy {readonly raw: string; readonly format: string; readonly hash?: string | undefined; readonly chainId: string; readonly status: string}

/** SHARD-COMPAT CP2b2b: the API's copy of `raw` at `format` (the engine's), as the cook must match it; undefined with none. */
export function expectedCopyOf(raw: string, listed: readonly ListedCopy[], format: string): ExpectedCopy | undefined {
  const row = listed.find(copy => copy.raw === raw && copy.format === format && copy.status === 'ok' && copy.hash !== undefined);
  return row?.hash === undefined ? undefined : {chainId: row.chainId, digest: row.hash};
}
