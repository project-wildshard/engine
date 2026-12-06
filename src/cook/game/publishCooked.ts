// oxlint-disable-next-line import/no-nodejs-modules -- The cook publishes verified files to its object store.
import {createHash} from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- Each cooked object is read from the bounded child's output.
import {readFileSync, statSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The client's output tree supplies the staged objects.
import {join} from 'node:path';
import {admissionRow, admittedRevisions, cookedContentKey, cookedIndexKey, readCookedIndexAddress, type CookedIndexAddress, type CookedShardRef} from '../../shared/game/shardfile/cookedPackPaths';
import type {CookIndex} from './cookWorker';
import type {IndexPurge} from './indexPurge';
import type {ImmutablePackStore, ObjectHeaders} from './packStore';

export type VersionedCookIndex = CookIndex & CookedIndexAddress & {readonly outputDigest: string};
export interface CookObject {
  readonly path: string;
  readonly file: string;
  /** The shardfile's own file (provenance). Since CK2 every file shares the zone store, so it no longer picks the key. */
  readonly common?: boolean;
  readonly mount?: boolean;
}

/** CK1: an index's key carries its cook version and cook hash, and `writeVersionedCook` never writes other output there. But
 *  a newer validator re-judges the same bytes and replaces the index's admission row in place (QA 11-26 row 93), so the index
 *  is never `immutable`: v0.1.108 held when cooked.wildshard.io served 27 indexes cached for a year under the old validator
 *  while R2 held the new one (meta FAST-ENGINE-RELEASE FER2c). A minute's cache keeps the page's reads cheap. */
export const INDEX_HEADERS: ObjectHeaders = {type: 'application/json', cache: 'public, max-age=60'};
const decode = new TextDecoder(), encode = new TextEncoder();
const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const suffix = (name: string): string => /(?:\.pack\.br|\.[a-z0-9]+)$/u.exec(name)?.[0] ?? '';

type ReadyCookIndex = VersionedCookIndex & {readonly check: NonNullable<CookIndex['check']>};

export async function readVersionedCook(store: Pick<ImmutablePackStore, 'get'>, ref: CookedShardRef, hash: string): Promise<ReadyCookIndex | undefined> {
  const key = cookedIndexKey(ref), bytes = await store.get(key);
  if (bytes === undefined) return undefined;
  const index = JSON.parse(decode.decode(bytes)) as VersionedCookIndex, address = readCookedIndexAddress(index);
  if (cookedIndexKey(address) !== key || address.hash !== hash) throw new Error(`Cooked identity conflicts at ${key}`);
  if (!/^[a-f0-9]{64}$/u.test(index.outputDigest) || index.check?.pass !== true
    || !Array.isArray(index.keys) || [...new Set(Object.values(address.objects))].some(value => !index.keys.includes(value))) {
    throw new Error(`Incomplete cooked index at ${key}`);
  }
  return {...index, ...address, check: index.check};
}

export interface PublishCookedOptions {
  readonly store: ImmutablePackStore;
  /** CK1: called with the object key (`common/<sha256>.jpg`), never the page path, so a content-named key reads as one. */
  readonly headers: (key: string) => ObjectHeaders;
  readonly reserve?: (objects: readonly {readonly key: string; readonly bytes: number}[]) => Promise<void>;
  readonly parallel: <T>(items: readonly T[], job: (item: T) => Promise<void>) => Promise<void>;
  /** FER16: purges a replaced index's URL from the zone cache (`indexPurge`). */
  readonly purge?: IndexPurge;
}

export async function publishCooked(options: PublishCookedOptions, ref: CookedShardRef, base: CookIndex, digestOfOutput: string,
  out: string, files: readonly CookObject[], members?: CookedIndexAddress['members']): Promise<VersionedCookIndex> {
  // CK2 (J545): every file goes to its zone's store, named by its bytes, so a cook bump or a republish keeps every unchanged
  // file's address. Only the index carries the shard version and cook. Two page paths with the same bytes share one object.
  const objects = new Map<string, string>(), mounts = new Map<string, string>(), stored = new Map<string, {at: string; key: string; bytes: number}>();
  for (const file of files) {
    const at = join(out, file.file);
    const key = cookedContentKey(ref.slug, digest(readFileSync(at)), suffix(file.path));
    objects.set(file.path, key);
    if (file.mount === true) mounts.set(`/${file.path}`, key);
    if (!stored.has(key)) stored.set(key, {at, key, bytes: statSync(at).size});
  }
  const plan = [...stored.values()];
  const ordered = (rows: ReadonlyMap<string, string>): Record<string, string> => Object.fromEntries([...rows].sort(([a], [b]) => a.localeCompare(b, 'en')));
  const index: VersionedCookIndex = {...base, ...ref, keys: [...new Set(objects.values())].sort(), objects: ordered(objects),
    outputDigest: digestOfOutput, ...(members === undefined ? {} : {members}), ...(mounts.size === 0 ? {} : {mounts: ordered(mounts)})};
  readCookedIndexAddress(index);
  await options.reserve?.(plan);
  await options.parallel(plan, async ({key, at}) => {
    await options.store.putImmutable(key, readFileSync(at), options.headers(key));
  });
  await writeVersionedCook(options.store, ref, index, options.purge);
  // CK6 (J545): a reused zone-store file was found present before the index named it, so a prune in between could take it as
  // unnamed. Once the index names it no prune will; put back any that went meanwhile.
  await options.parallel(plan, async ({key, at}) => {
    if (!await options.store.has(key)) await options.store.putImmutable(key, readFileSync(at), options.headers(key));
  });
  return index;
}

/** The index is the publication boundary. An existing address must refer to the same upload and cooked bytes. A replaced index
 *  is put with the minute-long header and its URL purged (FER16), so cooked.wildshard.io never serves the old verdict. */
export async function writeVersionedCook(store: ImmutablePackStore, ref: CookedShardRef, index: VersionedCookIndex, purge?: IndexPurge): Promise<void> {
  const existing = await readVersionedCook(store, ref, index.hash);
  if (existing !== undefined) {
    if (existing.outputDigest !== index.outputDigest) {
      // CM5 (v0.1.123's prefill): an index no validator admitted (a cook from the API's copy, which carries no receipt) holds
      // nothing a page will take, so a cook of the same upload that carries a verdict replaces it (the raw whose chain made
      // that copy). An index with any admission row stays: its output is what pages already read.
      if (admittedRevisions(existing).length > 0 || index.verdict === undefined) throw new Error(`Cook output differs at ${cookedIndexKey(ref)}`);
      await store.put(cookedIndexKey(ref), encode.encode(JSON.stringify(index)), INDEX_HEADERS);
      await purge?.([cookedIndexKey(ref)]);
      return;
    }
    // Meta QA 11-26 row 93: the same bytes, judged again by another validator. FER14 (v0.1.108): the index gains that validator's
    // admission row and keeps every row it had: cook-ahead re-judged 27 indexes under a newer main's validator while v0.1.108
    // was in flight, and replacing the row made v0.1.108's page refuse 26 of 27 zones.
    const revision = index.verdict?.revision;
    if (revision === undefined || index.verdict === undefined || admissionRow(existing, revision) !== undefined) return;
    const verdicts = {...existing.verdicts, [revision]: index.verdict};
    const merged = existing.verdict === undefined ? {...existing, verdict: index.verdict} : {...existing, verdicts};
    await store.put(cookedIndexKey(ref), encode.encode(JSON.stringify(merged)), INDEX_HEADERS);
    await purge?.([cookedIndexKey(ref)]);
    return;
  }
  try {
    await store.putImmutable(cookedIndexKey(ref), encode.encode(JSON.stringify(index)), INDEX_HEADERS);
  } catch (error) {
    const won = await readVersionedCook(store, ref, index.hash);
    if (won?.outputDigest !== index.outputDigest) throw error;
  }
}

/** Two real shardfiles witness that the cook's current output can reuse prior bytes under the same cook version. */
export async function verifyCookReuse(samples: readonly {readonly slug: string; readonly outputDigest: string}[],
  cook: (slug: string) => Promise<string>): Promise<void> {
  if (samples.length !== 2 || new Set(samples.map(sample => sample.slug)).size !== 2) throw new Error('Cook reuse requires two different zones');
  for (const row of samples) {
    const cooked = await cook(row.slug);
    if (cooked !== row.outputDigest) {
      throw new Error(`Cook output changed for ${row.slug} (${row.outputDigest.slice(0, 12)} held, ${cooked.slice(0, 12)} cooked here); bump cookVersion`);
    }
  }
}
