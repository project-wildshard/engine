import {afterEach, expect, test, vi} from 'vitest';
import {currentSpawnDownload, retrySpawnDownload, setSpawnPacks, startSpawnDownload} from '../src/client/game/boot/spawnDownload';

const initialStorage = globalThis.localStorage;
afterEach(() => { setSpawnPacks(false); vi.unstubAllGlobals(); vi.stubGlobal('localStorage', initialStorage); });

const BOOK = /\/assets\/spawn\/packs-[^/]+\.json$/u;
const body = new Uint8Array([1, 2, 3]), file = {url: '/shardfiles/fixture/blobs/bin/a.bin', bytes: 3, hash: '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81'};
const manifestOf = (slug: string, parts: boolean): string => JSON.stringify({version: 1, shard: slug, tier: 'phone', flow: 'client', files: [file], totalBytes: 3, ...(parts ? {parts: []} : {})});
interface Address {url: string; bytes: number; totalBytes: number; files: number}
const addressOf = (url: string, text: string): Address => ({url, bytes: text.length, totalBytes: 3, files: 1});

/** One Runtime packs download of `slug` against a served packs book; returns the download and every URL read. The
 * build id is the slug's own: the reader keeps one good book per build URL. */
function run(slug: string, book: (whole: Address, fallback: Address, init?: RequestInit) => Response | Promise<Response>, wholeParts = true, storedSlug = slug) {
  const fallbackText = manifestOf(storedSlug, false), wholeText = manifestOf(storedSlug, wholeParts);
  const fallback = addressOf(`/assets/spawn/${slug}-client-phone-0123456789abcdef.json`, fallbackText);
  const whole = addressOf(`/assets/spawn/${slug}-client-phone-fedcba9876543210.json`, wholeText);
  vi.stubGlobal('document', {baseURI: 'http://localhost/', getElementById: () => ({textContent: JSON.stringify({spawnManifests: {
    cacheName: 'ws-assets-v1', client: {[storedSlug]: {phone: fallback}}}})})});
  vi.stubGlobal('caches', undefined); vi.stubGlobal('__BUILD_ID__', `build-${slug}`);
  const reads: string[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input); reads.push(url);
    const path = new URL(url).pathname;
    return Promise.resolve(BOOK.test(path) ? book(whole, fallback, init) : path === whole.url ? new Response(wholeText)
      : path === fallback.url ? new Response(fallbackText) : path === file.url ? new Response(body) : new Response(null, {status: 404}));
  });
  setSpawnPacks(true);
  const download = startSpawnDownload(slug, 'client', 'phone');
  if (download === null) throw new Error('Missing spawn download');
  return {download, reads};
}
const entry = (slug: string, address: Address) => ({client: {[slug]: {phone: address}}});

// sp-x9's reviews of 40bc516d5c and bbceabe137: with Runtime packs on, any book that is not this build's whole-level
// book fails the download (admission refuses control with the reason); the default set never runs as complete.
test.each([
  ['a missing book', 'book-missing', () => new Response(null, {status: 404}), 'Packs book unavailable (404)'],
  ['an unreadable book', 'book-broken', () => new Response('{not json'), 'JSON'],
  ['the default book in its place', 'book-default', (_whole: Address, fallback: Address) => Response.json({cacheName: 'ws-assets-v1', ...entry('book-default', fallback)}),
    'not this build\'s whole-level book'],
  ['another build\'s book', 'book-stale', (whole: Address) => Response.json({book: 'packs', build: 'old-build', ...entry('book-stale', whole)}),
    'not this build\'s whole-level book'],
  ['a book without the entry', 'book-entryless', () => Response.json({book: 'packs', build: 'build-book-entryless', client: {}}),
    'Packs book has no client entry for book-entryless (phone, 000)'],
  ['a book naming the default manifest', 'book-subset', (_whole: Address, fallback: Address) => Response.json({book: 'packs', build: 'build-book-subset', ...entry('book-subset', fallback)}),
    'Packs book names the default manifest'],
] as const)('%s fails the Runtime packs download before any level file', async (_name, slug, book, reason) => {
  const {download, reads} = run(slug, book);
  await expect(download.ready).rejects.toThrow(reason);
  expect(download.snapshot()).toMatchObject({complete: false, error: expect.stringContaining(reason)});
  // Only the book was read: no manifest and no level file started.
  expect(reads).toHaveLength(1); expect(new URL(reads[0] ?? '').pathname).toMatch(BOOK);
});

test('a whole-level address whose manifest has no part table is refused', async () => {
  const {download, reads} = run('book-partless', whole => Response.json({book: 'packs', build: 'build-book-partless', ...entry('book-partless', whole)}), false);
  await expect(download.ready).rejects.toThrow('Packs manifest has no part table');
  expect(reads.map(url => new URL(url).pathname)).not.toContain(file.url);
});

test('this build\'s packs book resolves the authored route and keeps its exact whole row', async () => {
  const slug = '_book-good', stored = 'book-good';
  const {download, reads} = run(slug, (whole, fallback) => Response.json({book: 'packs', build: `build-${slug}`, client: {
    [stored]: {phone: fallback}, [slug]: {phone: whole},
  }}), true, stored);
  await download.ready;
  expect(download.snapshot()).toMatchObject({complete: true, error: null, filesDone: 1});
  expect(reads.map(url => new URL(url).pathname)).toEqual([expect.stringMatching(BOOK), `/assets/spawn/${slug}-client-phone-fedcba9876543210.json`, file.url]);
});

test('a packs book that stalls is refused by name instead of an endless wait (DL21)', async () => {
  // The 20 s limit has passed: the signal the reader made is already aborted, and the stalled fetch rejects with it.
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort(new DOMException('The operation timed out.', 'TimeoutError')));
  const {download} = run('book-stalled', (_whole, _fallback, init) =>
    init?.signal?.aborted === true ? Promise.reject(new Error('aborted')) : new Promise<Response>(() => { /* never answers */ }));
  await expect(download.ready).rejects.toThrow('Packs book did not arrive in 20 s');
  expect(download.snapshot()).toMatchObject({complete: false, error: 'Packs book did not arrive in 20 s'});
});

test('a packs book whose body stalls past the limit is the same named refusal (DL21, sp-x9)', async () => {
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort(new DOMException('The operation timed out.', 'TimeoutError')));
  // The headers arrived; the body never finishes and rejects when the (already passed) limit aborts it.
  const {download} = run('book-slow-body', () => new Response(new ReadableStream({pull: controller => { controller.error(new DOMException('aborted', 'AbortError')); }})));
  await expect(download.ready).rejects.toThrow('Packs book did not arrive in 20 s');
});

// FM6 mode 35 (meta MMO-FAILURE-MODES-PLAN): FM3's proof found one 503 on the book refusing the whole start ("Something broke").
// A server error or busy answer is read again on content's ladder, the card saying book-5xx meanwhile; a 404 still refuses at once.
test('a packs book that answers 503 is read again, says book-5xx while it waits, and the download completes', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  try {
    const {loadingWaitState} = await import('../src/shared/engine/boot/loadingWaits');
    let answers = 0;
    const {download, reads} = run('book-busy', whole => ++answers === 1 ? new Response(null, {status: 503}) : Response.json({book: 'packs', build: 'build-book-busy', ...entry('book-busy', whole)}));
    await vi.waitFor(() => { expect([...loadingWaitState().pending.values()].some(row => row.failmode === 'book-5xx')).toBe(true); });
    expect(reads).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    await download.ready;
    expect(download.snapshot()).toMatchObject({complete: true, error: null});
    expect([...loadingWaitState().pending.values()].some(row => row.failmode === 'book-5xx')).toBe(false);
  } finally { vi.useRealTimers(); }
});

// FM6 modes 36 and 44: a refused download runs again (Try again at finish.ts), as a new job of the same entry; a live one never does
test('a refused download runs again as a new job of the same entry, and only once it has failed', async () => {
  const slug = '_book-again'; let answers = 0;
  const {download} = run(slug, whole => (++answers === 1 ? new Response(null, {status: 404}) : Response.json({book: 'packs', build: `build-${slug}`, client: {[slug]: {phone: whole}}})));
  await expect(download.ready).rejects.toThrow('Packs book unavailable (404)');
  const again = retrySpawnDownload();
  expect(again).toBeDefined(); expect(again).not.toBe(download); expect(currentSpawnDownload()).toBe(again);
  expect(retrySpawnDownload(), 'a job that has not failed is never replaced').toBeUndefined();
  await again?.ready;
  expect(again?.snapshot()).toMatchObject({complete: true, error: null, filesDone: 1});
});

// Meta FAST-ENGINE-RELEASE FER29: v0.1.112's staging tour held 90 s on "Spawn download · 0 / 0 files": the packs book not yet
// read, the listing never came, and nothing refused it. The limit is the page's own timer, not only the fetch's abort.
test('a packs book read that its abort never settles is still refused by name at the limit (FER29)', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  try {
    // the fetch's own limit never fires, and the read ignores its signal: only the page's timer can end it
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(new AbortController().signal);
    const {download} = run('book-unsettled', () => new Promise<Response>(() => { /* never answers, never aborts */ }));
    const ready = expect(download.ready).rejects.toThrow('Packs book did not arrive in 20 s');
    await vi.advanceTimersByTimeAsync(20_000);
    await ready;
    expect(download.snapshot()).toMatchObject({complete: false, error: 'Packs book did not arrive in 20 s'});
  } finally { vi.useRealTimers(); }
});

test('an empty spawn set completes at once and lists, so the load goes on to play (FER29)', async () => {
  const slug = 'book-empty', text = JSON.stringify({version: 1, shard: slug, tier: 'phone', flow: 'client', files: [], totalBytes: 0, parts: []});
  const whole = {url: `/assets/spawn/${slug}-client-phone-fedcba9876543210.json`, bytes: text.length, totalBytes: 0, files: 0};
  const fallback = {url: `/assets/spawn/${slug}-client-phone-0123456789abcdef.json`, bytes: text.length, totalBytes: 0, files: 0};
  vi.stubGlobal('document', {baseURI: 'http://localhost/', getElementById: () => ({textContent: JSON.stringify({spawnManifests: {
    cacheName: 'ws-assets-v1', client: {[slug]: {phone: fallback}}}})})});
  vi.stubGlobal('caches', undefined); vi.stubGlobal('__BUILD_ID__', `build-${slug}`);
  vi.stubGlobal('fetch', (input: RequestInfo | URL): Promise<Response> => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    return Promise.resolve(BOOK.test(path) ? Response.json({book: 'packs', build: `build-${slug}`, client: {[slug]: {phone: whole}}})
      : path === whole.url ? new Response(text) : new Response(null, {status: 404}));
  });
  setSpawnPacks(true);
  const download = startSpawnDownload(slug, 'client', 'phone');
  if (download === null) throw new Error('Missing spawn download');
  const {awaitSpawnListing, paintSpawnDownload} = await import('../src/client/game/boot/spawnDownload');
  await expect(awaitSpawnListing(download)).resolves.toBe(download);
  await download.ready;
  expect(download.snapshot()).toMatchObject({complete: true, error: null, filesTotal: 0, filesDone: 0});
  // the card says nothing is left to wait for
  const foot = {textContent: 'x'}, root = {dataset: {} as Record<string, string>, querySelector: (selector: string) => selector === '[data-el="foot"]' ? foot : null};
  paintSpawnDownload(download, root as unknown as HTMLElement)();
  expect(foot.textContent).toBe('');
});

test('a refused listing runs again once and the load goes on with the job that listed; refused twice, it stands (FER29)', async () => {
  const {awaitSpawnListing} = await import('../src/client/game/boot/spawnDownload');
  const slug = '_book-listing'; let answers = 0;
  const {download} = run(slug, whole => (++answers === 1 ? new Response(null, {status: 404}) : Response.json({book: 'packs', build: `build-${slug}`, client: {[slug]: {phone: whole}}})));
  const listed = await awaitSpawnListing(download);
  expect(listed).not.toBe(download); expect(currentSpawnDownload()).toBe(listed);
  await listed.ready;
  expect(listed.snapshot()).toMatchObject({complete: true, error: null, filesDone: 1});
  const missing = run('book-gone', () => new Response(null, {status: 404}));
  await expect(awaitSpawnListing(missing.download)).rejects.toThrow('Packs book unavailable (404)');
  expect(missing.reads.filter(url => BOOK.test(new URL(url).pathname))).toHaveLength(2);
});

test('the early card names the book it waits on, and a refusal, never "0 / 0 files" (FER29)', async () => {
  const {paintSpawnDownload} = await import('../src/client/game/boot/spawnDownload');
  const paint = (row: Parameters<Parameters<import('../src/client/game/boot/spawnDownload').SpawnDownload['subscribe']>[0]>[0]): string => {
    const foot = {textContent: ''}, root = {dataset: {} as Record<string, string>, querySelector: (selector: string) => selector === '[data-el="foot"]' ? foot : null};
    paintSpawnDownload({ready: new Promise<void>(() => undefined), snapshot: () => row, resolve: url => url, cancel: () => undefined,
      subscribe: listener => { listener(row); return () => undefined; }}, root as unknown as HTMLElement)();
    return foot.textContent;
  };
  const waiting = {progressKnown: false, totalBytes: 0, completedBytes: 0, cachedBytes: 0, filesTotal: 0, filesDone: 0, complete: false, error: null};
  expect(paint(waiting)).toBe('Now waiting for: Spawn download · the world\'s book');
  expect(paint({...waiting, error: 'Packs book did not arrive in 20 s'})).toBe('Spawn download stopped · Packs book did not arrive in 20 s');
  expect(paint({...waiting, progressKnown: true, filesTotal: 292, filesDone: 3})).toBe('Now waiting for: Spawn download · 3 / 292 files');
});
