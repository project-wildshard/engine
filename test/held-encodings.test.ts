// @vitest-environment node
// Meta WASM-HOST H19: a re-cook of a held index writes that index's part encodings, whichever Brotli its host bundles.
// oxlint-disable-next-line import/no-nodejs-modules -- The test names bodies by sha256 as the cook does.
import {createHash} from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- The test builds a folder store and a part folder.
import {mkdtempSync, rmSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The test builds a folder store and a part folder.
import {join} from 'node:path';
// oxlint-disable-next-line import/no-nodejs-modules -- Another Brotli's encoding stands in as a lower quality.
import {brotliCompressSync, constants} from 'node:zlib';
import {afterAll, expect, test} from 'vitest';
import {keepHeldEncodings} from '../src/cook/game/heldEncodings';
import {folderStore, r2Store} from '../src/cook/game/packStore';
import {createPartEncoder} from '../src/cook/game/spawnParts';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const work = mkdtempSync(join(process.cwd(), 'tmp', 'held-encodings-'));
afterAll(() => { rmSync(work, {recursive: true, force: true}); });
const headers = {type: 'application/octet-stream', cache: 'public, max-age=31536000, immutable'};
const body = (seed: number): Uint8Array => Uint8Array.from({length: 200_000}, (_, at) => (at * seed) % 251 ^ (at >> 9));

test('a held part encoding is what the re-cook writes, and a tampered one is left out', async () => {
  const store = folderStore(join(work, 'store')), folder = join(work, 'parts');
  const held = body(7), tampered = body(11), heldHash = sha256(held), tamperedHash = sha256(tampered);
  // The held index's encodings came from another Brotli: a lower quality stands in, so they differ from this encoder's q11.
  const elsewhere = (bytes: Uint8Array): Uint8Array => brotliCompressSync(bytes, {params: {[constants.BROTLI_PARAM_QUALITY]: 5}});
  const heldWire = elsewhere(held), heldKey = `shards/z/common/${sha256(heldWire)}.pack.br`;
  await store.put(heldKey, heldWire, headers);
  const tamperedWire = elsewhere(tampered), tamperedKey = `shards/z/common/${sha256(tamperedWire)}.pack.br`;
  await store.put(tamperedKey, elsewhere(body(13)), headers);
  const manifest = new TextEncoder().encode(JSON.stringify({version: 1, parts: [
    {url: `/assets/spawn/parts/${heldHash.slice(0, 16)}.pack.br`, hash: heldHash},
    {url: `/assets/spawn/parts/${tamperedHash.slice(0, 16)}.pack.br`, hash: tamperedHash}]}));
  const manifestKey = `shards/z/common/${sha256(manifest)}.json`;
  await store.put(manifestKey, manifest, headers);
  const index = {objects: {'assets/spawn/z-whole-phone-0123456789abcdef.json': manifestKey,
    [`assets/spawn/parts/${heldHash.slice(0, 16)}.pack.br`]: heldKey, [`assets/spawn/parts/${tamperedHash.slice(0, 16)}.pack.br`]: tamperedKey}};

  expect(await keepHeldEncodings(store, index, folder)).toBe(1);
  expect(await keepHeldEncodings(store, index, folder)).toBe(0);
  const encoder = createPartEncoder(folder, 1);
  try {
    expect(sha256(await encoder.encode(held, heldHash))).toBe(sha256(heldWire));
    expect(encoder.stats().encoded).toBe(0);
    expect(sha256(await encoder.encode(tampered, tamperedHash))).not.toBe(sha256(tamperedWire));
    expect(encoder.stats().encoded).toBe(1);
  } finally { await encoder.close(); }
});

test('R2 answers a stored object as it was put, never decoded', async () => {
  const asked: URL[] = [];
  const store = r2Store({endpoint: 'https://r2.invalid', bucket: 'cooked', accessKeyId: 'key', secretAccessKey: 'secret',
    fetch: async (input: string | URL | Request) => { asked.push(new URL(input instanceof Request ? input.url : input)); return new Response(new Uint8Array([1, 2, 3])); }});
  expect(await store.get('shards/z/common/part.pack.br')).toEqual(new Uint8Array([1, 2, 3]));
  // fetch decodes a body served with `content-encoding: br`, so the read names none and gets the part's stored encoding.
  expect(asked[0]?.searchParams.get('response-content-encoding')).toBe('identity');
});
