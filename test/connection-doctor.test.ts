// oxlint-disable-next-line import/no-nodejs-modules -- It signs as the promoter does and serves the page's origin.
import { generateKeyPairSync, sign } from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- the page's origin and the cooked origin, as real HTTP
import { createServer, type Server } from 'node:http';
// oxlint-disable-next-line import/no-nodejs-modules -- the origin's port, as roomBench reads its own
import { createServer as createTcpServer, type AddressInfo, type Server as TcpServer } from 'node:net';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import { doctorReport, healthIsPrivate, healthUrl, runDoctor, type DoctorConfig, type DoctorRow } from '../src/client/host/online/doctor';
import { COOKED_ORIGIN, cookedIndexKey, cookedShardPrefix } from '../src/shared/game/shardfile/cookedPackPaths';
import { roomBench, type RoomBench } from './fixtures/dedicated/roomBench';

// E7.5 prep: the Connection doctor against a real door on a real socket, and a real origin for the page, the release file and the packs.
// RETIRE-PACKS-BUCKET RP4 (J555): the packs are the cooked store's (PV25): the build's road book and a room's versioned index and part,
// read at COOKED_ORIGIN, which this origin plays; a release with no cook names nothing a room can read.
const SHARD = 'driftwood-isle', PART = '/assets/spawn/server/0123456789abcdef.pack.br';
const REF = { slug: SHARD, shardVersion: '1.2.3', cookVersion: '1.17.0', cookHash: 'a'.repeat(64) };
const INDEX = `/${cookedIndexKey(REF)}`, SHARD_PART = `/${cookedShardPrefix(REF)}common/${PART.slice(1)}`;
let bench: RoomBench | undefined, origin: Server | undefined, dead: TcpServer | undefined;
const owner = new Scope('doctor test'), realFetch = globalThis.fetch;
/** The page origin also answers for the cooked origin: every COOKED_ORIGIN read goes to it, and anything else on our hosts is refused. */
let cookedAt: string | undefined;
beforeEach(() => {
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(COOKED_ORIGIN) && cookedAt !== undefined) return realFetch(`${cookedAt}/${url.slice(COOKED_ORIGIN.length)}`, init);
    if (url.startsWith('https://packs.')) throw new Error(`Unexpected packs read ${url}`);
    return realFetch(input, init);
  };
});
afterEach(async () => {
  globalThis.fetch = realFetch; cookedAt = undefined;
  await bench?.close(); bench = undefined;
  const door = dead; dead = undefined;
  if (door !== undefined) await new Promise(resolve => { door.close(resolve); });
  const served = origin; origin = undefined;
  if (served !== undefined) { served.closeAllConnections(); await new Promise(resolve => { served.close(resolve); }); }
});

const key = generateKeyPairSync('ed25519'), otherKey = generateKeyPairSync('ed25519');
const publicHex = (pair: typeof key): string => pair.publicKey.export({ type: 'spki', format: 'der' }).toString('hex');
const signed = (body: unknown, by = key): string => { const text = JSON.stringify(body); return JSON.stringify({ body: text, signature: sign(null, Buffer.from(text), by.privateKey).toString('hex') }); };

/** A door that is down: it holds its port and drops every connection, so no other test's server can take the port
 * between a closed bench and the doctor's read (main red 45112581386 read 'pass' off a recycled port). */
async function deadDoor(): Promise<string> {
  const door = createTcpServer(socket => { socket.destroy(); });
  await new Promise<void>(resolve => { door.listen(0, '127.0.0.1', resolve); });
  dead = door;
  return `ws://127.0.0.1:${String((door.address() as AddressInfo).port)}/`;
}

/** The page's origin, which also plays the cooked origin: version.json, the release file, the road book and its part, and the room's
 *  versioned index and its server part. */
async function serveOrigin(release: string, missingPart = false): Promise<string> {
  origin = createServer((request, response) => {
    const path = (request.url ?? '').split('?')[0] ?? '';
    const road = { url: PART, bytes: 1, hash: 'b'.repeat(64), wireBytes: 1, files: [['grid', 0, 1]] };
    const body = path === '/version.json' ? JSON.stringify({ build: 'bench', saveEpoch: 1 }) : path === '/release.json' ? release
      : path === '/assets/spawn/server-bench.json' ? JSON.stringify({ book: 'server', build: 'bench', shards: {}, grid: road })
      : path === INDEX ? JSON.stringify({ ...REF, hash: 'c'.repeat(64), objects: { [PART.slice(1)]: SHARD_PART.slice(1) } })
      : path === PART || (path === SHARD_PART && !missingPart) ? 'part' : null;
    // `busy`'s book answers 503: a passing fault, not an unpublished build.
    response.writeHead(path === '/assets/spawn/server-busy.json' ? 503 : body === null ? 404 : 200, { 'content-type': 'application/json' }).end(body ?? '');
  });
  await new Promise<void>(resolve => { origin?.listen(0, '127.0.0.1', resolve); });
  cookedAt = `http://127.0.0.1:${String((origin.address() as AddressInfo).port)}`;
  return cookedAt;
}
/** The door's `/health`, as `src/server/host/dedicated/main.ts` answers it. */
const answerHealth = (room: RoomBench): void => {
  room.server.on('request', (_request, response) => { response.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }).end(JSON.stringify({ ...room.world.health(), serial: 1, uptime: 60, now: Date.now() })); });
};
const releaseFor = (socket: string, build = 'bench'): object => ({ channel: 'production', serial: 1, engineBuild: build, saveEpoch: 1,
  shards: [{ slug: SHARD, revision: 1, shardVersion: REF.shardVersion }], cook: { version: REF.cookVersion, hash: REF.cookHash }, socket });
const run = async (config: DoctorConfig): Promise<Record<string, DoctorRow>> => Object.fromEntries((await runDoctor(config, owner, () => undefined)).map(row => [row.id, row]));
const config = (page: string, extra: Partial<DoctorConfig> = {}): DoctorConfig => ({ build: 'bench', origin: page, world: { release: `${page}/release.json`, key: publicHex(key) }, cell: SHARD, limitMs: 3000, ...extra });

test('a healthy world passes every link and the doctor takes no seat', { timeout: 30_000 }, async () => {
  bench = await roomBench(); answerHealth(bench);
  const page = await serveOrigin(signed(releaseFor(bench.url)));
  const rows = await run(config(page));
  for (const id of ['page', 'release', 'packs', 'server', 'join', 'latency']) expect(rows[id]?.state, `${id}: ${rows[id]?.value ?? ''} ${rows[id]?.hint ?? ''}`).toBe('pass');
  expect(rows['join']?.value).toContain(`accepted · ${SHARD}`);
  expect(rows['latency']?.value).toMatch(/^\d+(?:\.\d)? ms \(min \d+(?:\.\d)?\) · clock [+−]\d+\.\d s$/u);
  expect(bench.world.health().players, 'no body seated: the doctor never says ready').toBe(0);
  const report = doctorReport(Object.values(rows), config(page));
  expect(report).toContain('Wildshard connection doctor');
  expect(report).toContain('  5. join · pass');
});

test('RL10, RP4: the doctor reads the release from its origin and the packs from the cooked origin, never the packs bucket', { timeout: 30_000 }, async () => {
  bench = await roomBench(); answerHealth(bench);
  const page = await serveOrigin(signed(releaseFor(bench.url)));
  const release = 'https://releases.wildshard.io/production.json';
  const read = globalThis.fetch, calls: string[] = [];
  globalThis.fetch = (input, init) => {
    const url = String(input);
    if (url === release) { calls.push(`GET ${url}`); return read(`${page}/release.json`, init); }
    if (url.startsWith(COOKED_ORIGIN)) calls.push(`${init?.method ?? 'GET'} ${url}`);
    else if (new URL(url).hostname.endsWith('.wildshard.io')) throw new Error(`Unexpected test request to ${url}`);
    return read(input, init);
  };
  try {
    const rows = await run(config(page, { world: { release, key: publicHex(key) } }));
    expect(rows['release']?.state).toBe('pass');
    expect(rows['packs']?.state, rows['packs']?.value).toBe('pass');
    expect(calls.sort()).toEqual([`GET ${release}`, `GET ${COOKED_ORIGIN}assets/spawn/server-bench.json`, `GET ${COOKED_ORIGIN}${INDEX.slice(1)}`,
      `HEAD ${COOKED_ORIGIN}${PART.slice(1)}`, `HEAD ${COOKED_ORIGIN}${SHARD_PART.slice(1)}`].sort());
  } finally { globalThis.fetch = read; }
});

test('RP4: a release with no cook fails the packs check: no room can read it', { timeout: 30_000 }, async () => {
  bench = await roomBench(); answerHealth(bench);
  const { cook: _cook, ...old } = releaseFor(bench.url) as { cook: unknown };
  const rows = await run(config(await serveOrigin(signed(old))));
  expect(rows['packs']).toMatchObject({ state: 'fail', value: 'the release names no cook' });
});

test('PV25: the doctor checks the versioned shard and road on the cooked host', { timeout: 30_000 }, async () => {
  bench = await roomBench(); answerHealth(bench);
  const ref = {slug:SHARD,shardVersion:'1.2.3',cookVersion:'1.17.0',cookHash:'a'.repeat(64)};
  const page = await serveOrigin(signed({...releaseFor(bench.url),channel:'staging',
    shards:[{slug:SHARD,revision:1,shardVersion:ref.shardVersion}],cook:{version:ref.cookVersion,hash:ref.cookHash}}));
  const book = new URL('assets/spawn/server-bench.json',COOKED_ORIGIN).href, index = new URL(cookedIndexKey(ref),COOKED_ORIGIN).href;
  const part = PART.slice(1), shardPart = `${cookedShardPrefix(ref)}common/${part}`;
  const road = {url:PART, bytes:1, hash:'b'.repeat(64), wireBytes:1, files:[['grid',0,1]]};
  const read = globalThis.fetch, calls: string[] = [];
  globalThis.fetch = (input, init) => {
    const url = String(input);
    if (url === book || url === index || url.startsWith(COOKED_ORIGIN)) {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url === book) return Promise.resolve(Response.json({book:'server',build:'bench',shards:{},grid:road}));
      if (url === index) return Promise.resolve(Response.json({...ref,hash:'c'.repeat(64),objects:{[part]:shardPart}}));
      return Promise.resolve(new Response(null,{status:init?.method === 'HEAD' ? 200 : 405}));
    }
    if (url.startsWith('https://packs.') || url === `${page}/assets/spawn/server-bench.json`) throw new Error('Unexpected legacy pack read');
    return read(input, init);
  };
  try {
    const rows = await run(config(page));
    expect(rows['packs']?.state, rows['packs']?.value).toBe('pass');
    expect(calls.sort()).toEqual([`GET ${book}`,`GET ${index}`,`HEAD ${new URL(part,COOKED_ORIGIN).href}`,`HEAD ${new URL(shardPart,COOKED_ORIGIN).href}`].sort());
  } finally { globalThis.fetch = read; }
});

test('a release file signed by another key fails on its signature and the rest wait for it', { timeout: 30_000 }, async () => {
  bench = await roomBench();
  const rows = await run(config(await serveOrigin(signed(releaseFor(bench.url), otherKey))));
  expect(rows['page']?.state).toBe('pass');
  expect(rows['release']).toMatchObject({ state: 'fail', value: 'bad signature' });
  expect(rows['release']?.hint).toContain('pinned key');
  for (const id of ['packs', 'server', 'join']) expect(rows[id]?.state).toBe('skip');
});

test('a server that is down fails health and the socket, with the tunnel hint', { timeout: 30_000 }, async () => {
  const socket = await deadDoor();
  const rows = await run(config(await serveOrigin(signed(releaseFor(socket)))));
  expect(rows['release']?.state).toBe('pass');
  expect(rows['server']?.state).toBe('fail');
  expect(rows['server']?.hint).toMatch(/^Server unreachable: [^ ]+ is down/u);
  expect(rows['join']?.state).toBe('fail');
  expect(rows['latency']?.state).toBe('skip');
});

test('PZ12: on an isolated page a refused health read is private, not down', { timeout: 30_000 }, async () => {
  const socket = await deadDoor();
  // set directly: unstubbing every global would take the setup's localStorage with it
  Object.defineProperty(globalThis, 'crossOriginIsolated', { value: true, configurable: true });
  try {
    const rows = await run(config(await serveOrigin(signed(releaseFor(socket)))));
    expect(rows['server']?.state).toBe('warn');
    expect(rows['server']?.hint).toMatch(/cross-origin isolated/u);
  } finally { Reflect.deleteProperty(globalThis, 'crossOriginIsolated'); }
});

test('the door says why it refuses a full world; another build of this wire joins', { timeout: 30_000 }, async () => {
  bench = await roomBench({ seats: 0 }); answerHealth(bench);
  const page = await serveOrigin(signed(releaseFor(bench.url)));
  expect((await run(config(page)))['join']).toMatchObject({ state: 'fail', value: 'World is full' });
  const stale = await run(config(page, { build: 'an-old-build' }));
  expect(stale['release']?.state, 'the world names another build').toBe('warn');
  // WR5 (5.5): the door no longer refuses another build: this page meets the full world, as the right build does.
  expect(stale['join']).toMatchObject({ state: 'fail', value: 'World is full' });
});

test('a missing pack part and a missing book are the cooked origin, not the server', { timeout: 30_000 }, async () => {
  bench = await roomBench(); answerHealth(bench);
  const rows = await run(config(await serveOrigin(signed(releaseFor(bench.url)), true)));
  expect(rows['packs']).toMatchObject({ state: 'fail', value: `${SHARD_PART.slice(1)} · HTTP 404` });
  expect(rows['join']?.state).toBe('pass');
});

test('a release ahead of its packs: the server is stuck, not moving, and join names the build the server runs', { timeout: 30_000 }, async () => {
  bench = await roomBench(); answerHealth(bench);
  // The release names `next`, whose server book was never published; the page and the server are both still `bench`.
  const rows = await run(config(await serveOrigin(signed(releaseFor(bench.url, 'next')))));
  expect(rows['page']?.state).toBe('pass');
  expect(rows['release']?.state).toBe('warn');
  expect(rows['packs']).toMatchObject({ state: 'fail', value: 'assets/spawn/server-next.json · HTTP 404' });
  expect(rows['server']).toMatchObject({ state: 'warn', value: 'build bench · 0 playing · release next' });
  expect(rows['server']?.hint).toContain('Stuck');
  expect(rows['server']?.hint).not.toContain('moves by itself');
  expect(rows['join']).toMatchObject({ state: 'pass' });
  expect(rows['join']?.value).toContain('build bench');
  expect(rows['join']?.value).not.toContain('next');
});

test('a book the origin fails to serve is not called unpublished, and the server is not called stuck', { timeout: 30_000 }, async () => {
  bench = await roomBench(); answerHealth(bench);
  const rows = await run(config(await serveOrigin(signed(releaseFor(bench.url, 'busy')))));
  expect(rows['packs']).toMatchObject({ state: 'fail', value: 'assets/spawn/server-busy.json · HTTP 503' });
  expect(rows['packs']?.hint).toContain('Run the check again');
  expect(rows['server']?.hint).not.toContain('Stuck');
});

test('the health address sits beside the socket', () => {
  expect(healthUrl('wss://wildshard.tailb41b20.ts.net')).toBe('https://wildshard.tailb41b20.ts.net/health');
  expect(healthUrl('wss://wildshard.tailb41b20.ts.net:8443/')).toBe('https://wildshard.tailb41b20.ts.net:8443/health');
  expect(healthUrl('ws://127.0.0.1:18797/')).toBe('http://127.0.0.1:18797/health');
});

test('STAGING-BUGBASH SB20: the hosted rooms address beside the page keeps /health private, so the doctor never reads it with CORS', () => {
  // D7: rooms-staging.wildshard.io answers /health 404 with no CORS; reading it logged a CORS error and a 404 on every run
  expect(healthIsPrivate('wss://rooms-staging.wildshard.io', 'https://staging.wildshard.io')).toBe(true);
  expect(healthIsPrivate('wss://rooms.wildshard.io/', 'https://wildshard.io')).toBe(true);
  // a tailnet door and a local door answer /health with CORS, and the doctor reads their build and players
  expect(healthIsPrivate('wss://wildshard.tailb41b20.ts.net', 'https://staging.wildshard.io')).toBe(false);
  expect(healthIsPrivate('ws://127.0.0.1:18797/', 'http://127.0.0.1:4173')).toBe(false);
  expect(healthIsPrivate('wss://wildshard.tailb41b20.ts.net', 'https://page.tailb41b20.ts.net')).toBe(false);
});
