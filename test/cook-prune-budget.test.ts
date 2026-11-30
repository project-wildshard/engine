import {describe, expect, it} from 'vitest';
import {planCookPrune} from '../src/cook/game/cookedPrune';
import type {ObjectHeaders, PackStore, StoredObject} from '../src/cook/game/packStore';
import {cookedIndexKey, cookedZoneCommon, type CookedShardRef} from '../src/shared/game/shardfile/cookedPackPaths';
import {pruneCookedStore, SWEEP_SKIP_MS} from '../src/scripts/cook-retention';
import {cookWithRoom, SWEEP_BEFORE_SHARE} from '../src/scripts/cook-prefill.mjs';

/** Meta odd jobs F17 (opus-pack-budget, 11-30): v0.1.105's release prefill refused Pine Hollow, `Over the pack budget:
 *  3772621676 + 301903412 out of 4000000000`. The store held 968 MB of retired 1.19 cooks (old zone versions no channel or
 *  head named), nothing on the prefill path swept, the box's nightly sweep skipped every other night, and each day's cook
 *  bumps kept every prefill a week. These pin each of those shut. */
const day = 86_400_000, now = Date.UTC(2026, 10, 30), older = now - 3 * day;
const encode = new TextEncoder();

class MemoryStore implements PackStore {
  readonly data = new Map<string, {bytes: Uint8Array; modified: number}>();
  seed(key: string, input: unknown, modified = older): void {
    this.data.set(key, {bytes: typeof input === 'string' ? encode.encode(input) : encode.encode(JSON.stringify(input)), modified});
  }
  has(key: string): Promise<boolean> {return Promise.resolve(this.data.has(key));}
  get(key: string): Promise<Uint8Array | undefined> {return Promise.resolve(this.data.get(key)?.bytes);}
  put(key: string, body: Uint8Array, _headers: ObjectHeaders): Promise<void> {
    this.data.set(key, {bytes: body, modified: now});
    return Promise.resolve();
  }
  list(prefix: string): Promise<readonly StoredObject[]> {
    return Promise.resolve([...this.data].filter(([key]) => key.startsWith(prefix)).map(([key, row]) => ({key, bytes: row.bytes.byteLength, modified: row.modified})));
  }
  remove(key: string): Promise<void> {this.data.delete(key); return Promise.resolve();}
}

const ref = (shardVersion: string, cookVersion: string, cookHash: string): CookedShardRef => ({slug: 'pine', shardVersion, cookVersion, cookHash: cookHash.repeat(64)});
const file = (name: string): string => `${cookedZoneCommon('pine')}${name.repeat(64)}.png`;
function seedIndex(store: MemoryStore, at: CookedShardRef, files: readonly string[], modified = older): string {
  for (const key of files) if (!store.data.has(key)) store.seed(key, `bytes of ${key}`, modified);
  store.seed(cookedIndexKey(at), {...at, hash: 'd'.repeat(64), objects: Object.fromEntries(files.map((key, n) => [`assets/pine/piece${n}.png`, key]))}, modified);
  return cookedIndexKey(at);
}

describe('F17: the release prefill sweeps the cooked store', () => {
  interface Row {readonly hash: string; readonly state: string; readonly detail?: string}
  const run = (used: number, passes: readonly (readonly Row[])[]): {calls: string[]; rows: Promise<Row[]>} => {
    const calls: string[] = [];
    let pass = 0;
    const rows = cookWithRoom<Row>({used: () => Promise.resolve(used), budget: 100, log: () => undefined,
      sweep: () => { calls.push('sweep'); return Promise.resolve(); },
      recook: only => { calls.push(only === undefined ? 'recook' : `recook ${[...only].join(',')}`); return Promise.resolve(passes[pass++] ?? []); }});
    return {calls, rows};
  };
  const pine: Row = {hash: 'pine', state: 'failed', detail: 'Over the pack budget: 3772621676 + 301903412 out of 4000000000'};
  it('a head refused for room is cooked again alone after one sweep', async () => {
    const {calls, rows} = run(10, [[{hash: 'nalati', state: 'cooked'}, pine], [{hash: 'pine', state: 'cooked'}]]);
    expect(await rows).toEqual([{hash: 'nalati', state: 'cooked'}, {hash: 'pine', state: 'cooked'}]);
    expect(calls).toEqual(['recook', 'sweep', 'recook pine']);
  });
  it('a store past the share is swept before the cook', async () => {
    const {calls, rows} = run(100 * SWEEP_BEFORE_SHARE + 1, [[{hash: 'pine', state: 'cooked'}]]);
    await rows;
    expect(calls).toEqual(['sweep', 'recook']);
  });
  it('a head bigger than the whole store and any other failure are not tried again', async () => {
    const never = {hash: 'big', state: 'failed', detail: 'Over the pack budget: a shard needs 500 B out of 100'};
    const {calls, rows} = run(10, [[never, {hash: 'odd', state: 'failed', detail: 'past 1500 s'}]]);
    expect(await rows).toHaveLength(2);
    expect(calls).toEqual(['recook']);
  });
});

describe('F17: the prune takes replaced prefills at once', () => {
  it('a prefill a newer prefill of the same zone version replaced goes with its files, the newest stays', async () => {
    const store = new MemoryStore(), live = ref('0.0.18', '1.21.0', 'a'), shared = file('1');
    const named = seedIndex(store, live, [shared]);
    // Two cook bumps prefilled within the hour: 1.31.0 then 1.33.0, both newer than any channel's 1.21.0.
    const first = seedIndex(store, ref('0.0.18', '1.31.0', 'b'), [shared, file('2')], now - 3_600_000);
    const second = seedIndex(store, ref('0.0.18', '1.33.0', 'c'), [shared, file('3')], now - 60_000);
    // A file no index names yet (a publish still writing) keeps the day's grace.
    store.seed(file('4'), 'in flight', now - 60_000);
    const plan = await planCookPrune(store, new Set([named]), now);
    expect([...plan.keptIndexes].sort()).toEqual([named, second].sort());
    expect(plan.indexes.map(row => row.key)).toEqual([first]);
    expect(plan.objects.map(row => row.key)).toEqual([file('2')]);
  });
  it('another zone version\'s prefill is not replaced by this one', async () => {
    const store = new MemoryStore(), named = seedIndex(store, ref('0.0.18', '1.21.0', 'a'), [file('1')]);
    const other = seedIndex(store, ref('0.0.17', '1.31.0', 'b'), [file('2')], now - 3_600_000);
    seedIndex(store, ref('0.0.18', '1.33.0', 'c'), [file('3')], now - 60_000);
    expect((await planCookPrune(store, new Set([named]), now)).keptIndexes).toContain(other);
  });
});

describe('F17: the cook service and the prefill sweep on time', () => {
  const origins = {production: 'https://production.test', staging: 'https://staging.test', preview: 'https://preview.test'};
  const live = ref('0.0.18', '1.21.0', 'a'), head = ref('0.0.19', '1.21.0', 'a'), gone = ref('0.0.16', '1.21.0', 'a');
  const read: typeof fetch = input => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname === '/deploy-chunks.json') return Promise.resolve(Response.json({format: 2, builds: [{files: [{path: 'builds/0.1.105/abc/zone-table.json'}]}]}));
    return Promise.resolve(Response.json({version: 1, zones: [{index: cookedIndexKey(live)}]}));
  };
  const seeded = (generatedAt: number): MemoryStore => {
    const store = new MemoryStore();
    seedIndex(store, live, [file('1')]); seedIndex(store, head, [file('2')]); seedIndex(store, gone, [file('3')]);
    store.seed('retained-indexes.json', {generatedAt, keepUntil: {}});
    return store;
  };
  it('the nightly sweep 24 h after the last one runs (it used to skip until 48 h)', async () => {
    const store = seeded(now - day + 5 * 60_000);
    expect(SWEEP_SKIP_MS).toBeLessThan(day - 3_600_000);
    const plan = await pruneCookedStore(store, read, [cookedIndexKey(live)], {now, dryRun: false, origins});
    expect(plan.indexes.length).toBeGreaterThan(0);
    const again = await pruneCookedStore(store, read, [cookedIndexKey(live)], {now: now + 3_600_000, dryRun: false, origins});
    expect(again.indexes).toEqual([]);
  });
  it('a sweep given the catalogue heads keeps a head\'s index at a cook a channel names', async () => {
    const store = seeded(now - 3_600_000);
    await pruneCookedStore(store, read, [], {now, dryRun: false, force: true, origins, heads: [{slug: 'pine', shardVersion: '0.0.19'}]});
    expect(await store.has(cookedIndexKey(head))).toBe(true);
    expect(await store.has(file('2'))).toBe(true);
    expect(await store.has(cookedIndexKey(gone))).toBe(false);
    expect(await store.has(file('3'))).toBe(false);
  });
});
