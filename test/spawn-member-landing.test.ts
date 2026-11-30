// @vitest-environment happy-dom
// PLAY-IN-30S TP18: a part member's sha256 check and keep run off the page thread when a worker takes them (`ports.land`):
// the download trusts the worker's verdict, keeps nothing itself for a member the worker kept, fails on a mismatch, and
// lands the member itself when no worker answers.
import {afterEach, expect, test, vi} from 'vitest';
import {downloadSpawnManifest, memberLander, releaseSpawnMembers, type MemberLanding, type MemberRow} from '../src/client/game/boot/spawnDownload';

const hash = 'c'.repeat(64), base = 'https://example.test/';
const bin = {url: `/shardfiles/example/blobs/bin/${'a'.repeat(64)}.bin`, bytes: 4, hash: '27ecd0a598e76f8a2fd264d427df0a119903e8eae384e478902541756f089dd1'};
const glb = {url: `/shardfiles/example/blobs/glb/${'b'.repeat(64)}.glb`, bytes: 5, hash: '7dfd2b6c5b422920757984cf2cbce642dca9a05207c57af24ad995b2d90fb4e9'};
const part = {url: `/assets/spawn/parts/${hash.slice(0, 16)}.pack.br`, bytes: 21, hash, members: [[0, 0], [1, 16]]};
const partBytes: Uint8Array<ArrayBuffer> = Uint8Array.from({length: 21}, (_, at) => at < 4 ? 1 : at >= 16 ? 2 : 0);
const manifest = {version: 1, shard: 'example', tier: 'phone', flow: 'grid', files: [bin, glb], totalBytes: 9, parts: [part]};
const text = JSON.stringify(manifest), address = {url: '/assets/spawn/example-1234567890abcdef.json', bytes: text.length, totalBytes: 9, files: 2};
afterEach(() => {releaseSpawnMembers(); vi.restoreAllMocks();});

const run = (land: (row: MemberRow, member: Uint8Array<ArrayBuffer>) => Promise<MemberLanding | undefined>) => {
  const kept: string[] = [], landed: {row: MemberRow; bytes: number[]}[] = [];
  const download = downloadSpawnManifest(address, {packs: true, cached: () => Promise.resolve(undefined),
    keep: async url => {kept.push(new URL(url, base).pathname);},
    land: (row, member) => {landed.push({row, bytes: [...member]}); return land(row, member);},
    fetch: url => { const path = new URL(url).pathname; return Promise.resolve(new Response(path === address.url ? text : partBytes)); }}, base);
  return {download, kept, landed};
};

test('a member the worker checked and kept is read and counted with no page-thread keep', async () => {
  const {download, kept, landed} = run(() => Promise.resolve({match: true, kept: true}));
  await download.ready;
  expect(landed.map(({row, bytes}) => [new URL(row.url, base).pathname, row.hash, row.type, row.keep, bytes])).toEqual([
    [bin.url, bin.hash, 'application/octet-stream', true, [1, 1, 1, 1]], [glb.url, glb.hash, 'model/gltf-binary', true, [2, 2, 2, 2, 2]]]);
  expect(kept).toEqual([]);
  expect(download.snapshot()).toMatchObject({complete: true, completedBytes: 9, filesDone: 2, error: null});
});

test('a member the worker found different fails the read, as a page-thread check does', async () => {
  const {download} = run(row => Promise.resolve({match: new URL(row.url, base).pathname !== glb.url, kept: false}));
  await download.ready.catch(() => undefined);
  expect(download.snapshot()).toMatchObject({complete: false, error: `Spawn part member differs: ${part.url}`});
});

test('with no worker to answer, the page checks and keeps each member itself', async () => {
  const {download, kept} = run(() => Promise.resolve(undefined));
  await download.ready;
  expect(kept).toEqual([bin.url, glb.url]);
  expect(download.snapshot()).toMatchObject({complete: true, completedBytes: 9, filesDone: 2, error: null});
});

test('a full disk in the worker is the card\'s storage-full wait, and later members are not offered for keeping', async () => {
  const {download, landed} = run(() => Promise.resolve({match: true, kept: false, failure: 'QuotaExceededError', quota: true}));
  await download.ready;
  expect(landed.map(({row}) => row.keep)).toEqual([true, false]);
  expect(download.snapshot()).toMatchObject({complete: true, filesDone: 2, error: null});
});

test('the lander transfers a copy of each member to one worker, and lands nothing once that worker fails', async () => {
  const posted: {message: Record<string, unknown>; transfer: Transferable[]}[] = [];
  const fake = {onmessage: null as ((event: MessageEvent) => void) | null, onerror: null as ((event: ErrorEvent) => void) | null,
    postMessage(message: Record<string, unknown>, transfer: Transferable[]) { posted.push({message, transfer}); },
    terminate: vi.fn()};
  const start = vi.fn(() => fake as unknown as Worker), land = memberLander('spawn-cache', start);
  const part = Uint8Array.from([9, 1, 1, 1, 1, 9]), member = part.subarray(1, 5);
  const answer = land({url: bin.url, hash: bin.hash, type: 'application/octet-stream', keep: true}, member);
  const [{message, transfer}] = posted as [typeof posted[number]];
  expect(message).toMatchObject({id: 0, url: new URL(bin.url, document.baseURI).href, hash: bin.hash, cache: 'spawn-cache', keep: true});
  const sent = message['bytes'] as Uint8Array;
  expect([...sent]).toEqual([1, 1, 1, 1]);
  expect(transfer).toEqual([sent.buffer]); expect(sent.buffer).not.toBe(part.buffer);
  fake.onmessage?.({data: {id: 0, match: true, kept: true}} as MessageEvent);
  await expect(answer).resolves.toEqual({match: true, kept: true});
  const pending = land({url: glb.url, hash: glb.hash, type: 'model/gltf-binary', keep: true}, Uint8Array.from([2]));
  fake.onerror?.({preventDefault() {}} as ErrorEvent);
  await expect(pending).resolves.toBeUndefined();
  await expect(land({url: glb.url, hash: glb.hash, type: 'model/gltf-binary', keep: true}, Uint8Array.from([2]))).resolves.toBeUndefined();
  expect(start).toHaveBeenCalledTimes(1); expect(fake.terminate).toHaveBeenCalled();
});
