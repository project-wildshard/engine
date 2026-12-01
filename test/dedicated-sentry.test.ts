// oxlint-disable-next-line import/no-nodejs-modules -- A loopback server stands in for Sentry's ingest.
import { createServer, type IncomingMessage, type Server } from 'node:http';
// oxlint-disable-next-line import/no-nodejs-modules -- As above.
import { once } from 'node:events';
// oxlint-disable-next-line import/no-nodejs-modules -- The send gate's ledger file, in a temporary folder.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- As above.
import { tmpdir } from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- As above.
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { ServerReports } from '../src/server/host/dedicated/serverReports';
import { FLUSH_MS, KIND_QUIET_MS, SENDS_PER_DAY, SENDS_PER_HOUR, fileSendGateStore, sendSentryTest, serverSendGate, serverSentry, serverSentryRelease }
  from '../src/server/host/dedicated/serverSentry';

// SENTRY-TRIAGE S8: the server's errors reach Sentry with the client's release name and the channel as environment, carry
// no request or host, and a Sentry that is away or slow never holds the server past FLUSH_MS.
interface Ingest { readonly dsn: string; readonly envelopes: string[]; readonly server: Server }
let open: Server[] = [];
afterEach(async () => { await Promise.all(open.map(async server => { server.closeAllConnections(); server.close(); await once(server, 'close'); })); open = []; });

async function ingest(answer: (request: IncomingMessage) => number | 'hang' = () => 200): Promise<Ingest> {
  const envelopes: string[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => { chunks.push(chunk); });
    request.on('end', () => {
      envelopes.push(Buffer.concat(chunks).toString('utf8'));
      const status = answer(request);
      if (status !== 'hang') response.writeHead(status).end('{}');
    });
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); open.push(server);
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  return { dsn: `http://publickey@127.0.0.1:${String(address.port)}/7`, envelopes, server };
}
const event = (envelope: string): Record<string, unknown> => JSON.parse(envelope.split('\n')[2] ?? '{}') as Record<string, unknown>;

test('no DSN, no Sentry: a blank env row is unset', () => {
  expect(serverSentry({ dsn: undefined, version: '0.1.7', build: 'b1', channel: 'staging' })).toBeUndefined();
  expect(serverSentry({ dsn: '  ', version: '0.1.7', build: 'b1', channel: 'staging' })).toBeUndefined();
  expect(serverSentryRelease('0.1.7')).toBe('wildshard@0.1.7');
  expect(serverSentryRelease(undefined)).toBeUndefined();
});

test('a server error lands with the release, the channel and the build, and nothing about the host or a player', async () => {
  const sentry = await ingest(), build = 'a'.repeat(40);
  const client = serverSentry({ dsn: sentry.dsn, version: '0.1.7', build, channel: 'staging' });
  const reports = new ServerReports({ build, channel: 'staging', telemetryUrl: undefined, errorsUrl: undefined, tag: undefined, log: () => {}, sentry: client });
  reports.error(new Error('the door fell over', { cause: new Error('a worker exited') }));
  await reports.settled();
  reports.dispose();
  expect(sentry.envelopes).toHaveLength(1);
  const sent = event(sentry.envelopes[0] ?? '');
  expect(sent).toMatchObject({ release: 'wildshard@0.1.7', environment: 'staging', dist: build, platform: 'node', tags: { system: 'server', fatal: true, build } });
  const values = (sent['exception'] as { values: { value: string }[] }).values.map(value => value.value);
  expect(values, 'the cause rides along').toEqual(['a worker exited', 'the door fell over']);
  for (const key of ['request', 'user', 'server_name', 'breadcrumbs']) expect(sent, key).not.toHaveProperty(key);
});

test('a Sentry that refuses or hangs costs a capture nothing and an ending process at most FLUSH_MS', async () => {
  const refusing = await ingest(() => 500);
  const refused = serverSentry({ dsn: refusing.dsn, version: '0.1.7', build: 'b1', channel: 'production' });
  expect(() => { refused?.capture('a string, not an Error', { system: 'server', fatal: true }); }).not.toThrow();
  await refused?.flush();
  expect(refusing.envelopes).toHaveLength(1);

  const hanging = await ingest(() => 'hang');
  const slow = serverSentry({ dsn: hanging.dsn, version: '0.1.7', build: 'b1', channel: 'production' });
  const started = performance.now();
  slow?.capture(new Error('nobody hears this'), { system: 'server', fatal: true });
  await slow?.flush();
  expect(performance.now() - started, 'one deadline for the whole flush').toBeLessThan(FLUSH_MS + 500);
}, 10_000);

test('a capture only queues: the SDK and the send run on a later turn, and a flood stops at SENDS_PER_HOUR (SZ3)', async () => {
  const sentry = await ingest();
  let sends = 0;
  const counted: typeof fetch = async (input, init) => { sends += 1; return fetch(input, init); };
  const client = serverSentry({ dsn: sentry.dsn, version: '0.1.7', build: 'b1', channel: 'staging', fetch: counted });
  for (let index = 0; index < 40; index += 1) client?.capture(new Error('flood'), { system: `s${'x'.repeat(index)}`, fatal: true });
  expect(sends, 'nothing ran in the caller\'s turn').toBe(0);
  await client?.flush();
  expect(sentry.envelopes).toHaveLength(SENDS_PER_HOUR);
});

test('SZ3: one event per kind an hour; ids and numbers fold into one kind', async () => {
  const sentry = await ingest();
  let clock = 0;
  const client = serverSentry({ dsn: sentry.dsn, version: '0.1.7', build: 'b1', channel: 'production', now: () => clock });
  for (let index = 0; index < 5; index += 1) client?.capture(new Error(`save contract failure: player ${String(index)}`), { system: 'save-contract', fatal: false });
  await client?.flush();
  expect(sentry.envelopes).toHaveLength(1);
  clock = KIND_QUIET_MS;
  client?.capture(new Error('save contract failure: player 9'), { system: 'save-contract', fatal: false });
  await client?.flush();
  expect(sentry.envelopes).toHaveLength(2);
});

// Meta QA 11-30 row 3: Sentry's free 5,000 errors a month went unread for a week; a crash loop under systemd's 2 s restart
// must not be one event a restart, and no process may send more than SENDS_PER_DAY.
test('a crash loop is one event an hour across restarts: the gate file outlives the process', async () => {
  const sentry = await ingest(), dir = mkdtempSync(join(tmpdir(), 'sentry-gate-')), gateFile = join(dir, 'sentry-gate.json');
  try {
    let clock = 1_000_000;
    for (let restart = 0; restart < 10; restart += 1) {
      const client = serverSentry({ dsn: sentry.dsn, version: '0.1.7', build: 'b1', channel: 'production', now: () => clock, gateFile });
      client?.capture(new Error('worker exited with code 1'), { system: 'server', fatal: true });
      await client?.flush();
      clock += 2_000 + restart;
    }
    expect(sentry.envelopes, 'ten restarts in 20 s send once').toHaveLength(1);
    clock += KIND_QUIET_MS;
    const later = serverSentry({ dsn: sentry.dsn, version: '0.1.7', build: 'b1', channel: 'production', now: () => clock, gateFile });
    later?.capture(new Error('worker exited with code 1'), { system: 'server', fatal: true });
    await later?.flush();
    expect(sentry.envelopes, 'the next hour sends again').toHaveLength(2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a process sends at most SENDS_PER_DAY a day, so the rooms and the cook stay under the free 5,000 a month', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sentry-gate-')), path = join(dir, 'sentry-gate.json');
  try {
    expect(3 * SENDS_PER_DAY * 31, 'staging rooms, production rooms and the cook in a 31-day month').toBeLessThan(5_000 / 2);
    // A new kind every minute for two days, through restarts: the gate reads the same file each time.
    const times: number[] = [];
    for (let minute = 0; minute < 2 * 24 * 60; minute += 1) {
      const at = minute * 60_000;
      if (serverSendGate(fileSendGateStore(path))(`server|kind ${String(minute)}`, at)) times.push(at);
    }
    for (const start of times) expect(times.filter(time => time >= start && time - start < 86_400_000).length).toBeLessThanOrEqual(SENDS_PER_DAY);
    expect(times.length, 'two days').toBe(2 * SENDS_PER_DAY);
    writeFileSync(path, 'not json');
    expect(serverSendGate(fileSendGateStore(path))('server|fresh', 0), 'a broken file never shuts the gate').toBe(true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a thrown plain object keeps its fields out of the event', async () => {
  const sentry = await ingest();
  const client = serverSentry({ dsn: sentry.dsn, version: '0.1.7', build: 'b1', channel: 'staging' });
  client?.capture({ user: { email: 'someone@example.com' }, request: { url: 'https://x' }, server_name: 'box' }, { system: 'server', fatal: true });
  await client?.flush();
  expect(sentry.envelopes).toHaveLength(1);
  expect(sentry.envelopes[0]).not.toContain('someone@example.com');
  expect(event(sentry.envelopes[0] ?? '')).not.toHaveProperty('extra');
});

test('the --sentry-test check sends one event on staging and refuses every other channel', async () => {
  const sentry = await ingest(), lines: Record<string, unknown>[] = [];
  const run = (env: Record<string, string | undefined>): Promise<number> => sendSentryTest({ env, build: 'b1', version: '0.1.7', log: line => { lines.push(line); } });
  expect(await run({ RELEASE_CHANNEL: 'production', SENTRY_DSN: sentry.dsn })).toBe(2);
  expect(await run({ SENTRY_DSN: sentry.dsn }), 'the unit default is production').toBe(2);
  expect(await run({ RELEASE_CHANNEL: 'staging', SENTRY_DSN: '' })).toBe(1);
  expect(sentry.envelopes).toHaveLength(0);
  expect(await run({ RELEASE_CHANNEL: 'staging', SENTRY_DSN: sentry.dsn })).toBe(0);
  expect(sentry.envelopes).toHaveLength(1);
  expect(event(sentry.envelopes[0] ?? '')).toMatchObject({ environment: 'staging', release: 'wildshard@0.1.7', tags: { system: 'sentry-test' } });
  expect(lines.at(-1)).toMatchObject({ at: 'sentry.test.sent', statuses: [200] });
});
