// oxlint-disable-next-line import/no-nodejs-modules -- The fixture executes source, never a copied cache implementation.
import { runInNewContext } from 'node:vm';
// oxlint-disable-next-line import/no-nodejs-modules -- Check the shipped route patterns with the native URLPattern implementation.
import { URLPattern, type URLPatternInit } from 'node:url';
import { expect, test, vi } from 'vitest';
// Execute the actual bundled worker, including its explicit clock import.
import { rolldown } from 'rolldown';
import { LEAVE_PAGE } from '../src/scripts/app-build/isolation.mjs';
import { ASSET_CACHE_NAME } from '../src/client/engine/pwa/cacheNames';

const workerBuild = await rolldown({input:'src/client/engine/pwa/sw.js',platform:'browser',transform:{target:'es2022'}});
const workerOutput = await workerBuild.generate({format:'iife'});
await workerBuild.close();
const workerChunk = workerOutput.output.find(file => file.type === 'chunk');
if (workerChunk === undefined) throw new Error('Missing worker bundle');
const bundled: string = workerChunk.code;

const origin = 'https://worker.test';
const url = (path: string): string => new URL(path, origin).href;
const shared = '/assets/shared-ssssssss.js';
const shell = ['/manifest.webmanifest'];
// OF12: a production document (its world's release file is production's), so these tests read production's cache names,
// which OF12 keeps. A build with no world is preview's (`previewDocument`), whose names carry the channel.
const document = '<!doctype html><html><head><script>globalThis.__WS_WORLD__={"release":"https://packs.test/releases/production.json","key":"ab"};</script></head><body>worker shell π</body></html>';
const previewDocument = '<!doctype html><html><body>worker shell π</body></html>';
interface NativeRoute {
  condition: {urlPattern: URLPatternInit; requestMethod: string; requestMode?: string; requestDestination?: string};
  source: string | {cacheName: string};
}
interface WorkerEvent {
  request?: Request;
  addRoutes?: (rules: NativeRoute[]) => Promise<void>;
  data?: { type: string };
  ports?: { postMessage: (value: unknown) => void }[];
  source?: { postMessage: (value: unknown) => void; id?: string };
  clientId?: string;
  resultingClientId?: string;
  waitUntil: (work: Promise<unknown>) => void;
  respondWith: (work: Response | Promise<Response>) => void;
}
class StoredCache {
  readonly entries = new Map<string, Response>();
  private key(input: Request | string): string { return typeof input === 'string' ? new URL(input, origin).href : input.url; }
  match(input: Request | string, options?: { ignoreSearch?: boolean }): Promise<Response | undefined> {
    const key = this.key(input), found = options?.ignoreSearch === true ? [...this.entries.keys()].find(entry => entry.split('?')[0] === key.split('?')[0]) : key;
    return Promise.resolve(found === undefined ? undefined : this.entries.get(found)?.clone());
  }
  async put(input: Request | string, response: Response): Promise<void> {
    this.entries.set(this.key(input), new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers }));
  }
  keys(): Promise<Request[]> { return Promise.resolve([...this.entries.keys()].map(key => new Request(key))); }
  delete(input: Request | string): Promise<boolean> { return Promise.resolve(this.entries.delete(this.key(input))); }
}
function fixture(read?: (request: Request) => Promise<Response>, nativeRoutes = false) {
  const books = new Map<string, StoredCache>();
  /** STALESHELL: the build of the worker that already runs the origin (`registration.active`, answering BUILD), so the next
   *  one loaded is an update; null for none */
  const origin_: { active: string | null; installing?: { postMessage: (message: unknown) => void } | null } = { active: null };
  const open = (name: string): Promise<StoredCache> => {
    let cache = books.get(name);
    if (cache === undefined) { cache = new StoredCache(); books.set(name, cache); }
    return Promise.resolve(cache);
  };
  const caches = { open, keys: () => Promise.resolve([...books.keys()]), has: (name: string) => Promise.resolve(books.has(name)), delete: (name: string) => Promise.resolve(books.delete(name)) };
  const fetch = vi.fn((input: Request | string) => read?.(typeof input === 'string' ? new Request(input) : input)
    ?? Promise.resolve(new Response(`body:${typeof input === 'string' ? input : input.url}`)));
  const load = (build: string, files: string[], shellFiles = shell, content: { base?: string; files?: string[]; versions?: Record<string, string> } = {}, page = document, documentHeaders: Record<string, string> = {}) => {
    const listeners = new Map<string, ((event: WorkerEvent) => void)[]>();
    const claim = vi.fn(() => Promise.resolve()), skipWaiting = vi.fn(() => Promise.resolve());
    const routes = vi.fn<(rules: NativeRoute[]) => Promise<void>>(() => Promise.resolve());
    const live = new Set<string>(), workers = new Set<string>();
    const navigate = vi.fn((_address: string) => Promise.resolve(null));
    const get = (id: string): Promise<{ id: string; type?: string } | undefined> => Promise.resolve(workers.has(id) ? { id, type: 'worker' } : live.has(id) ? { id } : undefined);
    const self = { location: new URL(origin), registration: { scope: `${origin}/`, get active() { const build = origin_.active; return build === null ? null : { postMessage: (_message: unknown, [port]: MessagePort[]) => { port?.postMessage({ type: 'BUILD', build }); } }; }, get installing() { return origin_.installing ?? null; }, waiting: null }, clients: { claim, get, matchAll: () => Promise.resolve([...live].map(id => ({ id, url: url(`/slug/${id}`), navigate }))) }, skipWaiting,
      addEventListener: (kind: string, listener: (event: WorkerEvent) => void) => { listeners.set(kind, [...listeners.get(kind) ?? [], listener]); } };
    const source = bundled.replaceAll('__BUILD_ID__', build)
      .replaceAll('__ASSET_CACHE__', ASSET_CACHE_NAME).replace(/['"]__DOCUMENT__['"]/u, () => JSON.stringify(page)).replace(/['"]__FILES__['"]/u, () => JSON.stringify(JSON.stringify(files)))
      .replace(/['"]__SHELL_FILES__['"]/u, () => JSON.stringify(JSON.stringify(shellFiles)))
      .replace(/['"]__CONTENT__['"]/u, () => JSON.stringify(JSON.stringify({ base: content.base ?? '', files: content.files ?? [], versions: content.versions ?? {} })))
      .replace(/['"]__DOCUMENT_HEADERS__['"]/u, () => JSON.stringify(JSON.stringify(documentHeaders)));
    // Deliberately no crypto, scheduler or accounting ports; timers only for the precache's bounded pause.
    runInNewContext(source, { self, caches, fetch, URL, Request, Response, Headers, Set, JSON, encodeURIComponent, AbortController, MessageChannel, setTimeout, clearTimeout, performance });
    const dispatch = async (kind: string, payload: Pick<WorkerEvent, 'request' | 'data' | 'ports' | 'source' | 'clientId' | 'resultingClientId'> = {}): Promise<Response | undefined> => {
      const work: Promise<unknown>[] = []; let response: Response | undefined;
      for (const listener of listeners.get(kind) ?? []) listener({ ...payload, ...(nativeRoutes && kind === 'install' ? {addRoutes: routes} : {}),
        waitUntil: promise => { work.push(promise); }, respondWith: promise => { work.push(Promise.resolve(promise).then(value => { response = value; return value; })); } });
      await Promise.all(work); return response;
    };
    return { dispatch, claim, skipWaiting, routes, live, workers, navigate };
  };
  return { caches, open, books, fetch, load, origin: origin_ };
}

const precached = { data: { type: 'PRECACHE' } };
test('J383 escapes a pre-marker worker without downloading a new generation and reloads its clients', async () => {
  const f = fixture(), old = f.load('legacy', ['/b/legacy/entry-aaaaaaaa.js']);
  await old.dispatch('install'); await old.dispatch('activate');
  await f.caches.delete('ws-force-update-j383-v1');
  await (await f.open('old-downloads')).put('/old', new Response('stale'));
  f.origin.active = 'legacy';
  const next = f.load('new', ['/b/new/entry-bbbbbbbb.js']); next.live.add('nine-dragon-stack');
  f.fetch.mockRejectedValue(new Error('Large downloads are unavailable'));
  await next.dispatch('install');
  expect(next.skipWaiting).toHaveBeenCalledTimes(1);
  await next.dispatch('activate');
  expect(next.claim).toHaveBeenCalledTimes(1);
  expect(next.navigate).toHaveBeenCalledWith(url('/slug/nine-dragon-stack'));
  expect(await f.caches.has('old-downloads')).toBe(false);
  expect((await f.caches.keys())).toEqual(['ws-force-update-j383-v1']);
});

test('J383 still takes over when the legacy cache is too full to store its pending marker', async () => {
  const f = fixture(); f.origin.active = 'legacy';
  const marker = await f.open('ws-force-update-j383-v1');
  vi.spyOn(marker, 'put').mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'));
  const next = f.load('new', ['/b/new/entry-bbbbbbbb.js']); next.live.add('phone');
  await next.dispatch('install'); await next.dispatch('activate');
  expect(next.claim).toHaveBeenCalledTimes(1); expect(next.navigate).toHaveBeenCalledTimes(1);
});

test('J383 completion survives normal preview and staging activates without a production marker', async () => {
  for (const page of [previewDocument, document.replace('/production.json', '/staging.json')]) {
    const f = fixture(), first = f.load('A', [], shell, {}, page);
    await first.dispatch('install'); await first.dispatch('activate'); f.origin.active = 'A';
    const next = f.load('B', [], shell, {}, page);
    await next.dispatch('install'); await next.dispatch('activate');
    expect(await f.caches.has('ws-force-update-j383-v1')).toBe(true);
    expect(next.claim).not.toHaveBeenCalled(); expect(next.navigate).not.toHaveBeenCalled();
  }
});

test('install precaches only the shell; control precaches hashed files before publishing a generation', async () => {
  const f = fixture(), worker = f.load('A', ['/assets/a-aaaaaaaa.js', shared]);
  await worker.dispatch('install'); await worker.dispatch('activate');
  // DL1: nothing of the build's code shares a cold visit's level download.
  expect(f.fetch).toHaveBeenCalledTimes(1); expect(worker.claim).not.toHaveBeenCalled();
  const assets = await f.open(ASSET_CACHE_NAME), current = await f.open('ws-shell-v3-A');
  expect(await assets.match(url(shared))).toBeUndefined();
  expect(await (await f.open('ws-builds-v1')).keys()).toHaveLength(0);
  await worker.dispatch('message', precached); await worker.dispatch('message', precached);
  expect(f.fetch).toHaveBeenCalledTimes(3); expect(await (await f.open('ws-builds-v1')).keys()).toHaveLength(1);
  expect(await (await assets.match(url(shared)))?.text()).toBe(`body:${url(shared)}`);
  expect(await current.match(url('/index.html'))).toBeUndefined();
  f.fetch.mockRejectedValue(new Error('offline'));
  expect(await (await worker.dispatch('fetch', { request: new Request(url(shared)) }))?.text()).toBe(`body:${url(shared)}`);
  expect(await (await worker.dispatch('fetch', { request: new Request(url('/')) }))?.text()).toBe(document);
  expect(f.fetch).toHaveBeenCalledTimes(3);
});

test('the post-control precache yields to a loading page and resumes at that page\'s control', async () => {
  let holding = true;
  const f = fixture(request => new Promise((resolve, reject) => {
    request.signal.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')); });
    const answer = (): void => { resolve(new Response(`body:${request.url}`)); };
    if (!holding) answer();
  }));
  const files = Array.from({ length: 8 }, (_, at) => `/assets/f${at}-0000000${at}.js`);
  const worker = f.load('A', files, []); await worker.dispatch('install'); await worker.dispatch('activate');
  const source = (id: string) => ({ id, postMessage: () => undefined });
  const first = worker.dispatch('message', { ...precached, source: source('page-1') });
  await vi.waitFor(() => { expect(f.fetch).toHaveBeenCalledTimes(6); }); // a few lanes, not every file at once
  // A new document loads (its client has not reported control, and `clients.get` lists it, OF6): the precache steps aside and frees the link.
  worker.live.add('page-2');
  await worker.dispatch('fetch', { request: new Request(url('/version.json')), clientId: 'page-2' });
  holding = false; await new Promise(resolve => { setTimeout(resolve, 0); });
  expect(f.fetch).toHaveBeenCalledTimes(6);
  // The first page's own reads never pause it; page 2 reaching control resumes it to one complete generation.
  await worker.dispatch('fetch', { request: new Request(url('/version.json')), clientId: 'page-1' });
  await worker.dispatch('message', { ...precached, source: source('page-2') }); await first;
  expect(f.fetch).toHaveBeenCalledTimes(14); // 6 aborted and re-queued, then all 8
  const assets = await f.open(ASSET_CACHE_NAME);
  for (const path of files) expect(await assets.match(url(path))).toBeDefined();
  expect(await (await f.open('ws-builds-v1')).keys()).toHaveLength(1);
});

/** A precache whose fetches hang until `release()` (or abort), for the pause tests. */
function heldPrecache() {
  let holding = true;
  const f = fixture(request => new Promise((resolve, reject) => {
    request.signal.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')); });
    if (!holding) resolve(new Response(`body:${request.url}`));
  }));
  const files = Array.from({ length: 8 }, (_, at) => `/assets/f${at}-0000000${at}.js`);
  return { f, files, release: () => { holding = false; }, source: (id: string) => ({ id, postMessage: () => undefined }) };
}

test('a pause never strands the precache: a gone loader or the time limit resumes it', async () => {
  // The loading page closes before its control: a controlled page's next read finds it gone and resumes.
  const gone = heldPrecache(), worker = gone.f.load('A', gone.files, []);
  await worker.dispatch('install'); await worker.dispatch('activate');
  const first = worker.dispatch('message', { ...precached, source: gone.source('page-1') });
  await vi.waitFor(() => { expect(gone.f.fetch).toHaveBeenCalledTimes(6); });
  worker.live.add('page-2');
  await worker.dispatch('fetch', { request: new Request(url('/version.json')), clientId: 'page-2' });
  gone.release(); worker.live.delete('page-2');
  await worker.dispatch('fetch', { request: new Request(url('/version.json')), clientId: 'page-1' }); await first;
  expect(gone.f.fetch).toHaveBeenCalledTimes(14);
  // The loading page lives on but never reports control: the pause ends at its limit.
  vi.useFakeTimers();
  try {
    const stuck = heldPrecache(), late = stuck.f.load('A', stuck.files, []);
    await late.dispatch('install'); await late.dispatch('activate');
    const pending = late.dispatch('message', { ...precached, source: stuck.source('page-1') });
    await vi.advanceTimersByTimeAsync(0); expect(stuck.f.fetch).toHaveBeenCalledTimes(6);
    late.live.add('page-2'); await late.dispatch('fetch', { request: new Request(url('/version.json')), clientId: 'page-2' });
    stuck.release(); await vi.advanceTimersByTimeAsync(59_999); expect(stuck.f.fetch).toHaveBeenCalledTimes(6);
    await vi.advanceTimersByTimeAsync(1); await pending;
    expect(stuck.f.fetch).toHaveBeenCalledTimes(14);
  } finally { vi.useRealTimers(); }
});

test('a worker\'s reads neither pause the precache nor stand as a loader', async () => {
  const held = heldPrecache(), worker = held.f.load('A', held.files, []);
  await worker.dispatch('install'); await worker.dispatch('activate');
  void worker.dispatch('message', { ...precached, source: held.source('page-1') });
  await vi.waitFor(() => { expect(held.f.fetch).toHaveBeenCalledTimes(6); });
  // The page at control starts its server: the worker lives on, and never reports control. Nothing it reads stops the precache.
  worker.workers.add('server');
  // Row 36: the worker's /shardfiles/ read now goes network first through this worker; the held network keeps it in flight.
  void worker.dispatch('fetch', { request: new Request(url('/shardfiles/nine/server/a.bin')), clientId: 'server' });
  expect(held.f.fetch.mock.calls.filter(([request]) => typeof request !== 'string' && request.signal.aborted)).toEqual([]);
  // A loading document does pause it, and a worker read in that pause doesn't keep it paused once the document has gone.
  const again = heldPrecache(), second = again.f.load('A', again.files, []);
  await second.dispatch('install'); await second.dispatch('activate');
  const run = second.dispatch('message', { ...precached, source: again.source('page-1') });
  await vi.waitFor(() => { expect(again.f.fetch).toHaveBeenCalledTimes(6); });
  second.workers.add('server'); second.live.add('page-2');
  await second.dispatch('fetch', { request: new Request(url('/version.json')), clientId: 'page-2' });
  void second.dispatch('fetch', { request: new Request(url('/shardfiles/nine/server/a.bin')), clientId: 'server' });
  again.release(); second.live.delete('page-2');
  await second.dispatch('fetch', { request: new Request(url('/version.json')), clientId: 'page-1' }); await run;
  expect(again.f.fetch).toHaveBeenCalledTimes(15);
});

// OFFLINE OF6: audits saw `ws-builds-v1` empty after a minute of play. A worker's own script fetch carries no client id, and a client
// `clients.get` can't see (a dedicated worker some browsers don't list) is no page loading: before, each read paused the precache
// and aborted its fetches, so the page's workers held it paused for as long as they read.
test('a read with no client id, or from a client the worker cannot see, never pauses the precache', async () => {
  const held = heldPrecache(), worker = held.f.load('A', held.files, []);
  await worker.dispatch('install'); await worker.dispatch('activate');
  void worker.dispatch('message', { ...precached, source: held.source('page-1') });
  await vi.waitFor(() => { expect(held.f.fetch).toHaveBeenCalledTimes(6); });
  // the held network keeps both reads in flight; the pause, if any, is decided in their own turn
  void worker.dispatch('fetch', { request: new Request(url('/b/c/worker-a1b2c3d4.js')), clientId: '' });
  void worker.dispatch('fetch', { request: new Request(url('/shardfiles/nine/server/a.bin')), clientId: 'unlisted-worker' });
  await new Promise(resolve => { setTimeout(resolve, 20); });
  expect(held.f.fetch.mock.calls.filter(([request]) => typeof request !== 'string' && request.signal.aborted)).toEqual([]);
});

test('the precache takes a part\'s member from under its `?v=`, and downloads nothing', async () => {
  const file = '/b/abc/basis_transcoder-aaaaaaaa.wasm', f = fixture(), worker = f.load('A', [file], []);
  await worker.dispatch('install'); await worker.dispatch('activate');
  const assets = await f.open(ASSET_CACHE_NAME);
  await assets.put(url(`${file}?v=6cf17dc8`), new Response('held'));
  await worker.dispatch('message', precached);
  expect(f.fetch).not.toHaveBeenCalled();
  expect(await (await assets.match(url(file)))?.text()).toBe('held');
});

test('a hashed name read bare is answered from a member kept under its `?v=`; a plain name is not', async () => {
  const f = fixture(), worker = f.load('A', [], []);
  await worker.dispatch('install'); await worker.dispatch('activate');
  const assets = await f.open(ASSET_CACHE_NAME), plain = await f.open('ws-shell-v3-A');
  await assets.put(url('/assets/boot-tables-4daeb084.json?v=4daeb084'), new Response('kept'));
  await plain.put(url('/assets/title/plain.json?v=1'), new Response('kept'));
  const held = await worker.dispatch('fetch', { request: new Request(url('/assets/boot-tables-4daeb084.json')) });
  expect(await held?.text()).toBe('kept');
  expect(f.fetch).not.toHaveBeenCalled();
  await worker.dispatch('fetch', { request: new Request(url('/assets/title/plain.json')) });
  expect(f.fetch).toHaveBeenCalledTimes(1);
});

test('a waiting update steps its precache aside on a loading page\'s PAUSE', async () => {
  const held = heldPrecache(), waiting = held.f.load('B', held.files, []);
  await waiting.dispatch('install');
  const background = waiting.dispatch('message', { ...precached, source: held.source('page-1') });
  await vi.waitFor(() => { expect(held.f.fetch).toHaveBeenCalledTimes(6); });
  // The controlling worker sees the navigation; the waiting one hears it from the loading page (src/client/engine/boot/sw.ts).
  await waiting.dispatch('message', { data: { type: 'PAUSE' }, source: held.source('page-2') });
  held.release(); await new Promise(resolve => { setTimeout(resolve, 0); });
  expect(held.f.fetch).toHaveBeenCalledTimes(6);
  await waiting.dispatch('message', { ...precached, source: held.source('page-2') }); await background;
  expect(held.f.fetch).toHaveBeenCalledTimes(14);
});

test('native title routes use exact same-origin bare GETs and the existing cache owners', async () => {
  const f = fixture(undefined, true), worker = f.load('A', [shared]);
  await worker.dispatch('install'); await worker.dispatch('activate');
  const pattern = (pathname: string): object => ({protocol: 'https', hostname: 'worker.test', port: '', pathname, search: ''});
  expect(worker.routes).toHaveBeenCalledExactlyOnceWith([
    ...['/builds/*', '/b/*'].flatMap(path => ['script', 'style'].map(requestDestination => ({condition: {urlPattern: pattern(path), requestDestination, requestMethod: 'GET'}, source: {cacheName: ASSET_CACHE_NAME}}))),
    {condition: {urlPattern: pattern('/assets/title/*'), requestDestination: 'image', requestMethod: 'GET'}, source: {cacheName: ASSET_CACHE_NAME}},
    {condition: {urlPattern: pattern('/fonts/*'), requestDestination: 'font', requestMethod: 'GET'}, source: {cacheName: 'ws-shell-v3-A'}},
  ]);
  expect(worker.claim).not.toHaveBeenCalled(); expect(worker.skipWaiting).not.toHaveBeenCalled();
});

test('native URL patterns leave queries, foreign origins and ordinary retry fetches with the handler', async () => {
  const worker = fixture(undefined, true).load('A', [shared]); await worker.dispatch('install');
  const routes = worker.routes.mock.calls[0]?.[0];
  if (routes === undefined) throw new Error('Missing installed native routes');
  for (const path of ['/', '/index.html']) expect(routes.some(route => new URLPattern(route.condition.urlPattern).test(url(path)))).toBe(false);
  for (const route of routes) {
    const pattern = new URLPattern(route.condition.urlPattern);
    const path = route.condition.urlPattern.pathname?.replace('*', 'file-01234567.js');
    if (path === undefined) throw new Error('Missing native route path');
    expect(pattern.test(url(path))).toBe(true);
    expect(pattern.test(url(`${path}?sw=0`))).toBe(false);
    expect(pattern.test(url(`${path}?v=01234567`))).toBe(false);
    expect(pattern.test(new URL(path, 'https://foreign.test').href)).toBe(false);
    expect(pattern.test(new URL(path, 'http://worker.test').href)).toBe(false);
    expect(pattern.test(new URL(path, 'https://worker.test:444').href)).toBe(false);
    // Only immutable content destinations bypass the worker; documents never do.
    expect(route.condition.requestDestination).toBeDefined();
  }
});

test('refused native routes cannot publish an installed generation', async () => {
  const f = fixture(undefined, true), worker = f.load('A', [shared]), refusal = new TypeError('Native route refused');
  worker.routes.mockRejectedValueOnce(refusal);
  await expect(worker.dispatch('install')).rejects.toBe(refusal);
  expect(f.books.size).toBe(0); expect(f.fetch).not.toHaveBeenCalled();
});

test('navigation fallback serves the exact document without storage when the network cannot answer', async () => {
  const f = fixture(() => Promise.reject(new TypeError('offline'))), open = vi.spyOn(f.caches, 'open').mockRejectedValue(new DOMException('denied', 'SecurityError'));
  const worker = f.load('A', []);
  for (const path of ['/', '/index.html', '/?mute=1']) {
    const response = await worker.dispatch('fetch', {request: new Request(url(path))});
    expect(response?.status).toBe(200); expect(response?.headers.get('content-type')).toBe('text/html;charset=utf-8');
    expect(response?.headers.get('cache-control')).toBe('no-store'); expect(await response?.text()).toBe(document);
  }
  // STALESHELL: storage denied, the worker can't tell its code is held, so each navigation asked the network first
  expect(open.mock.calls.every(([name]) => name === 'ws-builds-v1')).toBe(true); expect(f.fetch).toHaveBeenCalledTimes(3);
});

// STALESHELL (QA-FEEDBACK-2026-11-15 row 32, Jake 20:58 Cancún: "Whatever's going on here is really bad"): his phone's worker,
// v0.1.19-43, had installed its shell but never held its build's code (a title visit never reaches control, DL1). Days later its
// baked document still answered every navigation, named code the server no longer had, and the title sat on "8 of 8 files"
// then "still waiting" through every reload, while v0.1.23's worker waited behind it for a moment that never came.
/** A navigation, as a browser makes it (Node's Request can't be built with mode `navigate`). */
const nav = (path: string): Request => { const request = new Request(url(path)); Object.defineProperty(request, 'mode', { value: 'navigate' }); return request; };
const page = (build: string): Response => new Response(`<!doctype html><html><body>network page ${build}</body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
test('STALESHELL: a worker that does not hold its code never serves its stale document while the network answers, and keeps the URL', async () => {
  let online = true;
  const asked: string[] = [];
  const f = fixture(request => {
    if (!online) return Promise.reject(new TypeError('offline'));
    asked.push(request.url);
    const path = new URL(request.url).pathname;
    return Promise.resolve(path === '/' || path.startsWith('/slug/') ? page('B') : path.startsWith('/b/') ? new Response('gone', { status: 404 }) : new Response(`body:${request.url}`));
  });
  const old = f.load('A', ['/b/A/entry-aaaaaaaa.js']); await old.dispatch('install'); await old.dispatch('activate');
  // a title-only device: A's shell is installed, its generation never precached
  expect(await (await f.open('ws-builds-v1')).keys()).toHaveLength(0);
  asked.length = 0;
  for (const path of ['/', '/slug/blender-template', '/slug/blender-template?mute=1#here']) {
    const answer = await old.dispatch('fetch', { request: nav(path) });
    expect(await answer?.text(), path).toBe('<!doctype html><html><body>network page B</body></html>');
  }
  expect(asked.map(href => new URL(href).pathname)).toEqual(['/', '/slug/blender-template', '/slug/blender-template']);
  // offline it still boots what it has: offline play is unchanged
  online = false;
  expect(await (await old.dispatch('fetch', { request: nav('/slug/blender-template') }))?.text()).toBe(document);
});

test('QA 11-23 row 8: a navigation pauses an update installing behind the worker, for the page it loads', async () => {
  const f = fixture(request => Promise.resolve(new URL(request.url).pathname === '/' ? page('B') : new Response(`body:${request.url}`)));
  const held = f.load('A', ['/b/A/entry-aaaaaaaa.js']); await held.dispatch('install'); await held.dispatch('activate'); await held.dispatch('message', precached);
  const heard: unknown[] = [];
  f.origin.installing = { postMessage: message => { heard.push(message); } };
  await held.dispatch('fetch', { request: nav('/slug/blender-template'), resultingClientId: 'page-9' });
  // the update's generation download gives the link to the document before the page's own code can ask it (boot/sw.ts PAUSE)
  expect(heard).toEqual([{ type: 'PAUSE', client: 'page-9' }]);
  heard.length = 0;
  await held.dispatch('fetch', { request: new Request(url('/b/A/entry-aaaaaaaa.js')), clientId: 'page-9' });
  expect(heard).toEqual([]); // only a navigation pauses it from here
});

test('QA 11-23 row 8: an update paused for a page by the worker in front of it resumes on that page\'s control', async () => {
  const held = heldPrecache(), waiting = held.f.load('B', held.files, []);
  await waiting.dispatch('install');
  const background = waiting.dispatch('message', { ...precached, source: held.source('page-1') });
  await vi.waitFor(() => { expect(held.f.fetch).toHaveBeenCalledTimes(6); });
  // the controlling worker forwards a navigation's PAUSE, naming the page (its own source is a worker, not that page)
  await waiting.dispatch('message', { data: { type: 'PAUSE', client: 'page-2' } as { type: string }, source: {} as { postMessage: (value: unknown) => void } });
  held.release(); await new Promise(resolve => { setTimeout(resolve, 0); });
  expect(held.f.fetch).toHaveBeenCalledTimes(6);
  await waiting.dispatch('message', { ...precached, source: held.source('page-2') }); await background;
  expect(held.f.fetch).toHaveBeenCalledTimes(14);
});

test('STALESHELL: a worker holding its whole generation boots its own document at once, with no network', async () => {
  const f = fixture(request => Promise.resolve(new URL(request.url).pathname === '/' ? page('B') : new Response(`body:${request.url}`)));
  const held = f.load('A', ['/b/A/entry-aaaaaaaa.js']); await held.dispatch('install'); await held.dispatch('activate'); await held.dispatch('message', precached);
  f.fetch.mockClear();
  expect(await (await held.dispatch('fetch', { request: nav('/slug/blender-template') }))?.text()).toBe(document);
  expect(f.fetch).not.toHaveBeenCalled();
});

// QA-FEEDBACK 11-19 row 50 (Jake's home-screen app sat on v0.1.50 for 15 min after v0.1.52 went live, "can't refresh to
// 0.1.52"): a worker holding its whole generation answered every reload with its own old document until the new worker had
// downloaded its generation. Told by the page that a newer build is live, it asks the network first.
test('row 50: told a newer build is live, a worker holding its generation answers a reload with the network\'s new page', async () => {
  let online = true;
  const f = fixture(request => {
    if (!online) return Promise.reject(new TypeError('offline'));
    const path = new URL(request.url).pathname;
    return Promise.resolve(path === '/' || path.startsWith('/slug/') ? page('B') : new Response(`body:${request.url}`));
  });
  const held = f.load('A', ['/b/A/entry-aaaaaaaa.js']); await held.dispatch('install'); await held.dispatch('activate'); await held.dispatch('message', precached);
  // its own build live (the version.json build is the commit; the worker's is `<commit>-<stamp>`): its own document at once
  await held.dispatch('message', { data: { type: 'LIVE', build: 'A' } as { type: string } });
  f.fetch.mockClear();
  expect(await (await held.dispatch('fetch', { request: nav('/slug/blender-template') }))?.text()).toBe(document);
  expect(f.fetch).not.toHaveBeenCalled();
  // a newer build live: the network's page, the URL kept
  await held.dispatch('message', { data: { type: 'LIVE', build: 'B' } as { type: string } });
  expect(await (await held.dispatch('fetch', { request: nav('/slug/blender-template') }))?.text()).toBe('<!doctype html><html><body>network page B</body></html>');
  expect(f.fetch.mock.calls.map(([input]) => new URL(typeof input === 'string' ? input : input.url).pathname)).toEqual(['/slug/blender-template']);
  // offline it still boots what it holds
  online = false;
  expect(await (await held.dispatch('fetch', { request: nav('/') }))?.text()).toBe(document);
});

test('STALESHELL: over a whole build, an update downloads its whole generation in its install, then takes over without waiting for every tab to close', async () => {
  let failing = false;
  const f = fixture(request => Promise.resolve(failing && request.url.endsWith('-bbbbbbbb.js') ? new Response('', { status: 503 }) : new Response(`body:${request.url}`)));
  const a = f.load('A', ['/b/A/entry-aaaaaaaa.js']); await a.dispatch('install'); await a.dispatch('activate'); await a.dispatch('message', precached);
  expect(a.skipWaiting, 'a first visit installs shell-only and waits for nothing').not.toHaveBeenCalled();
  f.origin.active = 'A';
  // bad Wi-Fi cut the download short: the install fails, the running build stays whole and nothing of B boots
  failing = true;
  const cut = f.load('B', ['/b/B/entry-bbbbbbbb.js', '/b/B/shared-cccccccc.js']);
  await expect(cut.dispatch('install')).rejects.toThrow(/Precache failed/u);
  // J383 asks for takeover immediately, but a rejected install can never activate even after skipWaiting.
  expect(cut.skipWaiting).toHaveBeenCalledTimes(1);
  expect(await (await f.open('ws-builds-v1')).match(url('/__ws_build__/B'))).toBeUndefined();
  // the browser's next update check resumes from what the shared cache holds, and B takes over once it holds all of it
  failing = false; f.fetch.mockClear();
  const b = f.load('B', ['/b/B/entry-bbbbbbbb.js', '/b/B/shared-cccccccc.js']); await b.dispatch('install');
  expect(f.fetch.mock.calls.map(([request]) => new URL(typeof request === 'string' ? request : request.url).pathname)).toEqual(['/b/B/entry-bbbbbbbb.js']);
  expect(await (await f.open('ws-builds-v1')).match(url('/__ws_build__/B'))).toBeDefined();
  expect(b.skipWaiting).toHaveBeenCalledOnce();
  await b.dispatch('activate');
  f.fetch.mockClear();
  expect(await (await b.dispatch('fetch', { request: nav('/slug/blender-template') }))?.text()).toBe(document);
  expect(f.fetch, 'the next boot is B\'s, from the cache').not.toHaveBeenCalled();
});

test('STALESHELL: over a build that is not whole (Jake\'s phone), an update takes over after its shell, and the next boot asks the network', async () => {
  const f = fixture(request => { const path = new URL(request.url).pathname; return Promise.resolve(path.startsWith('/slug/') ? page('B') : new Response(`body:${request.url}`)); });
  const a = f.load('A', ['/b/A/entry-aaaaaaaa.js']); await a.dispatch('install'); await a.dispatch('activate'); // a title-only device
  f.origin.active = 'A'; f.fetch.mockClear();
  const b = f.load('B', ['/b/B/entry-bbbbbbbb.js']); await b.dispatch('install');
  expect(b.skipWaiting).toHaveBeenCalledOnce();
  expect(f.fetch.mock.calls.map(([request]) => new URL(typeof request === 'string' ? request : request.url).pathname), 'its shell, not its whole generation').toEqual(['/manifest.webmanifest']);
  await b.dispatch('activate');
  expect(await (await b.dispatch('fetch', { request: nav('/slug/blender-template') }))?.text()).toContain('network page B');
});

test('a worker reuses its installed cache handles across navigation and content reads', async () => {
  const f = fixture(), open = vi.spyOn(f.caches, 'open');
  const file = '/assets/file-0123456789abcdef.bin', worker = f.load('A', [file]);
  await worker.dispatch('install'); await worker.dispatch('activate');
  await worker.dispatch('fetch', {request: new Request(url('/'))}); // STALESHELL: the first navigation opens the book of held builds once
  const before = open.mock.calls.length;
  for (let visit = 0; visit < 3; visit++) {
    await worker.dispatch('fetch', {request: new Request(url('/'))});
    await worker.dispatch('fetch', {request: new Request(url(file))});
  }
  expect(open.mock.calls).toHaveLength(before);
  expect(open.mock.calls.filter(([name]) => name === ASSET_CACHE_NAME)).toHaveLength(1);
  expect(open.mock.calls.filter(([name]) => name === 'ws-shell-v3-A')).toHaveLength(1);
});

test('a rejected native cache open never poisons the next ordinary read', async () => {
  const f = fixture(), open = vi.spyOn(f.caches, 'open').mockRejectedValueOnce(new DOMException('denied', 'SecurityError'));
  const request = new Request(url('/assets/file-0123456789abcdef.bin')), worker = f.load('A', []);
  for (let visit = 0; visit < 3; visit++) {
    expect(await (await worker.dispatch('fetch', {request}))?.text()).toBe(`body:${request.url}`);
  }
  expect(open).toHaveBeenCalledTimes(2); expect(f.fetch).toHaveBeenCalledTimes(2);
});

test('named shell artwork is installed into the same asset cache its fetch route reads', async () => {
  const image = '/assets/title/hero-0123456789abcdef.jpg', f = fixture();
  const worker = f.load('A', [], ['/index.html', image]);
  await worker.dispatch('install'); await worker.dispatch('activate');
  expect(await (await f.open(ASSET_CACHE_NAME)).match(url(image))).toBeDefined();
  expect(await (await f.open('ws-shell-v3-A')).match(url(image))).toBeUndefined();
  f.fetch.mockRejectedValue(new Error('offline'));
  expect(await (await worker.dispatch('fetch', {request: new Request(url(image))}))?.text()).toBe(`body:${url(image)}`);
  expect(f.fetch).toHaveBeenCalledTimes(2);
});

test('same-build content and versioned metadata read from the one asset cache without network', async () => {
  const f = fixture(), worker = f.load('A', []);
  for (const path of [`/shardfiles/fixture/blobs/glb/${'a'.repeat(64)}.glb`, '/assets/entry-fixture-0123456789abcdef.json', '/shardfiles/fixture/shard.json?v=abcdef12']) {
    const before = f.fetch.mock.calls.length, request = new Request(url(path));
    const first = await worker.dispatch('fetch', { request });
    const second = await worker.dispatch('fetch', { request });
    expect(await first?.text()).toBe(`body:${request.url}`); expect(await second?.text()).toBe(`body:${request.url}`);
    expect(f.fetch.mock.calls.length).toBe(before + 1);
    expect(await (await f.open(ASSET_CACHE_NAME)).match(request)).toBeDefined();
    expect(second?.headers.has('server-timing')).toBe(false);
  }
});

test('retention keeps current plus previous code, shared chunks and immutable content', async () => {
  const f = fixture(), a = '/assets/a-aaaaaaaa.js', b = '/assets/b-bbbbbbbb.js', c = '/assets/c-cccccccc.js';
  const content = `/assets/models/${'d'.repeat(64)}.glb`;
  const first = f.load('A', [a, shared]); await first.dispatch('install'); await first.dispatch('activate'); await first.dispatch('message', precached);
  await first.dispatch('fetch', { request: new Request(url(content)) });
  const second = f.load('B', [b, shared]); await second.dispatch('install'); await second.dispatch('activate'); await second.dispatch('message', precached);
  const assets = await f.open(ASSET_CACHE_NAME); expect(await assets.match(url(a))).toBeDefined();
  const third = f.load('C', [c, shared]); await third.dispatch('install'); await third.dispatch('activate'); await third.dispatch('message', precached);
  expect(await assets.match(url(a))).toBeUndefined(); expect(await assets.match(url(b))).toBeDefined();
  expect(await assets.match(url(c))).toBeDefined(); expect(await assets.match(url(shared))).toBeDefined();
  expect(await assets.match(url(content))).toBeDefined();
  expect((await (await f.open('ws-builds-v1')).keys())).toHaveLength(2);
  expect(await f.caches.keys()).not.toContain('ws-shell-v3-A');
  expect(await f.caches.keys()).not.toContain('ws-shell-v3-B');
});

test('an incomplete precache never publishes a generation or prunes working code, and is asked again', async () => {
  let fail = false;
  const f = fixture(request => Promise.resolve(new Response('code', { status: fail && request.url.endsWith('/assets/b-bbbbbbbb.js') ? 503 : 200 })));
  const a = f.load('A', ['/assets/a-aaaaaaaa.js']); await a.dispatch('install'); await a.dispatch('activate'); await a.dispatch('message', precached); fail = true;
  const b = f.load('B', ['/assets/b-bbbbbbbb.js']); await b.dispatch('install'); await b.dispatch('activate');
  const replies: unknown[] = [], port = { postMessage: (value: unknown) => { replies.push(value); } };
  await b.dispatch('message', { ...precached, ports: [port] });
  expect(replies).toEqual([{ type: 'PRECACHE', ok: false, build: 'B' }]); // adoption refuses an update it cannot hold
  expect(await (await f.open(ASSET_CACHE_NAME)).match(url('/assets/a-aaaaaaaa.js'))).toBeDefined();
  expect((await (await f.open('ws-builds-v1')).keys())).toHaveLength(1);
  fail = false; replies.length = 0; await b.dispatch('message', { ...precached, ports: [port] });
  expect(replies).toEqual([{ type: 'PRECACHE', ok: true, build: 'B' }]);
  expect((await (await f.open('ws-builds-v1')).keys())).toHaveLength(2);
});

test('install repairs an older HTML precache hit without trusting its content-named key', async () => {
  const f = fixture(), file = '/assets/a-aaaaaaaa.js', assets = await f.open(ASSET_CACHE_NAME);
  await assets.put(url(file), new Response('<html>missing</html>', {headers: {'content-type': 'text/html'}}));
  const worker = f.load('A', [file]); await worker.dispatch('install'); await worker.dispatch('activate'); await worker.dispatch('message', precached);
  expect(await (await assets.match(url(file)))?.text()).toBe(`body:${url(file)}`);
  expect(f.fetch.mock.calls.filter(([input]) => (typeof input === 'string' ? input : input.url) === url(file))).toHaveLength(1);
  expect((await (await f.open('ws-builds-v1')).keys())).toHaveLength(1);
});

test('rewrite migration skips HTML masquerading as old code or immutable content', async () => {
  const f = fixture(), code = '/assets/old-oooooooo.js', content = `/assets/models/${'a'.repeat(64)}.glb`;
  const html = (): Response => new Response('<html>missing</html>', {headers: {'content-type': 'text/html;charset=utf-8'}});
  await (await f.open('ws-immutable')).put(url(code), html());
  await (await f.open('ws-static-old')).put(url(content), html());
  const worker = f.load('A', []); await worker.dispatch('install'); await worker.dispatch('activate'); await worker.dispatch('message', precached);
  const assets = await f.open(ASSET_CACHE_NAME);
  expect(await assets.match(url(code))).toBeUndefined(); expect(await assets.match(url(content))).toBeUndefined();
  expect((await (await f.open('ws-builds-v1')).keys())).toHaveLength(1);
  expect(await f.caches.keys()).not.toContain('ws-immutable'); expect(await f.caches.keys()).not.toContain('ws-static-old');
});

test('the one-time rewrite preserves named legacy bodies and one old code generation', async () => {
  const f = fixture(), oldCode = '/assets/old-oooooooo.js', named = `/assets/models/${'e'.repeat(64)}.glb`;
  await (await f.open('ws-immutable')).put(url(oldCode), new Response('old code'));
  await (await f.open('ws-static-old')).put(url(named), new Response('named model'));
  await (await f.open('ws-static-old')).put(url('/assets/baked/mutable.bin'), new Response('mutable old'));
  const a = f.load('A', ['/assets/a-aaaaaaaa.js']); await a.dispatch('install'); await a.dispatch('activate'); await a.dispatch('message', precached);
  const assets = await f.open(ASSET_CACHE_NAME);
  expect(await (await assets.match(url(oldCode)))?.text()).toBe('old code');
  expect(await (await assets.match(url(named)))?.text()).toBe('named model');
  expect(await assets.match(url('/assets/baked/mutable.bin'))).toBeUndefined();
  expect(await f.caches.keys()).not.toContain('ws-static-old'); expect(await f.caches.keys()).not.toContain('ws-immutable');
  const b = f.load('B', ['/assets/b-bbbbbbbb.js']); await b.dispatch('install'); await b.dispatch('activate');
  expect(await assets.match(url(oldCode))).toBeUndefined(); expect(await assets.match(url(named))).toBeDefined();
});

test.each([200, 204, 205, 304])('a native bodyless %i passes through without reconstruction', async status => {
  const original = new Response(null, { status }), f = fixture(() => Promise.resolve(original)), worker = f.load('A', []);
  expect(await worker.dispatch('fetch', { request: new Request(url(`/assets/${'f'.repeat(64)}.bin`)) })).toBe(original);
});

test('version, API, cross-origin, non-GET and explicit opt-out bypass the worker', async () => {
  const f = fixture(), worker = f.load('A', []);
  for (const request of [new Request(url('/version.json')), new Request(url('/api/state')), new Request('https://other.test/a.js'),
    new Request(url('/assets/a-aaaaaaaa.js?sw=0')), new Request(url('/api/write'), { method: 'POST' })]) {
    expect(await worker.dispatch('fetch', { request })).toBeUndefined();
  }
  expect(f.fetch).not.toHaveBeenCalled(); expect(await f.caches.keys()).toEqual([]);
});

test('quota denial serves online bytes; partial bodies never replace a full cache entry', async () => {
  const f = fixture(), assets = await f.open(ASSET_CACHE_NAME), worker = f.load('A', []);
  vi.spyOn(assets, 'put').mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
  const request = new Request(url(`/assets/${'a'.repeat(64)}.bin`));
  expect(await (await worker.dispatch('fetch', { request }))?.text()).toBe(`body:${request.url}`);
  const partial = fixture(() => Promise.resolve(new Response('part', { status: 206 }))), ranged = partial.load('A', []);
  await ranged.dispatch('fetch', { request }); expect(await (await partial.open(ASSET_CACHE_NAME)).match(request)).toBeUndefined();
});

test('a build folder is immutable whatever its names, so a stale tab keeps its code under a newer worker', async () => {
  const f = fixture(), worker = f.load('B', []); await worker.dispatch('install'); await worker.dispatch('activate');
  const request = new Request(url('/b/a3e7ef2-mw3ukc3m/standalone/shell.js'));
  f.fetch.mockClear(); f.fetch.mockResolvedValue(new Response('old code'));
  await worker.dispatch('fetch', {request});
  f.fetch.mockRejectedValue(new Error('offline'));
  const response = await worker.dispatch('fetch', {request});
  expect(await response?.text()).toBe('old code');
  expect(await (await f.open(ASSET_CACHE_NAME)).match(request)).toBeDefined();
});

test('an inert legacy hash body serves offline and migrates once to its exact immutable URL', async () => {
  const f = fixture(), hash = '0'.repeat(64), bytes = Uint8Array.of(0, 1, 127, 128, 254, 255);
  const legacy = await f.open('ws-content-v0'), oldKey = url(`/__ws_content__/v0/${hash}`);
  await legacy.put(oldKey, new Response(bytes)); const oldWrites = vi.spyOn(legacy, 'put');
  const worker = f.load('A', []); await worker.dispatch('install'); await worker.dispatch('activate');
  const publications = vi.spyOn(await f.open(ASSET_CACHE_NAME), 'put');
  const request = new Request(url(`/shardfiles/fixture/blobs/bin/${hash}.bin`));
  f.fetch.mockClear(); f.fetch.mockRejectedValue(new Error('offline'));
  for (let read = 0; read < 2; read++) {
    const response = await worker.dispatch('fetch', {request});
    if (response === undefined) throw new Error('Missing cached immutable response');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  }
  const migrated = await (await f.open(ASSET_CACHE_NAME)).match(request);
  if (migrated === undefined) throw new Error('Missing exact URL migration');
  expect(new Uint8Array(await migrated.arrayBuffer())).toEqual(bytes);
  expect(publications).toHaveBeenCalledTimes(1);
  expect(oldWrites).not.toHaveBeenCalled(); expect(f.fetch).not.toHaveBeenCalled();
  expect(await legacy.match(oldKey)).toBeDefined();
});

test('quota denial cannot destroy inert cached-visit bodies or either old product namespace', async () => {
  const f = fixture(), hash = '1'.repeat(64), bytes = Uint8Array.of(7, 8, 9);
  const legacy = await f.open('ws-content-v0'), oldKey = url(`/__ws_content__/v0/${hash}`);
  await legacy.put(oldKey, new Response(bytes));
  for (const name of ['ws-shardfile-products-v0', 'ws-shardfile-products-v2']) {
    await (await f.open(name)).put(url('/shardfiles/fixture/__visited_shardfile__'), Response.json({source: {identity: {slug: 'fixture'}}, firstParty: true}));
  }
  const worker = f.load('A', []); await worker.dispatch('install'); await worker.dispatch('activate');
  const assets = await f.open(ASSET_CACHE_NAME); vi.spyOn(assets, 'put').mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
  f.fetch.mockClear(); f.fetch.mockRejectedValue(new Error('offline'));
  const request = new Request(url(`/shardfiles/fixture/blobs/bin/${hash}.bin`));
  const response = await worker.dispatch('fetch', {request});
  if (response === undefined) throw new Error('Missing legacy body after quota refusal');
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  expect(await assets.match(request)).toBeUndefined(); expect(await legacy.match(oldKey)).toBeDefined();
  for (const name of ['ws-shardfile-products-v0', 'ws-shardfile-products-v2']) {
    expect(await (await f.open(name)).match(url('/shardfiles/fixture/__visited_shardfile__'))).toBeDefined();
  }
  expect(f.fetch).not.toHaveBeenCalled();
});

test('BUILD/VERSION are identity-only and SKIP_WAITING preserves the adoption protocol', async () => {
  const f = fixture(), worker = f.load('A', []), replies: unknown[] = [];
  for (const type of ['BUILD', 'VERSION']) await worker.dispatch('message', { data: { type }, ports: [{ postMessage: value => { replies.push(value); } }] });
  expect(replies).toEqual([{ type: 'BUILD', build: 'A' }, { type: 'VERSION', build: 'A' }]);
  await worker.dispatch('message', { data: { type: 'SKIP_WAITING' } }); expect(worker.skipWaiting).toHaveBeenCalledOnce();
  await worker.dispatch('message', { data: { type: 'WARM_CODE' } }); expect(f.fetch).not.toHaveBeenCalled();
  expect(await f.caches.keys()).toEqual([]);
});

test('an HTML missing-file answer is returned online but never stored as content', async () => {
  const f = fixture(() => Promise.resolve(new Response('<!doctype html><html>missing</html>', { headers: { 'content-type': 'text/html;charset=utf-8' } })));
  const worker = f.load('A', []), request = new Request(url(`/assets/${'a'.repeat(64)}.bin`));
  expect(await (await worker.dispatch('fetch', { request }))?.text()).toContain('<!doctype html>');
  expect(await (await f.open(ASSET_CACHE_NAME)).match(request)).toBeUndefined();
  await worker.dispatch('fetch', { request }); expect(f.fetch).toHaveBeenCalledTimes(2);
});

test('a poisoned cached HTML body is discarded before reading the actual file', async () => {
  const f = fixture(), worker = f.load('A', []), request = new Request(url('/assets/data-aaaaaaaa.json'));
  const assets = await f.open(ASSET_CACHE_NAME);
  await assets.put(request, new Response('<html>old missing page</html>', { headers: { 'content-type': 'text/html' } }));
  expect(await (await worker.dispatch('fetch', { request }))?.text()).toBe(`body:${request.url}`);
  expect(await (await assets.match(request))?.text()).toBe(`body:${request.url}`);
  expect(f.fetch).toHaveBeenCalledOnce();
});

test('explicit retry bypasses current and legacy content copies without changing its key', async () => {
  const f = fixture(), worker = f.load('A', []), path = `/shardfiles/fixture/blobs/bin/${'a'.repeat(64)}.bin`;
  const request = new Request(url(path), { cache: 'reload' });
  const assets = await f.open(ASSET_CACHE_NAME);
  await assets.put(request, new Response('old current'));
  await (await f.open('ws-content-v0')).put(url(`/__ws_content__/v0/${'a'.repeat(64)}`), new Response('old legacy'));
  expect(await (await worker.dispatch('fetch', { request }))?.text()).toBe(`body:${request.url}`);
  expect(f.fetch).toHaveBeenCalledOnce(); expect(f.fetch.mock.calls[0]?.[0]).toBe(request);
  expect(await (await assets.match(request))?.text()).toBe(`body:${request.url}`);
});

test('precache never publishes HTML in place of its required code', async () => {
  const f = fixture(() => Promise.resolve(new Response('<html>missing</html>', { headers: { 'content-type': 'text/html' } })));
  const worker = f.load('A', ['/assets/a-aaaaaaaa.js'], []);
  await worker.dispatch('install');
  const replies: unknown[] = [];
  await worker.dispatch('message', { ...precached, ports: [{ postMessage: (value: unknown) => { replies.push(value); } }] });
  expect(replies).toEqual([{ type: 'PRECACHE', ok: false, build: 'A' }]);
  expect((await (await f.open('ws-builds-v1')).keys())).toHaveLength(0);
  expect((await (await f.open(ASSET_CACHE_NAME)).keys())).toHaveLength(0);
});

// PAGE-SIZE PZ10 (J276): the content base's origin is kept in one cross-build cache, ws-content-v1, keyed by exact CDN URL.
const CONTENT_CACHE = 'ws-content-v1';
const cdn = 'https://packs.test', base = `${cdn}/content/0123456789abcdef/`;
const cdnPart = `${base}assets/spawn/parts/0123456789abcdef.pack.br`;
/** A network answer of the given response type (a constructed Response is always 'default'). */
const typed = (body: string | null, type: ResponseType, status = 200, headers: Record<string, string> = {}): Response => {
  const response = new Response(body, { status: status === 0 ? 200 : status, headers });
  Object.defineProperty(response, 'type', { value: type });
  if (status === 0) Object.defineProperty(response, 'status', { value: 0 });
  return response;
};

test('PZ10: a content-base read is cache-first from ws-content-v1, fetched in CORS mode with no credentials', async () => {
  const f = fixture(request => Promise.resolve(typed(`cdn:${request.url}`, 'cors'))), worker = f.load('A', [], [], { base });
  await worker.dispatch('install'); await worker.dispatch('activate');
  f.fetch.mockClear();
  // a no-cors read (an image) is asked again in CORS mode with no credentials, keeping the rest of the request
  const request = new Request(cdnPart, { mode: 'no-cors', redirect: 'manual' });
  expect(await (await worker.dispatch('fetch', { request }))?.text()).toBe(`cdn:${cdnPart}`);
  const sent = f.fetch.mock.calls[0]?.[0];
  if (!(sent instanceof Request)) throw new Error('Missing CORS request');
  expect(sent.url).toBe(cdnPart); expect(sent.mode).toBe('cors'); expect(sent.credentials).toBe('omit'); expect(sent.redirect).toBe('manual');
  expect(await (await (await f.open(CONTENT_CACHE)).match(`${cdn}/__ws_content__/v1/assets/spawn/parts/0123456789abcdef.pack.br`))?.text()).toBe(`cdn:${cdnPart}`);
  expect(await (await f.open(ASSET_CACHE_NAME)).match(`${cdn}/__ws_content__/v1/assets/spawn/parts/0123456789abcdef.pack.br`)).toBeUndefined();
  f.fetch.mockRejectedValue(new Error('offline'));
  expect(await (await worker.dispatch('fetch', { request: new Request(cdnPart, { mode: 'no-cors' }) }))?.text()).toBe(`cdn:${cdnPart}`);
  expect(f.fetch).toHaveBeenCalledOnce();
});

test('PZ10: the content cache stores only a cors 200, never an opaque answer or a 206', async () => {
  for (const answer of [() => typed(null, 'opaque', 0), () => typed('part', 'cors', 206), () => typed('basic', 'basic'),
    () => typed('<html>missing</html>', 'cors', 200, { 'content-type': 'text/html' })]) {
    const f = fixture(() => Promise.resolve(answer())), worker = f.load('A', [], [], { base });
    const response = await worker.dispatch('fetch', { request: new Request(cdnPart) });
    expect(response).toBeDefined();
    expect(await (await f.open(CONTENT_CACHE)).keys()).toEqual([]);
  }
  // A no-cors read the CDN will not answer with CORS still loads (opaque), and is never kept.
  const f = fixture(request => request.mode === 'cors' ? Promise.reject(new TypeError('CORS refused')) : Promise.resolve(typed(null, 'opaque', 0)));
  const worker = f.load('A', [], [], { base }), image = `${base}assets/title/hero-0123456789abcdef.jpg`;
  expect((await worker.dispatch('fetch', { request: new Request(image, { mode: 'no-cors' }) }))?.type).toBe('opaque');
  expect(await (await f.open(CONTENT_CACHE)).keys()).toEqual([]);
});

test('OF21: offline, a named content read the content cache misses is answered by the page-URL copy the asset cache holds', async () => {
  const f = fixture(() => Promise.reject(new TypeError('Failed to fetch'))), worker = f.load('A', [], [], { base });
  const assets = await f.open(ASSET_CACHE_NAME);
  const member = '/shardfiles/fx/sections/world/terrain.json?v=0123abcd', tables = '/assets/boot-tables-e42a1de3.json', plain = '/shardfiles/fx/shard.json';
  for (const path of [member, tables, plain]) await assets.put(url(path), new Response(`page:${path}`));
  expect(await (await worker.dispatch('fetch', { request: new Request(`${base}${member.slice(1)}`) }))?.text()).toBe(`page:${member}`);
  expect(await (await worker.dispatch('fetch', { request: new Request(`${base}${tables.slice(1)}`) }))?.text()).toBe(`page:${tables}`);
  // a mutable name may differ from the page's copy: it fails as before
  await expect(worker.dispatch('fetch', { request: new Request(`${base}${plain.slice(1)}`) })).rejects.toThrow('Failed to fetch');
  // online, the network still answers (the page copy is only the offline fallback)
  f.fetch.mockImplementation((input: Request | string) => Promise.resolve(typed(`cdn:${typeof input === 'string' ? input : input.url}`, 'cors')));
  const fresh = '/shardfiles/fx/sections/world/water.json?v=89abcdef';
  await assets.put(url(fresh), new Response('page copy'));
  expect(await (await worker.dispatch('fetch', { request: new Request(`${base}${fresh.slice(1)}`) }))?.text()).toBe(`cdn:${base}${fresh.slice(1)}`);
});

test('OF21: the offline page copy is looked up by the key\'s version, never a bare copy another build kept', async () => {
  const f = fixture(() => Promise.reject(new TypeError('Failed to fetch')));
  const worker = f.load('A', [], [], { base, versions: { '/shardfiles/fx/shard.json': '0123abcd' } });
  const assets = await f.open(ASSET_CACHE_NAME);
  await assets.put(url('/shardfiles/fx/shard.json'), new Response('older build'));
  await expect(worker.dispatch('fetch', { request: new Request(`${base}shardfiles/fx/shard.json`) })).rejects.toThrow('Failed to fetch');
  await assets.put(url('/shardfiles/fx/shard.json?v=0123abcd'), new Response('this build'));
  expect(await (await worker.dispatch('fetch', { request: new Request(`${base}shardfiles/fx/shard.json`) }))?.text()).toBe('this build');
  // an HTML answer or a partial body kept there is never served
  await assets.put(url('/assets/boot-tables-0123abcd.json'), new Response('<html>', { headers: { 'content-type': 'text/html' } }));
  await expect(worker.dispatch('fetch', { request: new Request(`${base}assets/boot-tables-0123abcd.json`) })).rejects.toThrow('Failed to fetch');
});

test('PZ10: no activate deletes ws-content-v1', async () => {
  const f = fixture(request => Promise.resolve(typed(`cdn:${request.url}`, 'cors')));
  const first = f.load('A', ['/b/A/a-aaaaaaaa.js'], [], { base });
  await first.dispatch('install'); await first.dispatch('activate'); await first.dispatch('message', precached);
  await first.dispatch('fetch', { request: new Request(cdnPart) });
  for (const build of ['B', 'C', 'D']) {
    const next = f.load(build, [`/b/${build}/a-aaaaaaaa.js`], [], { base });
    await next.dispatch('install'); await next.dispatch('message', precached); await next.dispatch('activate');
  }
  expect(await f.caches.keys()).toContain(CONTENT_CACHE);
  expect(await (await f.open(CONTENT_CACHE)).match(`${cdn}/__ws_content__/v1/assets/spawn/parts/0123456789abcdef.pack.br`)).toBeDefined();
});

test('PZ10: the books precache at their CDN URLs, in CORS mode, and adoption waits for them', async () => {
  const books = [`${base}assets/spawn/packs-A.json`, `${base}assets/spawn/server-A.json`];
  let refuse = true;
  const f = fixture(request => Promise.resolve(request.url.startsWith(cdn) ? (refuse ? typed(null, 'opaque', 0) : typed(`cdn:${request.url}`, 'cors')) : new Response(`body:${request.url}`)));
  // a build with no world (preview's names): a world build never precaches the server book (OF5)
  const worker = f.load('A', ['/b/A/a-aaaaaaaa.js'], [], { base, files: books }, previewDocument);
  await worker.dispatch('install'); await worker.dispatch('activate');
  expect(f.fetch).not.toHaveBeenCalled(); // DL1: nothing before control
  const replies: unknown[] = [], port = { postMessage: (value: unknown) => { replies.push(value); } };
  await worker.dispatch('message', { ...precached, ports: [port] });
  expect(replies).toEqual([{ type: 'PRECACHE', ok: false, build: 'A' }]);
  expect(await (await f.open('ws-preview-builds-v1')).keys()).toHaveLength(0);
  refuse = false;
  await worker.dispatch('message', { ...precached, ports: [port] });
  expect(replies.at(-1)).toEqual({ type: 'PRECACHE', ok: true, build: 'A' });
  const content = await f.open('ws-preview-content-v1');
  for (const book of books) expect(await (await content.match(book))?.text()).toBe(`cdn:${book}`);
  for (const [input] of f.fetch.mock.calls) if (input instanceof Request && input.url.startsWith(cdn)) { expect(input.mode).toBe('cors'); expect(input.credentials).toBe('omit'); }
  // the build's own record names its page code only, so no activate ever reaches into the content cache
  const record = await (await f.open('ws-preview-builds-v1')).match(url('/__ws_build__/A'));
  expect(await record?.json()).toEqual({ files: [url('/b/A/a-aaaaaaaa.js')] });
});

test('PZ10: the content origin\'s mutable files go to the network untouched', async () => {
  const f = fixture(), worker = f.load('A', [], [], { base });
  for (const path of ['/clear-cache.json', '/releases/preview.json', '/releases/staging-placements.json', '/content/0123456789abcdef/assets/x.json?sw=0']) {
    expect(await worker.dispatch('fetch', { request: new Request(`${cdn}${path}`) })).toBeUndefined();
  }
  expect(await worker.dispatch('fetch', { request: new Request(cdnPart, { method: 'HEAD' }) })).toBeUndefined();
  expect(f.fetch).not.toHaveBeenCalled();
});

test('PZ10: with no content base the worker behaves as today: another origin is never touched', async () => {
  const f = fixture(), worker = f.load('A', ['/b/A/a-aaaaaaaa.js']);
  await worker.dispatch('install'); await worker.dispatch('activate'); await worker.dispatch('message', precached);
  expect(f.fetch.mock.calls.map(([input]) => input instanceof Request ? input.url : input)).toEqual([url('/manifest.webmanifest'), url('/b/A/a-aaaaaaaa.js')]);
  f.fetch.mockClear();
  for (const request of [new Request(cdnPart), new Request(`${cdn}/assets/spawn/packs-A.json`)]) expect(await worker.dispatch('fetch', { request })).toBeUndefined();
  expect(f.fetch).not.toHaveBeenCalled();
  expect(await f.caches.keys()).not.toContain(CONTENT_CACHE);
});

test('PZ10: a part on the page origin is content too, so it survives an update', async () => {
  const f = fixture(), part = url('/assets/spawn/parts/fedcba9876543210.pack.br');
  const first = f.load('A', [], []); await first.dispatch('install'); await first.dispatch('activate');
  expect(await (await first.dispatch('fetch', { request: new Request(part) }))?.text()).toBe(`body:${part}`);
  expect(await (await f.open(CONTENT_CACHE)).match(part)).toBeDefined();
  expect(await (await f.open('ws-shell-v3-A')).match(part)).toBeUndefined();
  const next = f.load('B', [], []); await next.dispatch('install'); await next.dispatch('activate');
  expect(await f.caches.keys()).not.toContain('ws-shell-v3-A');
  f.fetch.mockClear(); f.fetch.mockRejectedValue(new Error('offline'));
  expect(await (await next.dispatch('fetch', { request: new Request(part) }))?.text()).toBe(`body:${part}`);
  expect(f.fetch).not.toHaveBeenCalled();
});

test('PZ10: a CORS or same-origin-mode read on the CDN goes exactly as it came', async () => {
  const f = fixture(request => Promise.resolve(typed(`cdn:${request.url}`, 'cors'))), worker = f.load('A', [], [], { base });
  const asked = [new Request(`${base}assets/spawn/a.json`, { headers: { range: 'bytes=0-9', 'if-range': '"tag"' } }), new Request(`${base}assets/spawn/b.json`, { mode: 'same-origin' })];
  for (const request of asked) await worker.dispatch('fetch', { request });
  expect(f.fetch.mock.calls.map(([input]) => input)).toEqual(asked);
});

test('PZ10: a content base on the page\'s own origin owns its folder only, and keeps its same-origin answers', async () => {
  const local = url('/content/0123456789abcdef/'), book = `${local}assets/spawn/packs-A.json`;
  const f = fixture(request => Promise.resolve(typed(`body:${request.url}`, 'basic'))), worker = f.load('A', [], [], { base: local, files: [book] });
  await worker.dispatch('install'); await worker.dispatch('activate');
  const replies: unknown[] = [];
  await worker.dispatch('message', { ...precached, ports: [{ postMessage: (value: unknown) => { replies.push(value); } }] });
  expect(replies).toEqual([{ type: 'PRECACHE', ok: true, build: 'A' }]);
  expect(await (await worker.dispatch('fetch', { request: new Request(url('/')) }))?.text()).toBe(document);
  for (const path of ['/version.json', '/api/telemetry']) expect(await worker.dispatch('fetch', { request: new Request(url(path)) })).toBeUndefined();
  f.fetch.mockClear(); f.fetch.mockRejectedValue(new Error('offline'));
  expect(await (await worker.dispatch('fetch', { request: new Request(book) }))?.text()).toBe(`body:${book}`);
});

test('QA 11-12 row 36: /programs/ and /shardfiles/ go network first, are kept per build, and answer from the cache offline', async () => {
  let offline = false;
  const f = fixture(request => offline ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new Response(`net:${request.url}`)));
  const worker = f.load('A', [], []);
  await worker.dispatch('install'); await worker.dispatch('activate');
  const files = ['/programs/driftwood-isle.json', '/shardfiles/far-reach/sections/world/tiles.json'];
  for (const path of files) expect(await (await worker.dispatch('fetch', { request: new Request(url(path)) }))?.text()).toBe(`net:${url(path)}`);
  const shellCache = await f.open('ws-shell-v3-A');
  for (const path of files) expect(await (await shellCache.match(url(path)))?.text(), 'kept in this build\'s shell').toBe(`net:${url(path)}`);
  // Online, a deploy's new copy is read first, never the kept one.
  await shellCache.put(url(files[0] ?? ''), new Response('old'));
  expect(await (await worker.dispatch('fetch', { request: new Request(url(files[0] ?? '')) }))?.text()).toBe(`net:${url(files[0] ?? '')}`);
  offline = true;
  for (const path of files) expect(await (await worker.dispatch('fetch', { request: new Request(url(path)) }))?.text(), 'offline: the kept copy').toBe(`net:${url(path)}`);
  // A file this device never read still fails at once offline, as the network does.
  await expect(worker.dispatch('fetch', { request: new Request(url('/programs/nalati-grasslands.json')) })).rejects.toThrow('Failed to fetch');
});

test('OF7: an update carries the last build\'s /programs/ and /shardfiles/ copies, so the first offline launch has them', async () => {
  let offline = false;
  const f = fixture(request => offline ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new Response(`net:${request.url}`)));
  const first = f.load('A', [], []); await first.dispatch('install'); await first.dispatch('activate');
  const files = ['/programs/driftwood-isle.json', '/shardfiles/far-reach/sections/world/tiles.json', '/shardfiles/far-reach/discovery.json'];
  for (const path of files) await first.dispatch('fetch', { request: new Request(url(path)) });
  // Build B installs and activates online, and the device visits no shard on it.
  const next = f.load('B', [], []); await next.dispatch('install');
  // A copy B already holds is newer than A's, and is kept.
  await (await f.open('ws-shell-v3-B')).put(url(files[2] ?? ''), new Response('B'));
  await next.dispatch('activate');
  expect(await f.caches.keys()).not.toContain('ws-shell-v3-A');
  offline = true;
  for (const path of files.slice(0, 2)) expect(await (await next.dispatch('fetch', { request: new Request(url(path)) }))?.text(), `${path} offline after the update`).toBe(`net:${url(path)}`);
  expect(await (await next.dispatch('fetch', { request: new Request(url(files[2] ?? '')) }))?.text()).toBe('B');
  // Online, B still reads the network first: the carried copy only answers when the network can't.
  offline = false;
  expect(await (await next.dispatch('fetch', { request: new Request(url(files[0] ?? '')) }))?.text()).toBe(`net:${url(files[0] ?? '')}`);
});

test('OF5: a world build never precaches the solo server (its code and its server book); a build with no world does', async () => {
  const solo = ['/b/B/standalone/serverWorker-aaaaaaaa.js', '/b/B/standalone/serverRuntime-bbbbbbbb.js', '/assets/spawn/server-B.json'];
  const kept = ['/b/B/standalone/online.js', '/b/B/standalone/identity.js', '/assets/a-aaaaaaaa.js'];
  const world = '<!doctype html><html><head><script>globalThis.__WS_WORLD__={"release":"https://packs.test/releases/staging.json","key":"ab"};globalThis.__WS_BUILD_ID__="B";</script></head></html>';
  const read = (f: ReturnType<typeof fixture>): string[] => f.fetch.mock.calls.map(([input]) => new URL(typeof input === 'string' ? input : input.url).pathname);
  const staged = fixture(), worker = staged.load('B', [...solo, ...kept], [], {}, world);
  await worker.dispatch('install'); await worker.dispatch('activate'); await worker.dispatch('message', precached);
  expect(read(staged).sort()).toEqual([...kept].sort());
  const record = await (await staged.open('ws-staging-builds-v1')).match(url('/__ws_build__/B'));
  expect((await record?.json() as { files: string[] }).files.map(file => new URL(file).pathname).sort(), 'the generation is complete without them').toEqual([...kept].sort());
  const preview = fixture(), solo2 = preview.load('B', [...solo, ...kept], [], {}, previewDocument);
  await solo2.dispatch('install'); await solo2.dispatch('activate'); await solo2.dispatch('message', precached);
  expect(read(preview).sort()).toEqual([...solo, ...kept].sort());
  // with a content base the server book is precached there: a world build skips it on the base too
  const based = fixture(), onBase = based.load('B', kept, [], { base: 'https://packs.test/content/s1/', files: ['https://packs.test/content/s1/assets/spawn/server-B.json', 'https://packs.test/content/s1/assets/spawn/packs-B.json'] }, world);
  await onBase.dispatch('install'); await onBase.dispatch('activate'); await onBase.dispatch('message', precached);
  expect(read(based).filter(path => path.startsWith('/content/'))).toEqual(['/content/s1/assets/spawn/packs-B.json']);
});

test('OF5: a spawn code list is content-named and the deck\'s draft art is network first: both answer offline after an update', async () => {
  let offline = false;
  const f = fixture(request => offline ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new Response(`net:${request.url}`)));
  const first = f.load('A', [], []); await first.dispatch('install'); await first.dispatch('activate');
  const files = ['/assets/spawn/code/0123456789abcdef.json', '/drafts/thin-ice/50ecc454e23ed708-thumb.webp'];
  for (const path of files) await first.dispatch('fetch', { request: new Request(url(path)) });
  expect(await (await f.open(ASSET_CACHE_NAME)).match(url(files[0] ?? '')), 'the code list in the cross-build cache').toBeDefined();
  expect(await (await f.open('ws-shell-v3-A')).match(url(files[1] ?? '')), 'the draft card in the build\'s shell, carried on update').toBeDefined();
  const next = f.load('B', [], []); await next.dispatch('install'); await next.dispatch('activate');
  offline = true;
  for (const path of files) expect(await (await next.dispatch('fetch', { request: new Request(url(path)) }))?.text(), `${path} offline after the update`).toBe(`net:${url(path)}`);
  // a plain name in the same folders is not content: it still goes to the build's shell, so an update drops it
  offline = false; await next.dispatch('fetch', { request: new Request(url('/assets/spawn/code/index.json')) });
  expect(await (await f.open(ASSET_CACHE_NAME)).match(url('/assets/spawn/code/index.json'))).toBeUndefined();
});

test('OF5a: a title\'s update PRECACHE fills a new build\'s code only on a device that held an older build, never a first visit', async () => {
  const update = { data: { type: 'PRECACHE', update: true }, source: { id: 'title', postMessage: () => undefined } };
  const fresh = fixture(), first = fresh.load('A', ['/b/A/standalone/identity.js']);
  await first.dispatch('install'); await first.dispatch('activate'); fresh.fetch.mockClear();
  await first.dispatch('message', update);
  expect(fresh.fetch, 'S2: a first visit\'s title reads nothing').not.toHaveBeenCalled();
  expect(await (await fresh.open('ws-builds-v1')).keys()).toHaveLength(0);
  // A device that played build A: A's generation is held. B arrives on the title only.
  const f = fixture(), a = f.load('A', ['/b/A/standalone/identity.js']);
  await a.dispatch('install'); await a.dispatch('activate'); await a.dispatch('message', precached);
  const b = f.load('B', ['/b/B/standalone/identity.js']); await b.dispatch('install'); await b.dispatch('activate');
  await b.dispatch('message', update);
  expect(await (await f.open(ASSET_CACHE_NAME)).match(url('/b/B/standalone/identity.js')), 'B\'s code, before any shard visit on B').toBeDefined();
  expect(await (await f.open('ws-builds-v1')).match(url('/__ws_build__/B'))).toBeDefined();
});

test('PZ12: an isolated build answers its document and every worker script with COOP and COEP, cached copies too', async () => {
  const isolation = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' };
  const worker = (path: string): Request => { const request = new Request(url(path)); Object.defineProperty(request, 'destination', { value: 'worker' }); return request; };
  const script = '/b/A/standalone/server-worker.js', f = fixture(), held = f.load('A', [script], shell, {}, document, isolation);
  await held.dispatch('install'); await held.dispatch('activate'); await held.dispatch('message', precached);
  // the copy held from before the switch carries no isolation of its own
  expect((await (await f.open(ASSET_CACHE_NAME)).match(url(script)))?.headers.get('cross-origin-embedder-policy')).toBeNull();
  const page = await held.dispatch('fetch', { request: new Request(url('/')) });
  const served = await held.dispatch('fetch', { request: worker(script) }), plainScript = await held.dispatch('fetch', { request: new Request(url(script)) });
  expect(page?.headers.get('cross-origin-embedder-policy')).toBe('require-corp');
  expect(served?.headers.get('cross-origin-embedder-policy')).toBe('require-corp');
  expect(served?.headers.get('cross-origin-opener-policy')).toBe('same-origin');
  expect(await served?.text()).toBe(`body:${url(script)}`);
  expect(plainScript?.headers.get('cross-origin-embedder-policy'), 'a same-origin module needs no COEP of its own').toBeNull();
  // a channel that is not isolated leaves worker scripts as served
  const plain = fixture(), open = plain.load('A', [script]); await open.dispatch('install'); await open.dispatch('activate');
  expect((await open.dispatch('fetch', { request: worker(script) }))?.headers.get('cross-origin-embedder-policy')).toBeNull();
});

// Meta IPHONE13-DRIFTWOOD DW12: every channel's baked document says COOP (a boot after a COOP-less page gets a fresh
// WebContent); without COEP the channel is not isolated, so worker scripts go out as served.
test('DW12: a channel that is not isolated still answers its document with COOP, and leaves worker scripts alone', async () => {
  const worker = (path: string): Request => { const request = new Request(url(path)); Object.defineProperty(request, 'destination', { value: 'worker' }); return request; };
  const script = '/b/A/standalone/server-worker.js', f = fixture(), held = f.load('A', [script], shell, {}, document, { 'cross-origin-opener-policy': 'same-origin' });
  await held.dispatch('install'); await held.dispatch('activate'); await held.dispatch('message', precached);
  const page = await held.dispatch('fetch', { request: new Request(url('/')) });
  expect([page?.headers.get('cross-origin-opener-policy'), page?.headers.get('cross-origin-embedder-policy')]).toEqual(['same-origin', null]);
  const served = await held.dispatch('fetch', { request: worker(script) });
  expect([served?.headers.get('cross-origin-opener-policy') ?? null, served?.headers.get('cross-origin-embedder-policy') ?? null]).toEqual([null, null]);  // the warm return's stop between boots (staging: /robots.txt) gets the baked page, but not its policy, so WebKit still
  // swaps processes on the way back to the game
  const slug = await held.dispatch('fetch', { request: nav('/slug/driftwood-isle') }), robots = await held.dispatch('fetch', { request: nav('/robots.txt') });
  expect([await slug?.text(), slug?.headers.get('cross-origin-opener-policy')]).toEqual([document, 'same-origin']);
  expect([await robots?.text(), robots?.headers.get('cross-origin-opener-policy')]).toEqual([document, null]);
  // the leave page between two game documents is its own bytes with no COOP, from the worker, so it answers offline too
  const leave = await held.dispatch('fetch', { request: nav('/leave?to=%2Fslug%2Fdriftwood-isle') });
  expect([await leave?.text(), leave?.headers.get('cross-origin-opener-policy') ?? null, leave?.headers.get('cache-control')]).toEqual([LEAVE_PAGE, null, 'no-store']);
});

// OFFLINE OF12 (J298: "The preview build should have a different cache"): every cache name carries the channel, so preview and
// staging served on one origin keep disjoint caches, and neither's activate deletes the other's.
const stagingDocument = '<!doctype html><html><head><script>globalThis.__WS_WORLD__={"release":"https://packs.test/releases/staging.json","key":"ab"};</script></head></html>';
test('OF12: a preview worker and a staging worker on one origin keep disjoint caches, and neither\'s activate deletes the other\'s', async () => {
  const f = fixture(), files = ['/assets/a-aaaaaaaa.js'], programs = '/programs/driftwood-isle.json';
  const contents = async (): Promise<Map<string, number>> => new Map(await Promise.all((await f.caches.keys()).map(async name => [name, (await (await f.open(name)).keys()).length] as const)));
  const preview = f.load('P1', files, shell, {}, previewDocument);
  await preview.dispatch('install'); await preview.dispatch('activate'); await preview.dispatch('message', precached);
  await preview.dispatch('fetch', { request: new Request(url(programs)) });
  const previewOnly = await contents();
  expect([...previewOnly.keys()].sort()).toEqual(['ws-force-update-j383-v1', 'ws-preview-assets-v1', 'ws-preview-builds-v1', 'ws-preview-shell-v3-P1']);
  const staging = f.load('S1', files, shell, {}, stagingDocument);
  await staging.dispatch('install'); await staging.dispatch('activate'); await staging.dispatch('message', precached);
  await staging.dispatch('fetch', { request: new Request(url(programs)) });
  const both = await contents();
  for (const [name, count] of previewOnly) expect(both.get(name), `staging's activate kept ${name}`).toBe(count);
  expect([...both.keys()].filter(name => !previewOnly.has(name)).sort()).toEqual(['ws-staging-assets-v1', 'ws-staging-builds-v1', 'ws-staging-shell-v3-S1']);
  // preview's next build: its own older shell goes, staging's stay whole
  const next = f.load('P2', files, shell, {}, previewDocument);
  await next.dispatch('install'); await next.dispatch('activate');
  const after = await contents();
  for (const name of ['ws-staging-assets-v1', 'ws-staging-builds-v1', 'ws-staging-shell-v3-S1']) expect(after.get(name), `preview's activate kept ${name}`).toBe(both.get(name));
  expect(after.has('ws-preview-shell-v3-P1')).toBe(false);
  expect(await (await f.open('ws-preview-shell-v3-P2')).match(url(programs)), 'preview carried its own network-first copy').toBeDefined();
  // each channel's worker reads its own caches only
  const opened = vi.spyOn(f.caches, 'open'); await next.dispatch('fetch', { request: new Request(url(files[0] ?? '')) });
  expect(opened.mock.calls.map(([name]) => name).filter(name => !name.startsWith('ws-preview-'))).toEqual([]);
});

test('OF12: production keeps its names and marks the origin; another channel drops its pre-OF12 production-named caches only where production never ran', async () => {
  const files = ['/assets/a-aaaaaaaa.js'];
  const prod = fixture(), worker = prod.load('A', files);
  await worker.dispatch('install'); await worker.dispatch('activate'); await worker.dispatch('message', precached);
  expect((await prod.caches.keys()).sort()).toEqual(['ws-assets-v1', 'ws-builds-v1', 'ws-force-update-j383-v1', 'ws-production-mark', 'ws-shell-v3-A']);
  const staging = prod.load('S1', files, shell, {}, stagingDocument);
  await staging.dispatch('install'); await staging.dispatch('activate');
  expect((await prod.caches.keys()).filter(name => !name.startsWith('ws-staging-')).sort(), 'production ran here: its caches stay')
    .toEqual(['ws-assets-v1', 'ws-builds-v1', 'ws-force-update-j383-v1', 'ws-production-mark', 'ws-shell-v3-A']);
  // the staging origin itself: its pre-OF12 caches had production's names; the first channel-named worker drops them once
  const old = fixture();
  for (const name of ['ws-assets-v1', 'ws-builds-v1', 'ws-shell-v3-old', 'ws-content-v1', 'ws-immutable']) await (await old.open(name)).put(url('/x'), new Response('x'));
  const first = old.load('S1', files, shell, {}, stagingDocument);
  await first.dispatch('install'); await first.dispatch('activate');
  expect((await old.caches.keys()).sort()).toEqual(['ws-force-update-j383-v1', 'ws-staging-assets-v1', 'ws-staging-builds-v1', 'ws-staging-shell-v3-S1']);
});


test('NB11: a new release set reuses hashed parts and paint, but changed paint and metadata stay separate', async () => {
  const f = fixture(request => Promise.resolve(typed(`cdn:${request.url}`, 'cors')));
  const paint = '/assets/nine-dragon/paint/concrete.phone.webp', part = '/assets/spawn/parts/0123456789abcdef.pack.br';
  const first = f.load('A', [], [], {base, versions: {[paint]: 'aaaaaaaa'}});
  for (const path of [part, paint, '/shardfiles/nine/shard.json']) await first.dispatch('fetch', {request: new Request(`${base}${path.slice(1)}`)});
  const nextBase = `${cdn}/content/fedcba9876543210/`;
  const next = f.load('B', [], [], {base: nextBase, versions: {[paint]: 'aaaaaaaa'}});
  await next.dispatch('install'); await next.dispatch('activate');
  f.fetch.mockClear();
  for (const path of [part, paint]) {
    expect(await (await next.dispatch('fetch', {request: new Request(`${nextBase}${path.slice(1)}`)}))?.text()).toBe(`cdn:${base}${path.slice(1)}`);
  }
  expect(f.fetch).not.toHaveBeenCalled();
  await next.dispatch('fetch', {request: new Request(`${nextBase}shardfiles/nine/shard.json`)});
  expect(f.fetch).toHaveBeenCalledOnce();
  const changed = f.load('C', [], [], {base: nextBase, versions: {[paint]: 'bbbbbbbb'}});
  await changed.dispatch('fetch', {request: new Request(`${nextBase}${paint.slice(1)}`)});
  expect(f.fetch).toHaveBeenCalledTimes(2);
  await next.dispatch('fetch', {request: new Request(`${nextBase}${part.slice(1)}`, {cache: 'reload'})});
  expect(f.fetch).toHaveBeenCalledTimes(3);
  const staging = f.load('D', [], [], {base: nextBase, versions: {[paint]: 'aaaaaaaa'}}, document.replace('production.json', 'staging.json'));
  await staging.dispatch('fetch', {request: new Request(`${nextBase}${paint.slice(1)}`)});
  expect(f.fetch).toHaveBeenCalledTimes(4);
  expect((await (await f.open(CONTENT_CACHE)).keys()).map(key => key.url)).toContain(`${cdn}/__ws_content__/v1${paint}?v=aaaaaaaa`);
});

test('NB11: versioned CDN content and precache share a content key across sets', async () => {
  const f = fixture(request => Promise.resolve(typed(request.url, 'cors'))), path = 'assets/paint.webp?v=aaaaaaaa';
  const old = f.load('A', [], [], {base, files: [`${base}${path}`]});
  await old.dispatch('message', precached);
  const nextBase = `${cdn}/content/another-set/`, next = f.load('B', [], [], {base: nextBase, files: [`${nextBase}${path}`]});
  f.fetch.mockClear();
  await next.dispatch('message', precached);
  expect(await (await next.dispatch('fetch', {request: new Request(`${nextBase}${path}`)}))?.text()).toBe(`${base}${path}`);
  expect(f.fetch).not.toHaveBeenCalled();
});

// Fix preview PV4 (J276): a page that bakes a zone table reads its zones from the cooked bucket; the worker goes to the network
// first and keeps each CORS 200, so an offline reload answers what the online visit read. A page with no table leaves them alone.
test('PV4: a cooked read is network first and kept, and answered from the cache offline', async () => {
  const bucket = 'http://127.0.0.1:4522/', index = `${bucket}shards/driftwood-isle/0.3.1/cooks/1.0.0/${'c'.repeat(64)}/index.json`;
  const page = `<!doctype html><html><head><script type="application/json" id="ws-zone-table">${JSON.stringify({ version: 1, origin: bucket })}</script></head><body>shell</body></html>`;
  let online = true;
  const f = fixture(request => online ? Promise.resolve(typed(`cooked:${request.url}`, 'cors')) : Promise.reject(new Error('offline'))), worker = f.load('A', [], [], {}, page);
  await worker.dispatch('install'); await worker.dispatch('activate');
  expect(await (await worker.dispatch('fetch', { request: new Request(index) }))?.text()).toBe(`cooked:${index}`);
  const kept = [...f.books.keys()].find(name => /^ws-(?:[a-z]+-)?cooked-v1$/u.test(name));
  expect(kept).toBeDefined();
  expect(await (await f.open(kept ?? '')).match(index)).toBeDefined();
  online = false;
  expect(await (await worker.dispatch('fetch', { request: new Request(index) }))?.text()).toBe(`cooked:${index}`);
  // outside the bucket's /shards/ keys, and on a page with no table, the worker does not answer
  expect(await worker.dispatch('fetch', { request: new Request(`${bucket}other.json`) })).toBeUndefined();
  const plain = fixture(() => Promise.resolve(typed('x', 'cors'))).load('B', [], [], {}, previewDocument);
  expect(await plain.dispatch('fetch', { request: new Request(index) })).toBeUndefined();
});

// Meta CACHE-FRIENDLY-COOK-BUCKET CK7 (J545): a cooked key named by its bytes (a zone-store file, a content-named copy, an index)
// answers from the cache with no fetch; a cook's other output stays network first. Once a zone's current index is held, what
// only its older cook named goes; another zone's files stay.
test('CK7: an immutable cooked key answers from the cache first, and an older cook of an entered zone is trimmed', async () => {
  const bucket = 'http://127.0.0.1:4522/', sha = (c: string): string => c.repeat(64);
  const oldIndex = `${bucket}shards/pine-hollow/0.0.18/cooks/1.21.0/${sha('a')}/index.json`;
  const newIndex = `${bucket}shards/pine-hollow/0.0.18/cooks/1.22.0/${sha('b')}/index.json`;
  const otherIndex = `${bucket}shards/far-reach/0.0.10/cooks/1.21.0/${sha('c')}/index.json`;
  const kept = `shards/pine-hollow/common/${sha('1')}.pack.br`, onlyOld = `shards/pine-hollow/0.0.18/cooks/1.21.0/assets/spawn/manifest.json`;
  const other = `shards/far-reach/0.0.10/common/${sha('2')}.png`, generated = `${bucket}shards/pine-hollow/0.0.18/cooks/1.21.0/assets/spawn/x.json`;
  const bodies: Record<string, string> = {
    [oldIndex]: JSON.stringify({ objects: { 'a.pack.br': kept, 'manifest.json': onlyOld } }),
    [newIndex]: JSON.stringify({ objects: { 'a.pack.br': kept } }),
    [otherIndex]: JSON.stringify({ objects: { 'b.png': other } }),
  };
  const table = { version: 1, origin: bucket, zones: [{ slug: 'pine-hollow', shardVersion: '0.0.18', index: newIndex.slice(bucket.length) },
    { slug: 'far-reach', shardVersion: '0.0.10', index: otherIndex.slice(bucket.length) }] };
  const page = `<!doctype html><html><head><script type="application/json" id="ws-zone-table">${JSON.stringify(table)}</script></head><body>shell</body></html>`;
  const f = fixture(request => Promise.resolve(typed(bodies[request.url] ?? `bytes:${request.url}`, 'cors'))), worker = f.load('A', [], [], {}, page);
  await worker.dispatch('install'); await worker.dispatch('activate');
  const read = async (url: string): Promise<string | undefined> => (await worker.dispatch('fetch', { request: new Request(url) }))?.text();
  for (const url of [oldIndex, otherIndex, `${bucket}${kept}`, `${bucket}${onlyOld}`, `${bucket}${other}`, generated]) await read(url);
  f.fetch.mockClear();
  // Held immutable keys: no fetch at all.
  expect(await read(`${bucket}${kept}`)).toBe(`bytes:${bucket}${kept}`);
  expect(await read(oldIndex)).toBe(bodies[oldIndex]);
  expect(await read(`${bucket}${other}`)).toBe(`bytes:${bucket}${other}`);
  expect(f.fetch).not.toHaveBeenCalled();
  // A cook's own output under cooks/<version>/ stays network first.
  await read(generated);
  expect(f.fetch).toHaveBeenCalledTimes(1);
  // The zone's current index arrives: the older cook's index and the file only it named go; shared and other-zone files stay.
  await read(newIndex);
  await vi.waitFor(async () => {
    const name = [...f.books.keys()].find(entry => /^ws-(?:[a-z]+-)?cooked-v1$/u.test(entry)) ?? '';
    const held = new Set((await (await f.open(name)).keys()).map(request => request.url));
    expect(held.has(oldIndex)).toBe(false);
    expect(held.has(`${bucket}${onlyOld}`)).toBe(false);
    expect([newIndex, otherIndex, `${bucket}${kept}`, `${bucket}${other}`].every(url => held.has(url))).toBe(true);
  });
});

// Meta CACHE-FRIENDLY-COOK-BUCKET CK12: the page reads a zone's index from two places at boot; two reads of one immutable cooked key
// in flight at once make one network fetch, and both get its bytes.
test('CK12: two reads of one cooked index in flight fetch it once', async () => {
  const bucket = 'http://127.0.0.1:4522/', index = `${bucket}shards/pine-hollow/0.0.18/cooks/1.22.1/${'b'.repeat(64)}/index.json`;
  const table = { version: 1, origin: bucket, zones: [{ slug: 'pine-hollow', shardVersion: '0.0.18', index: index.slice(bucket.length) }] };
  const page = `<!doctype html><html><head><script type="application/json" id="ws-zone-table">${JSON.stringify(table)}</script></head><body>shell</body></html>`;
  let release = (): void => undefined;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const f = fixture(async request => { await gate; return typed(`bytes:${request.url}`, 'cors'); }), worker = f.load('A', [], [], {}, page);
  await worker.dispatch('install'); await worker.dispatch('activate');
  f.fetch.mockClear();
  const read = async (): Promise<string | undefined> => (await worker.dispatch('fetch', { request: new Request(index) }))?.text();
  const both = Promise.all([read(), read()]);
  await vi.waitFor(() => { expect(f.fetch).toHaveBeenCalledTimes(1); });
  release();
  expect(await both).toEqual([`bytes:${index}`, `bytes:${index}`]);
  expect(f.fetch).toHaveBeenCalledTimes(1);
});
