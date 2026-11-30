import sharp from 'sharp';
import {beforeAll, expect, it} from 'vitest';
import {blobKtx2} from '../src/cook/game/blobKtx2';
import {desktopKtx2} from '../src/cook/game/cookedKtx2';
import {loadBasisuImageKtx2, type ImageKtx2Encode} from '../src/cook/game/imageKtx2Wasm';
import {isKtx2, ktx2Info, readGlb, writeGlb, type Gltf} from '../src/cook/game/tierTextures';
import {cookedKtx2TableOf} from '../src/shared/game/shardfile/cookedKtx2Table';

// Meta ZONE-SIZE-LIMITS D2 (Jake, 2026-11-29: "Yes, use ETC1S" on a board of 1:1 Pine crops; meta ZONE-SIZE-LIMITS ZL17): the desktop downloads
// ETC1S, about a fifth of UASTC's bytes, at the size it reads; the phone row keeps the UASTC file its ASTC 6x6 copy is cooked
// from, since a phone trim leaves an ETC1S file whole. GLB images get the same split.

const BASIS_LZ = 1, ZSTD = 2;
// The fixture is a 256 image and the halving floor 128 (`desktopKtx2`'s floor argument, as desktop-half-textures uses), so
// the same halve-then-ETC1S path runs as a 2048 texture at the real 1024 floor. A 2048 fixture took 262 s on CI, past
// J193's 60 s file budget (engine main run 46356878111): basisu's wasm encodes 2048 UASTC with mips five times here.
const SIZE = 256, HALF = SIZE / 2;
let encode: ImageKtx2Encode, noise: Uint8Array, odd: Uint8Array;
const pageTable = (): Uint8Array => new TextEncoder().encode(JSON.stringify({version: 1, slug: 'z', native: {ktx2: {$call: 'pageModeKtx2', args: [{shard: {phone: {}, desktop: {}}, grid: {phone: {}, desktop: {}}}]}}}));

beforeAll(async () => {
  encode = await loadBasisuImageKtx2();
  const size = SIZE, raw = Buffer.alloc(size * size * 3);
  let seed = 7;
  for (let at = 0; at < raw.length; at++) { seed = (seed * 1103515245 + 12345) >>> 0; raw[at] = ((at / 3 / size) % 256 + (seed >>> 26)) & 255; }
  noise = new Uint8Array(await sharp(raw, {raw: {width: size, height: size, channels: 3}}).png().toBuffer());
  odd = new Uint8Array(await sharp(Buffer.alloc(64 * 64 * 3, 50), {raw: {width: 64, height: 64, channels: 3}}).png().toBuffer());
}, 60_000);

it('lists an ETC1S file for the desktop and the UASTC file for the phone, the same size, a fraction of the bytes', () => {
  const url = '/assets/z/models/wall.png';
  const cooked = desktopKtx2(pageTable(), [{url, read: () => noise}], encode, HALF);
  const table = cookedKtx2TableOf(JSON.parse(new TextDecoder().decode(cooked?.discovery)));
  const made = new Map(cooked?.files.map(file => [file.url, file.bytes]));
  const desktop = made.get(table.desktop[url] ?? '') ?? new Uint8Array(), phone = made.get(table.phone[url] ?? '') ?? new Uint8Array();
  expect(isKtx2(desktop) && isKtx2(phone)).toBe(true);
  // Halved on the desktop (ZL15): both read the level below the source.
  expect(ktx2Info(desktop)).toMatchObject({width: HALF, height: HALF, scheme: BASIS_LZ});
  expect(ktx2Info(phone)).toMatchObject({width: HALF, height: HALF, scheme: ZSTD, vkFormat: 0});
  // Noise is ETC1S's worst case; on Pine's textures it was a fifth (ZL17's board).
  expect(desktop.length).toBeLessThan(phone.length);
}, 60_000);

it('keeps UASTC on the desktop with the lighter format off', () => {
  const url = '/assets/z/models/wall.png';
  const cooked = desktopKtx2(pageTable(), [{url, read: () => noise}], encode, HALF, false);
  const table = cookedKtx2TableOf(JSON.parse(new TextDecoder().decode(cooked?.discovery)));
  expect(table.phone[url]).toBe(table.desktop[url]);
  const made = new Map(cooked?.files.map(file => [file.url, file.bytes]));
  expect(ktx2Info(made.get(table.desktop[url] ?? '') ?? new Uint8Array()).scheme).toBe(ZSTD);
}, 60_000);

it('gives the desktop GLB ETC1S images and the phone GLB UASTC ones', () => {
  const positions = new Uint8Array(36).map((_, at) => at + 1), at1 = 48;
  const bin = new Uint8Array(at1 + noise.length);
  bin.set(positions, 0); bin.set(noise, at1);
  const json: Gltf = {
    buffers: [{byteLength: bin.length}],
    bufferViews: [{buffer: 0, byteOffset: 0, byteLength: 36}, {buffer: 0, byteOffset: at1, byteLength: noise.length}],
    accessors: [{bufferView: 0}], images: [{bufferView: 1, mimeType: 'image/png'}], textures: [{source: 0}],
    materials: [{pbrMetallicRoughness: {baseColorTexture: {index: 0}}}],
  };
  const url = '/assets/z/models/hut.glb';
  const cooked = desktopKtx2(pageTable(), [{url, read: () => writeGlb(json, bin)}], encode, HALF);
  const table = cookedKtx2TableOf(JSON.parse(new TextDecoder().decode(cooked?.discovery)));
  const made = new Map(cooked?.files.map(file => [file.url, file.bytes]));
  const image = (target: string | undefined): Uint8Array => {
    const glb = readGlb(made.get(target ?? '') ?? new Uint8Array()), view = glb?.json.bufferViews?.[glb.json.images?.[0]?.bufferView ?? -1];
    return glb?.bin.subarray(view?.byteOffset ?? 0, (view?.byteOffset ?? 0) + (view?.byteLength ?? 0)) ?? new Uint8Array();
  };
  expect(ktx2Info(image(table.desktop[url]))).toMatchObject({width: HALF, scheme: BASIS_LZ});
  expect(ktx2Info(image(table.phone[url]))).toMatchObject({width: HALF, scheme: ZSTD});
}, 60_000);

it('gives a material blob a desktop ETC1S file, halved, and a splat layer one at full size', () => {
  const map = `/shardfiles/z/blobs/image/${'1'.repeat(64)}.png`, layer = `/shardfiles/z/blobs/image/${'2'.repeat(64)}.png`;
  const cooked = blobKtx2(pageTable(), 'z', [
    {hash: '1'.repeat(64), url: map, bytes: noise, use: {role: 'srgb', layer: false}},
    {hash: '2'.repeat(64), url: layer, bytes: noise, use: {role: 'srgb', layer: true}},
  ], encode, HALF);
  const table = cookedKtx2TableOf(JSON.parse(new TextDecoder().decode(cooked?.discovery)));
  const desktop = cooked?.desktopFiles.get('1'.repeat(64)), phone = cooked?.files.get('1'.repeat(64));
  expect(table.desktop[map]).toBe(desktop?.url);
  expect(table.phone[map]).toBe(phone?.url);
  expect(ktx2Info(desktop?.bytes ?? new Uint8Array())).toMatchObject({width: HALF, scheme: BASIS_LZ});
  expect(ktx2Info(phone?.bytes ?? new Uint8Array())).toMatchObject({width: SIZE, scheme: ZSTD});
  // ZL22: every layer has an ETC1S file, so the array reads them all at the size the phone's UASTC master has
  const layerDesktop = cooked?.desktopFiles.get('2'.repeat(64));
  expect(table.desktop[`${layer}#layer`]).toBe(layerDesktop?.url);
  expect(table.phone[`${layer}#layer`]).toBe(cooked?.files.get('2'.repeat(64))?.url);
  expect(ktx2Info(layerDesktop?.bytes ?? new Uint8Array())).toMatchObject({width: SIZE, scheme: BASIS_LZ});
}, 60_000);

it('keeps every splat layer UASTC when one has no ETC1S file, so an array never mixes formats', () => {
  const layer = (n: string): string => `/shardfiles/z/blobs/image/${n.repeat(64)}.png`;
  const refuseOne: ImageKtx2Encode = (image, as) => (as.etc1s !== undefined && image === odd ? undefined : encode(image, as));
  const cooked = blobKtx2(pageTable(), 'z', [
    {hash: '3'.repeat(64), url: layer('3'), bytes: noise, use: {role: 'srgb', layer: true}},
    {hash: '4'.repeat(64), url: layer('4'), bytes: odd, use: {role: 'srgb', layer: true}},
  ], refuseOne, HALF);
  const table = cookedKtx2TableOf(JSON.parse(new TextDecoder().decode(cooked?.discovery)));
  expect(cooked?.desktopFiles.size).toBe(0);
  for (const n of ['3', '4']) expect(table.desktop[`${layer(n)}#layer`]).toBe(table.phone[`${layer(n)}#layer`]);
}, 60_000);

it('turns a GLB\'s own UASTC KTX2 image into ETC1S for the desktop and leaves the phone the GLB as it was', () => {
  const uastc = encode(noise, {role: 'srgb', flip: false}) ?? new Uint8Array();
  const at1 = 48, bin = new Uint8Array(at1 + uastc.length);
  bin.set(new Uint8Array(36).map((_, at) => at + 1), 0); bin.set(uastc, at1);
  const json: Gltf = {
    buffers: [{byteLength: bin.length}], extensionsUsed: ['KHR_texture_basisu'], extensionsRequired: ['KHR_texture_basisu'],
    bufferViews: [{buffer: 0, byteOffset: 0, byteLength: 36}, {buffer: 0, byteOffset: at1, byteLength: uastc.length}],
    accessors: [{bufferView: 0}], images: [{bufferView: 1, mimeType: 'image/ktx2'}], textures: [{extensions: {KHR_texture_basisu: {source: 0}}}],
    materials: [{pbrMetallicRoughness: {baseColorTexture: {index: 0}}}],
  };
  const url = '/assets/z/baked/prop-materials/abc.glb';
  const cooked = desktopKtx2(pageTable(), [{url, read: () => writeGlb(json, bin)}], encode, HALF);
  const table = cookedKtx2TableOf(JSON.parse(new TextDecoder().decode(cooked?.discovery)));
  const glb = readGlb(new Map(cooked?.files.map(file => [file.url, file.bytes])).get(table.desktop[url] ?? '') ?? new Uint8Array());
  const view = glb?.json.bufferViews?.[glb.json.images?.[0]?.bufferView ?? -1];
  const image = glb?.bin.subarray(view?.byteOffset ?? 0, (view?.byteOffset ?? 0) + (view?.byteLength ?? 0)) ?? new Uint8Array();
  expect(ktx2Info(image)).toMatchObject({width: HALF, scheme: BASIS_LZ});
  expect(table.phone[url]).toBeUndefined();
}, 60_000);
