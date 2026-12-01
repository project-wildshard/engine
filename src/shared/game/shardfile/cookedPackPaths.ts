import type {CookedPartMember} from '@wildshard/engine/boot/tables';
import {contentHash} from './contentHash';

export const COOKED_BUCKET = 'wildshard-cooked';
export const COOKED_ORIGIN = 'https://cooked.wildshard.io/';
const RETIRED_PACK_ORIGINS: ReadonlySet<string> = new Set(['https://packs.wildshard.io', 'https://wildshard-packs.wildshard.workers.dev']);

/** RETIRE-PACKS-BUCKET RP5 (D1): a room reads only the cooked store. A box whose `PACK_ORIGIN` still names the
 *  retired packs bucket (its setup moves it only for every channel at once) reads `COOKED_ORIGIN`; a rig's own
 *  origin, a `file:` folder or any other store, is kept. */
export function roomPackOrigin(packOrigin: string): string {
  const bare = packOrigin.replace(/\/+$/u, '');
  return RETIRED_PACK_ORIGINS.has(bare) ? COOKED_ORIGIN : packOrigin;
}

export interface CookedShardRef {
  readonly slug: string;
  readonly shardVersion: string;
  readonly cookVersion: string;
  readonly cookHash: string;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const INTEGER = String.raw`(?:0|[1-9][0-9]*)`;
const CORE = String.raw`${INTEGER}\.${INTEGER}\.${INTEGER}`;
const PRERELEASE = String.raw`(?:${INTEGER}|[0-9]*[A-Za-z-][0-9A-Za-z-]*)`;
const COOK_VERSION = new RegExp(`^${CORE}$`, 'u');
const SHARD_VERSION = new RegExp(String.raw`^${CORE}(?:-${PRERELEASE}(?:\.${PRERELEASE})*)?$`, 'u');
const HASH = /^[a-f0-9]{64}$/u;
const PATH_SEGMENT = /^[\w-][\w.-]*$/u;

/** Meta FAST-ENGINE-RELEASE FER14 (v0.1.108): an index keeps one admission row per shardfile validator. `verdict` is the
 *  first; `verdicts` holds every later one by its revision, so a newer validator's cook (cook-ahead on a newer main, at the
 *  same cook key) never takes away the row a release in flight, or a live page, admits by. */
export interface AdmissionRows<T extends {readonly revision?: string}> { readonly verdict?: T | undefined; readonly verdicts?: Readonly<Record<string, T>> | undefined }
/** The index's admission row for `validator`, or undefined when it holds none. */
export function admissionRow<T extends {readonly revision?: string}>(index: AdmissionRows<T>, validator: string): T | undefined {
  if (index.verdict?.revision === validator) return index.verdict;
  const row = index.verdicts?.[validator];
  return row?.revision === validator ? row : undefined;
}
/** Every validator revision an index admits by. */
export function admittedRevisions(index: AdmissionRows<{readonly revision?: string}>): string[] {
  const all = [index.verdict?.revision, ...Object.values(index.verdicts ?? {}).map(row => row.revision)];
  return [...new Set(all.filter((revision): revision is string => typeof revision === 'string'))];
}

export function cookedShardPrefix({slug, shardVersion}: Pick<CookedShardRef, 'slug' | 'shardVersion'>): string {
  if (!SLUG.test(slug) || !SHARD_VERSION.test(shardVersion)) throw new Error('Invalid cooked shard identity');
  return `shards/${slug}/${shardVersion}/`;
}

export function cookedVersionPrefix(ref: Pick<CookedShardRef, 'slug' | 'shardVersion' | 'cookVersion'>): string {
  if (!COOK_VERSION.test(ref.cookVersion)) throw new Error('Invalid cook version');
  return `${cookedShardPrefix(ref)}cooks/${ref.cookVersion}/`;
}

export function cookedIndexKey(ref: CookedShardRef): string {
  if (!HASH.test(ref.cookHash)) throw new Error('Invalid cook hash');
  return `${cookedVersionPrefix(ref)}${ref.cookHash}/index.json`;
}

/** CK2 (J545): a content name, `<sha256><ext>`; `.pack.br` is one extension. */
const CONTENT_NAME = /^[a-f0-9]{64}(?:\.pack\.br|\.[a-z0-9]+)?$/u;

/** CK2 (J545): one store per zone, across its shard versions and cook versions. A shard version is `X.Y.Z…`, never `common`. */
export function cookedZoneCommon(slug: string): string {
  if (!SLUG.test(slug)) throw new Error('Invalid cooked shard identity');
  return `shards/${slug}/common/`;
}

/** CK2 (J545): where the cook stores a file: its zone's store, named by its bytes, so its address moves only when they do. */
export function cookedContentKey(slug: string, sha256: string, ext: string): string {
  const name = `${sha256}${ext}`;
  if (!CONTENT_NAME.test(name)) throw new Error('Invalid cooked content name');
  return `${cookedZoneCommon(slug)}${name}`;
}

/** CK4: a key this shard version's index may name: a content file in its zone's store (CK2), or PV24's per-version `common/`
 *  and `cooks/<cookVersion>/` keys, which older indexes name. Another zone's key, or anything else, never is. */
export function cookedKeyOwned(ref: CookedShardRef, key: string): boolean {
  const zone = cookedZoneCommon(ref.slug);
  if (key.startsWith(zone)) return CONTENT_NAME.test(key.slice(zone.length));
  const common = `${cookedShardPrefix(ref)}common/`, cook = cookedVersionPrefix(ref);
  const prefix = key.startsWith(common) ? common : key.startsWith(cook) ? cook : undefined;
  return prefix !== undefined && key.slice(prefix.length).split('/').every(part => PATH_SEGMENT.test(part));
}

/** Maps a page path to an object this exact shard version owns (`cookedKeyOwned`). */
export function cookedObjectKey(ref: CookedShardRef, objects: Readonly<Record<string, string>>, path: string): string | undefined {
  const logical = path.split('?')[0]?.replace(/^\//u, '') ?? '';
  const key = Object.hasOwn(objects, logical) ? objects[logical] : undefined;
  if (key === undefined) return undefined;
  if (!cookedKeyOwned(ref, key)) throw new Error(`Cook object outside its shard version: ${logical}`);
  return key;
}

/** Address fields common to the client, the room and the cook's collection. */
export interface CookedIndexAddress extends CookedShardRef {
  readonly hash: string;
  readonly objects: Readonly<Record<string, string>>;
  readonly mounts?: Readonly<Record<string, string>>;
  readonly members?: Readonly<Record<string, CookedPartMember>>;
}

export function cookedMemberAddresses(address: CookedIndexAddress, at: (key: string) => string): readonly (readonly [string, CookedPartMember])[] {
  return Object.entries(address.members ?? {}).map(([path, member]) => {
    const key = cookedObjectKey(address, address.objects, member.part);
    if (key === undefined) throw new Error(`Cannot address cooked part for ${path}`);
    return [`/${path}`, {...member, part: at(key)}] as const;
  });
}

export async function checkedCookedMember(part: Uint8Array, member: CookedPartMember): Promise<Uint8Array<ArrayBuffer>> {
  const end = member.offset + member.bytes;
  if (end > part.byteLength) throw new Error('Truncated cooked member');
  const bytes = Uint8Array.from(part.subarray(member.offset, end));
  if (await contentHash(bytes) !== member.hash) throw new Error('Cooked member digest differs');
  return bytes;
}

const record = (input: unknown): input is Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input);

function readObjects(input: unknown, ref: CookedShardRef): Readonly<Record<string, string>> {
  if (!record(input)) throw new Error('Cook index has no object table');
  const objects = Object.fromEntries(Object.entries(input).map(([path, key]) => {
    if (!path.split('/').every(part => PATH_SEGMENT.test(part)) || typeof key !== 'string') throw new Error('Invalid cook object');
    return [path, key];
  }));
  for (const path of Object.keys(objects)) cookedObjectKey(ref, objects, path);
  return objects;
}

function readMembers(input: unknown, objects: Readonly<Record<string, string>>): Readonly<Record<string, CookedPartMember>> {
  if (!record(input)) throw new Error('Invalid cooked part members');
  return Object.fromEntries(Object.entries(input).map(([path, value]) => {
    if (!path.split('/').every(part => PATH_SEGMENT.test(part)) || Object.hasOwn(objects, path) || !record(value)) {
      throw new Error('Invalid cooked member path');
    }
    const {part, offset, bytes, hash} = value;
    if (typeof part !== 'string' || !/^assets\/spawn\/(?:parts|server)\//u.test(part) || !Object.hasOwn(objects, part)
      || typeof offset !== 'number' || typeof bytes !== 'number' || offset < 0 || bytes < 0
      || !Number.isSafeInteger(offset) || !Number.isSafeInteger(bytes) || !Number.isSafeInteger(offset + bytes)
      || typeof hash !== 'string' || !HASH.test(hash)) throw new Error('Invalid cooked member address');
    return [path, {part, offset, bytes, hash}];
  }));
}

export function readCookedIndexAddress(input: unknown): CookedIndexAddress {
  if (!record(input)) throw new Error('Invalid cook index');
  const {slug, shardVersion, cookVersion, cookHash, hash} = input;
  if (typeof slug !== 'string' || typeof shardVersion !== 'string' || typeof cookVersion !== 'string'
    || typeof cookHash !== 'string' || typeof hash !== 'string' || !HASH.test(hash)) throw new Error('Invalid cook index identity');
  const ref = {slug, shardVersion, cookVersion, cookHash};
  cookedIndexKey(ref);
  const objects = readObjects(input['objects'], ref);
  const members = input['members'] === undefined ? undefined : readMembers(input['members'], objects);
  const base = {...ref, hash, objects, ...(members === undefined ? {} : {members})};
  if (input['mounts'] === undefined) return base;
  if (!record(input['mounts'])) throw new Error('Invalid cook mounts');
  const mounts = Object.fromEntries(Object.entries(input['mounts']).map(([url, key]) => {
    if (!url.startsWith('/') || typeof key !== 'string' || cookedObjectKey(ref, objects, url) !== key) throw new Error('Invalid cook mount');
    return [url, key];
  }));
  return {...base, mounts};
}
