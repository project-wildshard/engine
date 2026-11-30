// J547 (meta ZONE-SIZE-LIMITS ZL15): the cook makes a desktop texture at half its source's size, never below a floor (1024
// in a cook, 32 here so the images stay small), by dropping its top mip level. A row the phone keeps at its own size (a
// ground layer's `#layer` twin, a sky) and a far impostor keep every level, and a phone file cut from a halved desktop file
// is the phone file it was.
import sharp from 'sharp';
import {beforeAll, describe, expect, it} from 'vitest';
import {desktopKtx2, halveKtx2, halvesOnDesktop} from '../src/cook/game/cookedKtx2';
import {loadBasisuImageKtx2, type ImageKtx2Encode} from '../src/cook/game/imageKtx2Wasm';
import {loadBasisuAstc6} from '../src/cook/game/astc6Wasm';
import {ktx2Info, phoneTier, phoneTierSize, readGlb, writeGlb, type Astc6Encode, type Gltf} from '../src/cook/game/tierTextures';
import {cookedKtx2TableOf} from '../src/shared/game/shardfile/cookedKtx2Table';

const FLOOR = 32;
const pageTable = (): Uint8Array => new TextEncoder().encode(JSON.stringify({version: 1, slug: 'z', native: {ktx2: {$call: 'pageModeKtx2', args: [{shard: {phone: {}, desktop: {}}, grid: {phone: {}, desktop: {}}}]}}}));
const noise = (size: number, seed: number): Buffer => Buffer.from(Array.from({length: size * size * 3}, (_, at) => (at * 37 + seed * 101 + ((at / 3) | 0) % size * 3) & 255));
/** The phone trim at a test's size: 16 stands in for the cook's 512, under the floor as 512 is under 1024. */
const small = (source: string): number | undefined => (phoneTierSize(source) === undefined ? undefined : 16);

let encode: ImageKtx2Encode, astc6: Astc6Encode, jpg: Uint8Array;
beforeAll(async () => {
  [encode, astc6] = await Promise.all([loadBasisuImageKtx2(), loadBasisuAstc6()]);
  jpg = new Uint8Array(await sharp(noise(128, 1), {raw: {width: 128, height: 128, channels: 3}}).jpeg({quality: 90}).toBuffer());
}, 60_000);

/** A one-triangle GLB whose material samples one JPEG colour map. */
function glb(): Uint8Array {
  const positions = new Uint8Array(36).map((_, at) => at + 1), bin = new Uint8Array(36 + jpg.length);
  bin.set(positions, 0); bin.set(jpg, 36);
  const json: Gltf = {
    buffers: [{byteLength: bin.length}],
    bufferViews: [{buffer: 0, byteOffset: 0, byteLength: 36}, {buffer: 0, byteOffset: 36, byteLength: jpg.length}],
    accessors: [{bufferView: 0}],
    images: [{bufferView: 1, mimeType: 'image/jpeg'}],
    textures: [{source: 0}],
    materials: [{pbrMetallicRoughness: {baseColorTexture: {index: 0}}}],
  };
  return writeGlb(json, bin);
}

describe('J547: desktop textures at half size', () => {
  it('drops one top level while the next stays at or above the floor', () => {
    const whole = encode(jpg, {role: 'srgb', flip: true}) ?? new Uint8Array();
    expect(ktx2Info(whole)).toMatchObject({width: 128, levels: 8});
    expect(ktx2Info(halveKtx2(whole, FLOOR))).toMatchObject({width: 64, height: 64, levels: 7});
    expect(halveKtx2(whole, 128)).toBe(whole);
    expect(halveKtx2(whole, 65)).toBe(whole);
    expect(halveKtx2(whole)).toBe(whole);
  });

  it('halves what the phone trims, keeps a layer, a sky and a far impostor whole, and leaves the phone file as it was', () => {
    const files = new Map<string, Uint8Array>([
      ['/assets/z/tex/bark.jpg', jpg], ['/assets/z/tex/leafy_grass/diffuse.jpg', jpg], ['/assets/z/sky/day.jpg', jpg],
      ['/assets/z/baked/far.png', jpg], ['/assets/z/models/rock.glb', glb()],
    ]);
    const mounts = [...files].map(([url, bytes]) => ({url, read: () => bytes}));
    expect(mounts.map(mount => halvesOnDesktop(mount.url))).toEqual([true, true, false, false, true]);
    const cooked = desktopKtx2(pageTable(), mounts, encode, FLOOR), whole = desktopKtx2(pageTable(), mounts, encode, 1024);
    const made = new Map(cooked?.files.map(file => [file.url, file.bytes])), wholeMade = new Map(whole?.files.map(file => [file.url, file.bytes]));
    const table = cookedKtx2TableOf(JSON.parse(new TextDecoder().decode(cooked?.discovery)));
    const desktop = (url: string): Uint8Array => made.get(table.desktop[url] ?? '') ?? new Uint8Array();
    expect(ktx2Info(desktop('/assets/z/tex/bark.jpg')).width).toBe(64);
    expect(ktx2Info(desktop('/assets/z/tex/leafy_grass/diffuse.jpg')).width).toBe(64);
    expect(ktx2Info(desktop('/assets/z/tex/leafy_grass/diffuse.jpg#layer')).width).toBe(128);
    expect(ktx2Info(desktop('/assets/z/sky/day.jpg')).width).toBe(128);
    expect(ktx2Info(desktop('/assets/z/baked/far.png')).width).toBe(128);
    const model = readGlb(desktop('/assets/z/models/rock.glb')), view = model?.json.bufferViews?.[model.json.images?.[0]?.bufferView ?? -1];
    const image = model?.bin.subarray(view?.byteOffset ?? 0, (view?.byteOffset ?? 0) + (view?.byteLength ?? 0)) ?? new Uint8Array();
    expect(ktx2Info(image).width).toBe(64);
    // The phone file of a halved row is byte for byte the one a whole desktop file gave.
    const phone = (tier: typeof cooked, bytes: Map<string, Uint8Array>): Map<string, Uint8Array> => {
      const cut = phoneTier(tier?.discovery ?? new Uint8Array(), url => bytes.get(url) ?? files.get(url), small, astc6);
      const out = new Map([...cut?.files.values() ?? []].flat().map(file => [file.url, file.bytes]));
      const rows = cookedKtx2TableOf(JSON.parse(new TextDecoder().decode(cut?.discovery))).phone;
      return new Map(Object.entries(rows).map(([source, target]) => [source, out.get(target) ?? new Uint8Array()]));
    };
    const halved = phone(cooked, made), kept = phone(whole, wholeMade);
    expect(ktx2Info(halved.get('/assets/z/tex/bark.jpg') ?? new Uint8Array()).width).toBe(16);
    expect([...halved.get('/assets/z/tex/bark.jpg') ?? []]).toEqual([...kept.get('/assets/z/tex/bark.jpg') ?? []]);
  }, 120_000);
});
