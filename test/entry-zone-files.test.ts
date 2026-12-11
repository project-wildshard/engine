// @vitest-environment happy-dom
// page-entry (a staging walk, 2026-12-11): two of five entries died "Discovery of … answered 404". A page with a zone
// table holds no zone file of its own, and the boot waited only 3 s (`PLACED_DEADLINE_MS`) for the zones' cooked indexes before it
// entered; on a slow network the zone was not in yet and its discovery and packs book were read at the page's own paths, which
// are gone. An entry now waits for the read itself (`entryZones`), the network's failures are read again, and only an answer that
// says no counts as missing (the "Wildshard was updated" card).
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { COOKED_ZONE_MISSING, entryZones, learnCookedZones, type CookedZonesRead } from '../src/client/game/grid/cookedZones';
import { PLACED_DEADLINE_MS } from '../src/client/game/grid/placedCells';
import { clearCookedObjects, contentURL } from '@wildshard/engine/boot/contentBase';
import { clearPlacedSpawns, placedSpawn } from '../src/client/game/boot/placedSpawn';
import { readZoneTable, type ZoneTable } from '../src/shared/game/grid/zoneTable';
import { cookedIndexKey } from '../src/shared/game/shardfile/cookedPackPaths';

const ORIGIN = 'https://cooked.example/', SLUG = 'entry-zone', VERSION = '0.1.0', COOK = '1.0.0', HASH = 'c'.repeat(64);
const ref = { slug: SLUG, shardVersion: VERSION, cookVersion: COOK, cookHash: HASH };
const table: ZoneTable = readZoneTable({ version: 1, from: { channel: 'staging', serial: 1, engineBuild: 'a'.repeat(40) }, cookVersion: COOK, cookHash: HASH,
  zones: [{ slug: SLUG, shardVersion: VERSION, index: cookedIndexKey(ref) }] });
const common = (name: string): string => `shards/${SLUG}/${VERSION}/common/${name}`, cooks = (name: string): string => `shards/${SLUG}/${VERSION}/cooks/${COOK}/${name}`;
const HEADER = `/shardfiles/${SLUG}/shard.json`, DISCOVERY = `/shardfiles/${SLUG}/discovery.json`;
const manifest = (tier: 'phone' | 'desktop'): string => JSON.stringify({ version: 1, shard: SLUG, tier, flow: 'client', totalBytes: 12, files: [{ url: HEADER, bytes: 12, hash: 'd'.repeat(64) }] });
const ROWS = (['phone', 'desktop'] as const).map((tier, n) => ({ url: `/assets/spawn/${SLUG}-entry-${tier}-${String(n + 1).repeat(16)}.json`, tier, set: 'entry' as const, files: 1, totalBytes: 12, wireBytes: 0 }));
const OBJECTS: Record<string, string> = { [ROWS[0]?.url.slice(1) ?? '']: cooks('m1.json'), [ROWS[1]?.url.slice(1) ?? '']: cooks('m2.json'),
  [HEADER.slice(1)]: common('h'), [DISCOVERY.slice(1)]: common('discovery') };
const INDEX = { version: 2, ...ref, hash: 'e'.repeat(64), header: HEADER.slice(1), manifests: ROWS, objects: OBJECTS };
const OBJECT_BODIES = new Map<string, unknown>([[cookedIndexKey(ref), INDEX], [cooks('m1.json'), manifest('phone')], [cooks('m2.json'), manifest('desktop')]]);

/** The cooked bucket, answering the index after `indexMs` (a slow network), or with each of `failures` first (a status, or the
 *  network's TypeError). */
function bucket({ indexMs = 0, failures = [] as (number | 'network')[] } = {}): typeof fetch & { indexReads: () => number } {
  let indexReads = 0;
  const read = async (input: string | URL | Request): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input), key = url.slice(ORIGIN.length).split('?')[0] ?? '';
    if (key === cookedIndexKey(ref)) {
      indexReads++;
      const failure = failures.shift();
      if (failure === 'network') throw new TypeError('Failed to fetch');
      if (failure !== undefined) return new Response('', { status: failure });
      if (indexMs > 0) await new Promise(resolve => { setTimeout(resolve, indexMs); });
    }
    const body = url.startsWith(ORIGIN) ? OBJECT_BODIES.get(key) : undefined;
    return body === undefined ? new Response('', { status: 404 }) : new Response(typeof body === 'string' ? body : JSON.stringify(body));
  };
  return Object.assign(read as typeof fetch, { indexReads: () => indexReads });
}
const ports = (read: typeof fetch, retryMs: readonly number[] = [0, 0]) => ({ fetch: read, signal: new AbortController().signal, origin: ORIGIN, validator: null, retryMs });

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { vi.useRealTimers(); clearCookedObjects(); clearPlacedSpawns(); });

test('an index that arrives past the title\'s 3 s still enters: the entry waits for it and reads the zone from the cook', async () => {
  const read = learnCookedZones(table, ports(bucket({ indexMs: PLACED_DEADLINE_MS + 2000 })));
  let settled = false;
  const entry = entryZones(read, table, `_${SLUG}`).then(answer => { settled = true; return answer; });
  await vi.advanceTimersByTimeAsync(PLACED_DEADLINE_MS + 500);
  // the old boot went on here with the build's paths: nothing installed, the discovery still the page's own (gone) path
  expect(settled).toBe(false);
  expect(placedSpawn(SLUG)).toBeUndefined();
  await vi.advanceTimersByTimeAsync(2000);
  expect(await entry).toEqual({ ok: true });
  expect(placedSpawn(SLUG)?.entry.phone?.url).toBe(ROWS[0]?.url);
  expect(contentURL(new URL(DISCOVERY, document.baseURI).href)).toBe(`${ORIGIN}${common('discovery')}`);
});

test('an entry waits at most its deadline, then says the files are late, never enters on the build\'s paths', async () => {
  const read = learnCookedZones(table, ports(bucket({ indexMs: 120_000 })));
  const entry = entryZones(read, table, SLUG, { deadlineMs: 30_000 });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await entry).toEqual({ ok: false, why: 'late' });
  expect(placedSpawn(SLUG)).toBeUndefined();
  await vi.advanceTimersByTimeAsync(90_000);
  await read;
});

test('a 503 and a dropped connection are read again; the zone installs and no "updated" card is raised', async () => {
  const seen: unknown[] = [], listen = (event: Event): void => { seen.push((event as CustomEvent).detail); };
  vi.useRealTimers(); // the read again waits 0 ms here, in turns a fake clock would need stepping through
  addEventListener(COOKED_ZONE_MISSING, listen);
  try {
    const read = bucket({ failures: [503, 'network'] });
    const answer = learnCookedZones(table, ports(read));
    expect(await answer).toEqual({ installed: [SLUG], missing: [], failed: [] });
    expect(read.indexReads()).toBe(3);
    expect(seen).toEqual([]);
  } finally { removeEventListener(COOKED_ZONE_MISSING, listen); }
});

test('a network that fails every read is "failed", not "missing": the entry says so and no "updated" card is raised', async () => {
  const seen: unknown[] = [], listen = (event: Event): void => { seen.push((event as CustomEvent).detail); };
  vi.useRealTimers(); // the read again waits 0 ms here, in turns a fake clock would need stepping through
  addEventListener(COOKED_ZONE_MISSING, listen);
  try {
    const read = bucket({ failures: ['network', 'network', 'network'] });
    const answer = learnCookedZones(table, ports(read));
    expect(await answer).toEqual({ installed: [], missing: [], failed: [SLUG] });
    expect(await entryZones(answer, table, SLUG)).toEqual({ ok: false, why: 'failed' });
    expect(seen).toEqual([]);
  } finally { removeEventListener(COOKED_ZONE_MISSING, listen); }
});

test('a 404 is the bucket\'s no: never read again, "missing", and the read raises the "updated" card', async () => {
  const read = bucket({ failures: [404] });
  const answer = await learnCookedZones(table, ports(read, [1000, 3000]));
  expect(answer).toEqual({ installed: [], missing: [SLUG], failed: [] });
  expect(read.indexReads()).toBe(1);
  expect(await entryZones(Promise.resolve(answer), table, SLUG)).toEqual({ ok: false, why: 'missing' });
});

test('a zone the table does not name, or a page with no table, never waits', async () => {
  const never = new Promise<CookedZonesRead>(() => undefined);
  expect(await entryZones(never, table, 'other-zone')).toEqual({ ok: true });
  expect(await entryZones(never, undefined, SLUG)).toEqual({ ok: true });
});
