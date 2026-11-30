import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {cookedContentKey, cookedIndexKey, cookedShardPrefix, cookedZoneCommon, type CookedShardRef} from '../shared/game/shardfile/cookedPackPaths.ts';
import {folderStore} from '../cook/game/packStore.ts';
import {publishCooked} from '../cook/game/publishCooked.ts';
import {objectHeaders, type CookIndex} from '../cook/game/cookWorker.ts';
import {carriedCookIndexes, keepCookIndexes, pruneCookedStore} from './cook-retention.ts';
import {PREFILL_KEEP_MS} from '../cook/game/cookedPrune.ts';
import type {ObjectHeaders, PackStore, StoredObject} from '../cook/game/packStore.ts';

const day = 86_400_000, now = Date.UTC(2026, 10, 26), older = now - 3 * day;
const origins = {production: 'https://production.test', staging: 'https://staging.test', preview: 'https://preview.test'};
const active = {slug: 'fixture', shardVersion: '0.0.1', cookVersion: '1.0.0', cookHash: 'a'.repeat(64)};
const carried = {...active, shardVersion: '0.0.2', cookHash: 'b'.repeat(64)};
const gone = {...active, shardVersion: '0.0.3', cookHash: 'c'.repeat(64)};
const tablePath = 'builds/0.1.97/abc1234/zone-table.json';
const hash = 'd'.repeat(64);
const response = (body: unknown): Response => Response.json(body);

const read: typeof fetch = async input => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.pathname === '/deploy-chunks.json') {
    return response({format: 2, builds: [{files: []},
      {files: url.origin === origins.preview ? [{path: tablePath}] : []}]});
  }
  if (url.origin === origins.preview && url.pathname === `/${tablePath}`) {
    return response({version: 1, zones: [{index: cookedIndexKey(carried)}]});
  }
  throw new Error(`Unexpected read: ${url.href}`);
};

class MemoryStore implements PackStore {
  private data = new Map<string, {bytes: Uint8Array; modified: number}>();
  readonly removed: string[] = [];
  private readonly encode = new TextEncoder();
  seed(key: string, input: unknown): void {
    this.data.set(key, {bytes: this.encode.encode(JSON.stringify(input)), modified: older});
  }
  has(key: string): Promise<boolean> {return Promise.resolve(this.data.has(key));}
  get(key: string): Promise<Uint8Array | undefined> {return Promise.resolve(this.data.get(key)?.bytes);}
  put(key: string, body: Uint8Array, _headers: ObjectHeaders): Promise<void> {
    this.data.set(key, {bytes: body, modified: now});
    return Promise.resolve();
  }
  list(prefix: string): Promise<readonly StoredObject[]> {
    return Promise.resolve([...this.data].filter(([key]) => key.startsWith(prefix)).map(([key, row]) =>
      ({key, bytes: row.bytes.byteLength, modified: row.modified})));
  }
  remove(key: string): Promise<void> {this.removed.push(key); this.data.delete(key); return Promise.resolve();}
}

function seedIndex(store: MemoryStore, ref: CookedShardRef): string {
  const part = `${cookedShardPrefix(ref)}common/piece.png`;
  store.seed(part, 'source bytes');
  store.seed(cookedIndexKey(ref), {...ref, hash, objects: {'assets/fixture/piece.png': part}});
  return part;
}

await test('preview carried builds keep their indexes and common objects after staging moves on', async () => {
  const store = new MemoryStore(), currentPart = seedIndex(store, active), carriedPart = seedIndex(store, carried), oldPart = seedIndex(store, gone);
  const orphan = `${cookedShardPrefix(active)}common/orphan.png`;
  store.seed(orphan, 'unreferenced');
  const tables = await carriedCookIndexes(read, origins);
  assert.deepEqual(tables.find(row => row.channel === 'preview')?.indexes, [cookedIndexKey(carried)]);
  const dryRun = await pruneCookedStore(store, read, [cookedIndexKey(active)], {dryRun: true, origins, now});
  assert.deepEqual(store.removed, []);
  assert.deepEqual(dryRun.indexes.map(row => row.key), [cookedIndexKey(gone)]);
  assert.deepEqual(new Set(dryRun.objects.map(row => row.key)), new Set([oldPart, orphan]));
  await pruneCookedStore(store, read, [cookedIndexKey(active)], {dryRun: false, origins, now});
  assert.ok(await store.has(currentPart));
  assert.ok(await store.has(carriedPart));
  assert.ok(await store.has(cookedIndexKey(carried)));
  assert.deepEqual(new Set(store.removed), new Set([cookedIndexKey(gone), oldPart, orphan]));
});

await test('production keeps a dropped index for seven days and staging for one', () => {
  const channels = [{channel: 'production', indexes: [cookedIndexKey(active)]},
    {channel: 'staging', indexes: [cookedIndexKey(carried)]}] as const;
  const kept = keepCookIndexes({}, channels, now);
  const dropped = keepCookIndexes(kept, [], now + day, channels);
  assert.deepEqual(dropped, {[cookedIndexKey(active)]: now + 8 * day, [cookedIndexKey(carried)]: now + 2 * day});
  assert.deepEqual(keepCookIndexes(dropped, [], now + 2 * day), {[cookedIndexKey(active)]: now + 8 * day});
  assert.deepEqual(keepCookIndexes(dropped, [], now + 8 * day), {});
});

await test('a missing kept index prevents any delete', async () => {
  const store = new MemoryStore();
  seedIndex(store, gone);
  await assert.rejects(pruneCookedStore(store, read, [cookedIndexKey(active)], {dryRun: false, origins, now}), /keep index missing/u);
  assert.deepEqual(store.removed, []);
});

// PV29: PV26 prefilled the next release's cook (1.21.0) a day before any channel named it; the nightly prune kept only named
// indexes and those under a day old, so it would have taken the prefill. A retired version (older than every named one) goes.
await test('a prefill of a newer cook version stays seven days, and a retired version goes', async () => {
  const store = new MemoryStore();
  const prefill = {...active, cookVersion: '1.21.0', cookHash: 'e'.repeat(64)}, retired = {...active, cookVersion: '0.9.0', cookHash: 'f'.repeat(64)};
  seedIndex(store, active); seedIndex(store, carried);
  const prefillPart = `${cookedShardPrefix(prefill)}cooks/1.21.0/${prefill.cookHash}/piece.ktx2`, retiredPart = `${cookedShardPrefix(retired)}cooks/0.9.0/${retired.cookHash}/piece.ktx2`;
  store.seed(prefillPart, 'prefill bytes'); store.seed(retiredPart, 'retired bytes');
  store.seed(cookedIndexKey(prefill), {...prefill, hash, objects: {'assets/fixture/piece.ktx2': prefillPart}});
  store.seed(cookedIndexKey(retired), {...retired, hash, objects: {'assets/fixture/piece.ktx2': retiredPart}});
  const plan = await pruneCookedStore(store, read, [cookedIndexKey(active)], {dryRun: true, origins, now});
  assert.ok(plan.keptIndexes.includes(cookedIndexKey(prefill)));
  assert.deepEqual(new Set([...plan.indexes, ...plan.objects].map(row => row.key)), new Set([cookedIndexKey(retired), retiredPart]));
  // past seven days the prefill is no longer ahead of a release: it goes too
  const late = await pruneCookedStore(store, read, [cookedIndexKey(active)], {dryRun: true, origins, now: older + PREFILL_KEEP_MS + 1});
  assert.ok(late.indexes.some(row => row.key === cookedIndexKey(prefill)));
});

await test('a forced sweep runs even when the nightly one ran within the day', async () => {
  const store = new MemoryStore();
  seedIndex(store, active); seedIndex(store, carried); const oldPart = seedIndex(store, gone);
  await store.put('retained-indexes.json', new TextEncoder().encode(JSON.stringify({generatedAt: now - 60_000, keepUntil: {}})), {type: 'application/json', cache: 'private, no-store'});
  const skipped = await pruneCookedStore(store, read, [cookedIndexKey(active)], {dryRun: false, origins, now});
  assert.deepEqual(skipped.indexes, []); assert.equal(store.removed.length, 0);
  await pruneCookedStore(store, read, [cookedIndexKey(active)], {dryRun: false, force: true, origins, now});
  assert.ok(store.removed.includes(cookedIndexKey(gone)) && store.removed.includes(oldPart));
});

// CK6 (J545): every cook of a zone shares `shards/<slug>/common/`, so files outlive the index that wrote them.
const zoneFile = (name: string): string => `${cookedZoneCommon('fixture')}${name.repeat(64).slice(0, 64)}.png`;
function seedZoneIndex(store: MemoryStore, ref: CookedShardRef, files: readonly string[]): void {
  for (const file of files) store.seed(file, 'zone bytes');
  store.seed(cookedIndexKey(ref), {...ref, hash, objects: Object.fromEntries(files.map((file, at) => [`assets/fixture/piece${at}.png`, file]))});
}

await test('CK6: a zone-store file stays while any kept index names it and goes a day after none does', async () => {
  const store = new MemoryStore(), shared = zoneFile('1'), onlyGone = zoneFile('2');
  seedZoneIndex(store, active, [shared]); seedZoneIndex(store, carried, [shared]); seedZoneIndex(store, gone, [shared, onlyGone]);
  await pruneCookedStore(store, read, [cookedIndexKey(active)], {dryRun: false, origins, now});
  assert.ok(await store.has(shared));
  assert.deepEqual(new Set(store.removed), new Set([cookedIndexKey(gone), onlyGone]));
});

await test('CK6: an index a cook writes while the prune runs keeps the old file it reused', async () => {
  const store = new MemoryStore(), reused = zoneFile('3'), next = {...active, cookVersion: '1.1.0', cookHash: '9'.repeat(64)};
  seedZoneIndex(store, active, []); seedZoneIndex(store, carried, []); seedZoneIndex(store, gone, [reused]);
  const remove = store.remove.bind(store);
  // The cook lands its index the moment the prune starts deleting: after the plan listed, before the files go.
  store.remove = async (key: string): Promise<void> => {
    if (!await store.has(cookedIndexKey(next))) await store.put(cookedIndexKey(next), new TextEncoder().encode(JSON.stringify({...next, hash, objects: {'assets/fixture/piece.png': reused}})), {type: 'application/json', cache: 'immutable'});
    return remove(key);
  };
  const done = await pruneCookedStore(store, read, [cookedIndexKey(active)], {dryRun: false, origins, now});
  assert.ok(await store.has(reused));
  assert.deepEqual(done.objects, []);
});

await test('CK6: a prune between a cook finding a file and writing its index leaves a complete index', async () => {
  const root = (mkdirSync(resolve('tmp/cook-retention-proof'), {recursive: true}), mkdtempSync(resolve('tmp/cook-retention-proof/ck6-'))), out = join(root, 'out'), file = 'assets/fixture/piece.png';
  try {
    mkdirSync(join(out, 'assets/fixture'), {recursive: true}); writeFileSync(join(out, file), 'reused bytes');
    const disk = folderStore(join(root, 'r2')), ref = {...active, cookVersion: '1.1.0', cookHash: '8'.repeat(64)};
    const key = cookedContentKey(ref.slug, createHash('sha256').update('reused bytes').digest('hex'), '.png');
    await disk.putImmutable(key, new TextEncoder().encode('reused bytes'), objectHeaders(key));
    // The sweep takes the file (no index names it yet) just before the cook writes its index.
    const store = {...disk, putImmutable: async (at: string, body: Uint8Array, headers: ObjectHeaders): Promise<void> => {
      if (at === cookedIndexKey(ref)) await disk.remove(key);
      await disk.putImmutable(at, body, headers);
    }};
    const index = {slug: ref.slug, hash, check: {pass: true}} as unknown as CookIndex;
    const published = await publishCooked({store, headers: objectHeaders, parallel: async (rows, run) => {await Promise.all(rows.map(run));}},
      ref, index, 'c'.repeat(64), out, [{path: file, file, common: true, mount: true}]);
    for (const object of Object.values(published.objects)) assert.ok(await disk.has(object), `${object} is back`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

// CK5 (J545): the move to zone stores copies nothing. Old cook versions keep their per-version keys while a channel names
// them; a rollback to one inside its retention window still finds every file. "Enters" here: every object the index names
// is in the store, and the index reads (readCookedIndexAddress through cookedIndexKey) as a page reads it.
await test('CK5: the move breaks no channel and no rollback', async () => {
  const store = new MemoryStore(), oldRef = {...active, cookVersion: '1.21.0', cookHash: '5'.repeat(64)};
  const newRef = {...active, cookVersion: '1.22.0', cookHash: '6'.repeat(64)}, oldPart = `${cookedShardPrefix(oldRef)}common/${'7'.repeat(64)}.png`;
  store.seed(oldPart, 'old layout');
  store.seed(cookedIndexKey(oldRef), {...oldRef, hash, objects: {'assets/fixture/piece.png': oldPart}});
  seedZoneIndex(store, newRef, [zoneFile('4')]);
  const enters = async (ref: CookedShardRef): Promise<boolean> => {
    const bytes = await store.get(cookedIndexKey(ref));
    if (bytes === undefined) return false;
    const index = JSON.parse(new TextDecoder().decode(bytes)) as {objects: Record<string, string>};
    return (await Promise.all(Object.values(index.objects).map(key => store.has(key)))).every(Boolean);
  };
  const channels = (production: CookedShardRef, staging: CookedShardRef): typeof fetch => async input => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname === '/deploy-chunks.json') return response({format: 2, builds: [{files: url.origin === origins.preview ? [] : [{path: tablePath}]}]});
    return response({version: 1, zones: [{index: cookedIndexKey(url.origin === origins.production ? production : staging)}]});
  };
  // Production on the old cook, staging on the new: both enter after the prune.
  await pruneCookedStore(store, channels(oldRef, newRef), [], {dryRun: false, force: true, origins, now: now + 2 * day});
  assert.ok(await enters(oldRef)); assert.ok(await enters(newRef));
  // Production moves on: the old cook is kept seven days for a rollback, and enters again when production names it.
  await pruneCookedStore(store, channels(newRef, newRef), [], {dryRun: false, force: true, origins, now: now + 3 * day});
  assert.ok(await enters(newRef)); assert.ok(await enters(oldRef), 'a rollback inside the window enters');
  // Past production's seven days the old cook goes, and the new one still enters.
  await pruneCookedStore(store, channels(newRef, newRef), [], {dryRun: false, force: true, origins, now: now + 11 * day});
  assert.ok(await enters(newRef)); assert.equal(await enters(oldRef), false);
});
