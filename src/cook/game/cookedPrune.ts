import { cookedIndexKey, readCookedIndexAddress } from '../../shared/game/shardfile/cookedPackPaths';
import type { PackStore, StoredObject } from './packStore';

const INDEX = /^shards\/[^/]+\/[^/]+\/cooks\/[^/]+\/[a-f0-9]{64}\/index\.json$/u;
/** A versioned cook index key (`shards/<slug>/<shardVersion>/cooks/<cookVersion>/<cookHash>/index.json`). */
export function isCookedIndexKey(key: string): boolean { return INDEX.test(key); }
/** PV24 per-version keys, and CK2 (J545) zone-store keys `shards/<slug>/common/<sha256><ext>`. */
const OWNED = /^shards\/[^/]+\/(?:[^/]+\/(?:common\/|cooks\/)[\w./-]+|common\/[a-f0-9]{64}(?:\.pack\.br|\.[a-z0-9]+)?)$/u;
const DAY_MS = 24 * 60 * 60_000;
/** PV29: a cook version newer than every one a channel names is a prefill for the next release (PV26); its indexes stay this
 *  long after they were written, so the nightly prune never takes it before that release's staging cut names it. */
export const PREFILL_KEEP_MS: number = 7 * DAY_MS;
const COOK_VERSION = /^shards\/[^/]+\/[^/]+\/cooks\/(\d+)\.(\d+)\.(\d+)\//u;
const versionOf = (key: string): readonly number[] | undefined => COOK_VERSION.exec(key)?.slice(1, 4).map(Number);
const newer = (left: readonly number[], right: readonly number[]): boolean => {
  for (let at = 0; at < 3; at++) if ((left[at] ?? 0) !== (right[at] ?? 0)) return (left[at] ?? 0) > (right[at] ?? 0);
  return false;
};

export interface CookPrunePlan {
  readonly keptIndexes: readonly string[];
  readonly keptObjects: number;
  readonly indexes: readonly StoredObject[];
  readonly objects: readonly StoredObject[];
  readonly bytes: number;
}

/** Every object the indexes at `keys` name. An index that left while reading refuses: nothing may be deleted on a guess. */
export async function namedObjects(store: Pick<PackStore, 'get'>, keys: readonly string[]): Promise<Set<string>> {
  const named = new Set<string>(), decode = new TextDecoder();
  for (const key of keys) {
    const bytes = await store.get(key);
    if (bytes === undefined) throw new Error(`Cook prune keep index left while reading: ${key}`);
    const address = readCookedIndexAddress(JSON.parse(decode.decode(bytes)) as unknown);
    if (cookedIndexKey(address) !== key) throw new Error(`Cook prune index does not match its key: ${key}`);
    for (const object of Object.values(address.objects)) named.add(object);
  }
  return named;
}

/** The objects the indexes at `keys` name, reading each as best it can: a dead index that is gone or unreadable names nothing. */
async function deadObjects(store: Pick<PackStore, 'get'>, keys: readonly string[]): Promise<Set<string>> {
  const named = new Set<string>(), decode = new TextDecoder();
  for (const key of keys) {
    try {
      const bytes = await store.get(key);
      if (bytes === undefined) continue;
      for (const object of Object.values(readCookedIndexAddress(JSON.parse(decode.decode(bytes)) as unknown).objects)) named.add(object);
    } catch { /* an unreadable dead index leaves its files to the age rule */ }
  }
  return named;
}

/** Keep named indexes and uploads still being published. A bad or missing named index prevents all deletion.
 *  Meta odd jobs F17 (11-30, v0.1.105 held on one zone): a cook bump a day kept every prefill a week, so prefills stacked. A
 *  prefill (a cook newer than every named one) that a newer prefill of the same zone version has replaced is kept by
 *  neither the prefill week nor the day's grace, and a file only dead indexes name goes at once: its cook finished (the
 *  index is written last), and a cook that reuses it puts it back after its own index lands (CK6). The day's grace
 *  stays for files no index names, which a publish may still be writing. */
export async function planCookPrune(store: Pick<PackStore, 'list' | 'get'>, named: ReadonlySet<string>, now: number): Promise<CookPrunePlan> {
  if (named.size === 0) throw new Error('Cook prune needs the live and carried index keys');
  const rows = (await store.list('shards/')).filter(row => OWNED.test(row.key));
  const indexes = rows.filter(row => INDEX.test(row.key)), present = new Set(indexes.map(row => row.key));
  const missing = [...named].filter(key => !present.has(key));
  if (missing.length > 0) throw new Error(`Cook prune keep index missing: ${missing[0] ?? ''}`);
  const newest = [...named].map(versionOf).reduce<readonly number[] | undefined>((best, version) =>
    version === undefined || best !== undefined && !newer(version, best) ? best : version, undefined);
  const ahead = (row: StoredObject): readonly number[] | undefined => {
    const version = versionOf(row.key);
    return newest !== undefined && version !== undefined && newer(version, newest) ? version : undefined;
  };
  /** The newest prefill cook per zone version (`shards/<slug>/<shardVersion>/`). */
  const zoneOf = (key: string): string => key.split('/').slice(0, 3).join('/');
  const latest = new Map<string, readonly number[]>();
  for (const row of indexes) {
    const version = ahead(row), zone = zoneOf(row.key), best = latest.get(zone);
    if (version !== undefined && (best === undefined || newer(version, best))) latest.set(zone, version);
  }
  const replaced = (row: StoredObject): boolean => {
    const version = ahead(row), best = latest.get(zoneOf(row.key));
    return version !== undefined && best !== undefined && newer(best, version);
  };
  const prefill = (row: StoredObject): boolean => ahead(row) !== undefined && now - row.modified < PREFILL_KEEP_MS;
  const keptIndexes = indexes.filter(row => named.has(row.key) || !replaced(row) && (now - row.modified < DAY_MS || prefill(row))).map(row => row.key);
  const retained = new Set(keptIndexes), keptObjects = await namedObjects(store, keptIndexes);
  const deadIndexes = indexes.filter(row => !retained.has(row.key));
  const finished = await deadObjects(store, deadIndexes.map(row => row.key));
  const objects = rows.filter(row => !INDEX.test(row.key) && !keptObjects.has(row.key) && (finished.has(row.key) || now - row.modified >= DAY_MS));
  const bytes = [...deadIndexes, ...objects].reduce((sum, row) => sum + row.bytes, 0);
  return {keptIndexes, keptObjects: keptObjects.size, indexes: deadIndexes, objects, bytes};
}
