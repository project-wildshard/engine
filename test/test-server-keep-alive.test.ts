import { readFileSync } from 'node:fs';
import { Agent, createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';
import { IDLE_KEEP_ALIVE_MS, keepIdleConnections } from '../src/scripts/parity/keep-alive.mjs';

// Meta FAST-ENGINE-RELEASE FER15: nightly 46504160501's WebKit Nine Dragon head failed on "The network connection was lost"
// for a part from the local pack server. Node closes an idle keep-alive connection after 5 s; WebKit reuses one for longer,
// and a request sent as the server closes it fails. A local server a browser test reads keeps idle connections open.

test('a kept server still answers on a connection idle past Node\'s default (5 s, plus its 1 s buffer)', async () => {
  const server = keepIdleConnections(createServer((_request, response) => { response.end('ok'); }));
  expect(server.keepAliveTimeout).toBe(IDLE_KEEP_ALIVE_MS);
  expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout);
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const get = (): Promise<boolean> => new Promise((resolve, reject) => {
    const sent = request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, agent }, response => {
      response.resume(); response.on('end', () => { resolve(sent.reusedSocket); });
    });
    sent.on('error', reject); sent.end();
  });
  try {
    expect(await get()).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 7_000));
    expect(await get()).toBe(true);
  } finally {
    agent.destroy();
    await new Promise(resolve => { server.close(resolve); });
  }
}, 20_000);

test('the nightly\'s pack server and the preview server keep idle connections', () => {
  for (const file of ['src/scripts/nightly-heads.ts', 'src/scripts/preview-server.mjs']) {
    expect(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), file).toMatch(/keepIdleConnections\(createServer\(/u);
  }
});
