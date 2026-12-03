// @vitest-environment node
// Nightly run 46810273745 (cook-cache): the warm production cook touched every kept spawn part on a hit (FER2b, 3f3fe66ad),
// so `src/scripts/cook-cache-hosted.proof.mjs` saw each cached timestamp move. A hit now refreshes a kept file's timestamp
// only once it is a day old: a warm cook leaves the cache as it was, and the MacBook's 14-day prune still keeps what cooks
// read. Made-up bodies in an owned ./tmp folder only.
// oxlint-disable-next-line import/no-nodejs-modules -- The test owns its cache folders.
import {mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {join, resolve} from 'node:path';
// oxlint-disable-next-line import/no-nodejs-modules -- Part hashes.
import {createHash} from 'node:crypto';
import {afterAll, expect, test} from 'vitest';
import {KEPT_TOUCH_AFTER_MS, markKeptInUse, readKeptKtx2} from '../src/cook/game/encodeCache';
import {createPartEncoder} from '../src/cook/game/spawnParts';
import {COOK_CACHE_DAYS, pruneCookCache} from '../src/scripts/cook-prefill.mjs';

mkdirSync(resolve('tmp'), {recursive: true});
const scratch = mkdtempSync(resolve('tmp', 'cook-kept-touch-'));
afterAll(() => { rmSync(scratch, {recursive: true, force: true}); });

const identity = (file: string): {ino: string; mtimeNs: string} => {
  const stat = statSync(file, {bigint: true});
  return {ino: String(stat.ino), mtimeNs: String(stat.mtimeNs)};
};
const age = (file: string, ms: number): void => { const at = (Date.now() - ms) / 1000; utimesSync(file, at, at); };

test('a warm part encode leaves its kept file exactly as the cold one wrote it; a day-old one is marked in use', {timeout: 30_000}, async () => {
  const cache = join(scratch, 'parts'), body = Uint8Array.from({length: 200_000}, (_, at) => (at * 31) % 251);
  const hash = createHash('sha256').update(body).digest('hex'), kept = join(cache, `${hash}.br`);
  const cold = createPartEncoder(cache, 1);
  try { await cold.encode(body, hash); } finally { await cold.close(); }
  const written = identity(kept);
  const warm = createPartEncoder(cache, 1);
  try {
    await warm.encode(body, hash);
    expect(warm.stats().encoded).toBe(0);
    expect(identity(kept)).toEqual(written);
    age(kept, KEPT_TOUCH_AFTER_MS + 60_000);
    await warm.encode(body, hash);
    expect(Date.now() - statSync(kept).mtimeMs).toBeLessThan(60_000);
  } finally { await warm.close(); }
  expect(readdirSync(cache)).toEqual([`${hash}.br`]);
});

test('a kept texture encode hit follows the same rule', () => {
  const folder = join(scratch, 'encodes'), file = join(folder, 'whole.ktx2');
  mkdirSync(folder, {recursive: true});
  // A whole KTX2: its identifier, one level at 104 of 4 bytes.
  const bytes = new Uint8Array(108), view = new DataView(bytes.buffer);
  bytes.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  view.setUint32(40, 1, true); view.setBigUint64(80, 104n, true); view.setBigUint64(88, 4n, true);
  writeFileSync(file, bytes);
  const written = identity(file);
  expect(readKeptKtx2(file)).toEqual(bytes);
  expect(identity(file)).toEqual(written);
  age(file, KEPT_TOUCH_AFTER_MS + 60_000);
  expect(readKeptKtx2(file)).toEqual(bytes);
  expect(Date.now() - statSync(file).mtimeMs).toBeLessThan(60_000);
});

test('a file a cook keeps reading never reaches the prune; a missing one is no error', () => {
  const folder = join(scratch, 'prune'), file = join(folder, 'read.br'), day = 86_400_000;
  mkdirSync(folder, {recursive: true}); writeFileSync(file, 'kept');
  // Read once a day for longer than the prune's age: each read past a day old refreshes it.
  let now = Date.now();
  for (let read = 0; read < COOK_CACHE_DAYS + 5; read++) {
    now += day; markKeptInUse(file, now);
    expect(pruneCookCache(folder, now)).toBe(0);
  }
  expect(() => { markKeptInUse(join(folder, 'missing.br')); }).not.toThrow();
});
