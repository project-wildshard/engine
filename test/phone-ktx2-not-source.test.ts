// A phone samples a cooked image mount's KTX2 and never fetches the image itself (SF25 charges the load estimate so), so
// the phone's sets list the KTX2 alone. Images a reader fetches raw stay listed: the zone's own far impostor (the grid's
// far ring decodes the PNG), a glTF's textures (its loader fetches each URI) and every texture blob (UI and glTF readers
// fetch blob images as they are; a WebKit phone boot of Pine read 53 of them). The shard-size gate reads these lists: Pine's
// phone whole set listed 61.7 MB of images beside their KTX2 (engine@719ceebac). The desktop lists a cooked image mount as its
// KTX2 alone too (meta ZONE-SIZE-LIMITS ZL14, J547): its whole set carried 53.8 MB of Pine's `tex/` JPGs beside their KTX2.
// oxlint-disable-next-line import/no-nodejs-modules -- hashes for the made-up rows.
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {beforeAll, expect, it} from 'vitest';
import {loadBasisuImageKtx2, type ImageKtx2Encode} from '../src/cook/game/imageKtx2Wasm';
import {loadBasisuAstc6} from '../src/cook/game/astc6Wasm';
import type {Astc6Encode} from '../src/cook/game/tierTextures';
import {gltfImageUrls, openShardfile, shardHalf, type OpenShardfile} from '../src/cook/game/shardCook';
import {folderTarball} from '../src/cook/game/folderTarball';
import {blobKtx2Hash} from '../src/shared/game/shardfile/tableTextureRefs';

const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const pageTable = (): Uint8Array => new TextEncoder().encode(JSON.stringify({version: 1, slug: 'z', native: {ktx2: {$call: 'pageModeKtx2', args: [{shard: {phone: {}, desktop: {}}, grid: {phone: {}, desktop: {}}}]}}}));
const noise = (size: number, seed: number): Buffer => Buffer.from(Array.from({length: size * size * 3}, (_, at) => (at * 37 + seed * 101 + ((at / 3) | 0) % size * 3) & 255));

let encode: ImageKtx2Encode, astc6: Astc6Encode, jpg: Uint8Array, png: Uint8Array, other: Uint8Array, webp: Uint8Array;
beforeAll(async () => {
  [encode, astc6] = await Promise.all([loadBasisuImageKtx2(), loadBasisuAstc6()]);
  jpg = new Uint8Array(await sharp(noise(64, 1), {raw: {width: 64, height: 64, channels: 3}}).jpeg({quality: 90}).toBuffer());
  png = new Uint8Array(await sharp(noise(32, 2), {raw: {width: 32, height: 32, channels: 3}}).png().toBuffer());
  other = new Uint8Array(await sharp(noise(32, 4), {raw: {width: 32, height: 32, channels: 3}}).jpeg({quality: 90}).toBuffer());
  webp = new Uint8Array(await sharp(noise(32, 5), {raw: {width: 32, height: 32, channels: 3}}).webp({quality: 80}).toBuffer());
}, 60_000);

it('names a glTF\'s image URIs against its own URL, never a data URI', () => {
  const gltf = new TextEncoder().encode(JSON.stringify({images: [{uri: 'textures/a%20b.jpg'}, {uri: 'data:image/png;base64,AA=='}, {bufferView: 0}]}));
  expect(gltfImageUrls('/assets/z/models/m/m.gltf', gltf)).toEqual(['/assets/z/models/m/textures/a b.jpg']);
  expect(gltfImageUrls('/assets/z/models/m/m.gltf', new TextEncoder().encode('not json'))).toEqual([]);
});

it('lists a cooked image mount as its KTX2 alone on a phone, and keeps what a reader fetches raw', () => {
  const held = openShardfile(folderTarball('test/fixtures/corpus/brasscap-mesa'), {preparationOnly: true});
  const mount = `/assets/${held.slug}/tex/made_up/diffuse.jpg`, discovery = pageTable();
  const far = `/assets/${held.slug}/baked/far-impostor.png`;
  const model = `/assets/${held.slug}/models/crate/crate.gltf`, modelTexture = `/assets/${held.slug}/models/crate/textures/crate_diff.jpg`;
  const modelCopy = `/assets/${held.slug}/models/crate/textures/crate_diff.phone.webp`;
  const gltf = new TextEncoder().encode(JSON.stringify({asset: {version: '2.0'}, images: [{uri: 'textures/crate_diff.jpg'}]}));
  const blobHash = digest(png), blobPath = `blobs/image/${blobHash}.png`, blobUrl = `/shardfiles/${held.slug}/${blobPath}`;
  const blob = {kind: 'image' as const, path: blobPath, hash: blobHash, compressed: png.length, decoded: 0, gpu: 0, triangles: 0, draws: 0, dependencies: [], critical: false};
  const inputs: [string, Uint8Array][] = [[`/shardfiles/${held.slug}/discovery.json`, discovery], [mount, jpg], [far, png], [model, gltf], [modelTexture, other], [modelCopy, webp]];
  const reads = new Map<string, Uint8Array>([...inputs.map(([url, bytes]) => [`mounts${url}`, bytes] as [string, Uint8Array]), [blobPath, png]]);
  const fixture: OpenShardfile = {
    ...held, preparationOnly: false, index: {...held.index, files: [blob]},
    // a fence shard: its phone sets read the fenced blob and the model
    // (the fence recorded the glTF document alone: its texture rides with it)
    cook: {version: 3, renderer: blobHash, inputHash: blobHash, packs: 'fence', fence: [blobHash, digest(gltf)],
      programs: {version: 2, build: 'wire-fixture', lines: ['void main() {}'], shaders: [[0]], programs: [[0, 0]]},
      mounts: inputs.map(([url, bytes]) => ({url, path: `mounts${url}`, hash: digest(bytes), bytes: bytes.length}))},
    read: path => reads.get(path) ?? held.read(path),
  };
  const half = shardHalf(fixture, (_url, bytes) => bytes.length, undefined, {phone: true, encode: astc6, images: encode});
  const phone = half.ktx2Table.phone;
  for (const source of [mount, far, modelTexture, blobUrl]) expect(phone[source]).toMatch(/\.t512-[a-f0-9]{8}\.ktx2$/u);
  const urls = (tier: 'phone' | 'desktop', set: 'entry' | 'whole'): string[] => [...half.folderRows(tier, set), ...half.mountRows(tier, set)].map(row => row.url.split('?')[0] ?? row.url);
  const phoneWhole = urls('phone', 'whole');
  expect(phoneWhole).toContain(phone[mount]);
  expect(phoneWhole).not.toContain(mount);
  expect(phoneWhole).toEqual(expect.arrayContaining([far, blobUrl]));
  const desktop = half.ktx2Table.desktop, desktopWhole = urls('desktop', 'whole');
  expect(desktop[mount]).toMatch(/\.ktx2$/u);
  expect(desktopWhole).toContain(desktop[mount]);
  expect(desktopWhole).not.toContain(mount);
  expect(desktopWhole).toEqual(expect.arrayContaining([far, model, modelTexture]));
  // a glTF's texture rides with its document
  expect(phoneWhole).toEqual(expect.arrayContaining([model, modelTexture]));
  // Meta ZONE-SIZE-LIMITS ZL24: a glTF's loader fetches its textures raw, so no tier lists their KTX2 (Pine's cabin props, 3.3 MB)
  expect(phoneWhole).not.toContain(phone[modelTexture]);
  expect(desktopWhole).not.toContain(desktop[modelTexture]);
  // TP17: nor its phone copy's (a phone-only `.phone.webp` the whole set picks up: Pine's fire pit brought its unread 512 KTX2)
  expect(phone[modelCopy]).toMatch(/\.t512-[a-f0-9]{8}\.ktx2$/u);
  expect(phoneWhole).not.toContain(phone[modelCopy]);
  expect(phoneWhole).not.toContain(modelCopy);
}, 60_000);

// PLAY-IN-30S TP11: a product glTF (a cooked GLB blob) that names a mount image by URI brings it, as a `.gltf` mount does:
// Pine's cabin-materials crate, barrel, bucket and hatchet named 12 JPGs no phone list carried, read past the download
// on every visit (2.2 MB).
it('lists the mount images a product GLB names on a phone that reads that GLB', () => {
  const held = openShardfile(folderTarball('test/fixtures/corpus/brasscap-mesa'), {preparationOnly: true});
  const discovery = pageTable(), texture = `/assets/${held.slug}/models/crate/textures/crate_diff.jpg`;
  const json = new TextEncoder().encode(JSON.stringify({asset: {version: '2.0'}, images: [{mimeType: 'image/jpeg', uri: texture}]}));
  const padded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(0x20); padded.set(json);
  const glb = new Uint8Array(20 + padded.length), view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, glb.length, true);
  view.setUint32(12, padded.length, true); view.setUint32(16, 0x4e4f534a, true); glb.set(padded, 20);
  const glbHash = digest(glb), glbPath = `blobs/bin/${glbHash}.bin`;
  const row = {kind: 'bin' as const, path: glbPath, hash: glbHash, compressed: glb.length, decoded: glb.length, gpu: 0, triangles: 0, draws: 0, dependencies: [], critical: false};
  const inputs: [string, Uint8Array][] = [[`/shardfiles/${held.slug}/discovery.json`, discovery], [texture, other]];
  const reads = new Map<string, Uint8Array>([...inputs.map(([url, bytes]) => [`mounts${url}`, bytes] as [string, Uint8Array]), [glbPath, glb]]);
  const fixture = (fence: readonly string[]): OpenShardfile => ({
    ...held, preparationOnly: false, index: {...held.index, files: [row]},
    cook: {version: 3, renderer: glbHash, inputHash: glbHash, packs: 'fence', fence: [...fence],
      programs: {version: 2, build: 'wire-fixture', lines: ['void main() {}'], shaders: [[0]], programs: [[0, 0]]},
      mounts: inputs.map(([url, bytes]) => ({url, path: `mounts${url}`, hash: digest(bytes), bytes: bytes.length}))},
    read: path => reads.get(path) ?? held.read(path),
  });
  const urls = (half: ReturnType<typeof shardHalf>): string[] => [...half.folderRows('phone', 'whole'), ...half.mountRows('phone', 'whole')].map(file => file.url.split('?')[0] ?? file.url);
  const reading = shardHalf(fixture([glbHash]), (_url, bytes) => bytes.length, undefined, {phone: true, encode: astc6, images: encode});
  // TP17 (meta PLAY-IN-30S D1, Jake: "Swap"): a phone's glTF loaders read that image as its 512 KTX2, named under the image plus `#gltf`
  // (src/client/engine/core/gltfKtx2Textures.ts), so the phone lists the KTX2 and never the JPG
  const swapped = reading.ktx2Table.phone[`${texture}#gltf`];
  expect(swapped).toMatch(/\.t512-[a-f0-9]{8}\.ktx2$/u);
  expect(urls(reading)).toEqual(expect.arrayContaining([`/shardfiles/${held.slug}/${glbPath}`, swapped]));
  expect(urls(reading)).not.toContain(texture);
  // the desktop reads the image as it is
  const desktopUrls = [...reading.folderRows('desktop', 'whole'), ...reading.mountRows('desktop', 'whole')].map(file => file.url.split('?')[0] ?? file.url);
  expect(desktopUrls).toContain(texture);
  expect(reading.ktx2Table.desktop[`${texture}#gltf`]).toBeUndefined();
  // a set that does not read the GLB does not carry its image
  const unread = shardHalf(fixture([]), (_url, bytes) => bytes.length, undefined, {phone: true, encode: astc6, images: encode});
  expect(urls(unread)).not.toContain(texture);
}, 60_000);

// SF28: a phone reads a material's image blob as the cook's KTX2 of it (`standInRead.ts`), so a phone set lists that KTX2
// and never the image; a named one stays listed (a reader that names it decodes it raw: Nalati's horse atlas is a skin's
// map and a posed specimen's atlas); UI art no rule names is read by an `<img>` and gets no KTX2. The desktop keeps both.
it('lists a material image blob as its KTX2 alone on each tier, and makes no KTX2 of UI art', () => {
  const held = openShardfile(folderTarball('test/fixtures/corpus/brasscap-mesa'), {preparationOnly: true});
  const discovery = pageTable();
  const mapHash = digest(png), mapPath = `blobs/image/${mapHash}.png`, mapUrl = `/shardfiles/${held.slug}/${mapPath}`;
  const uiHash = digest(other), uiPath = `blobs/image/${uiHash}.jpg`, uiUrl = `/shardfiles/${held.slug}/${uiPath}`;
  const atlasHash = digest(jpg), atlasPath = `blobs/image/${atlasHash}.jpg`, atlasUrl = `/shardfiles/${held.slug}/${atlasPath}`;
  const row = (hash: string, path: string, bytes: Uint8Array, name?: string) => ({kind: 'image' as const, path, hash, compressed: bytes.length, decoded: 0, gpu: 0, triangles: 0, draws: 0, dependencies: [], critical: false, ...(name === undefined ? {} : {name})});
  const reads = new Map<string, Uint8Array>([[`mounts/shardfiles/${held.slug}/discovery.json`, discovery], [mapPath, png], [uiPath, other], [atlasPath, jpg]]);
  const look = {...held.source.look, materials: {...held.source.look.materials, ground: {family: 'pbr', maps: {colour: mapHash}}, hide: {family: 'pbr', maps: {colour: atlasHash}}}} as unknown as typeof held.source.look;
  const fixture: OpenShardfile = {
    ...held, preparationOnly: false, source: {...held.source, look, files: [...held.source.files, ...[[mapHash, png], [uiHash, other], [atlasHash, jpg]].map(([hash, bytes]) => ({kind: 'image' as const, hash: hash as string, compressed: (bytes as Uint8Array).length, decoded: 0, gpu: 0, triangles: 0, draws: 0, dependencies: [], critical: false}))]}, index: {...held.index, files: [row(mapHash, mapPath, png), row(uiHash, uiPath, other, 'ui/images/card-thumb'), row(atlasHash, atlasPath, jpg, `models/painted/atlas-${atlasHash}.jpg`)]},
    cook: {version: 3, renderer: mapHash, inputHash: mapHash, packs: 'fence', fence: [mapHash, uiHash, atlasHash],
      programs: {version: 2, build: 'wire-fixture', lines: ['void main() {}'], shaders: [[0]], programs: [[0, 0]]},
      mounts: [{url: `/shardfiles/${held.slug}/discovery.json`, path: `mounts/shardfiles/${held.slug}/discovery.json`, hash: digest(discovery), bytes: discovery.length}]},
    read: path => reads.get(path) ?? held.read(path),
  };
  const half = shardHalf(fixture, (_url, bytes) => bytes.length, undefined, {phone: true, encode: astc6, images: encode});
  const phone = half.ktx2Table.phone;
  expect(phone[mapUrl]).toMatch(/\.t512-[a-f0-9]{8}\.ktx2$/u);
  // the page finds a listed stand-in by its path (`spawnListedBlobKtx2`), before any table is registered
  expect(blobKtx2Hash(phone[mapUrl] ?? '')).toBe(mapHash);
  expect(phone[uiUrl]).toBeUndefined();
  const urls = (tier: 'phone' | 'desktop', set: 'entry' | 'whole'): string[] => [...half.folderRows(tier, set), ...half.mountRows(tier, set)].map(file => file.url.split('?')[0] ?? file.url);
  for (const set of ['whole'] as const) {
    expect(urls('phone', set)).toContain(phone[mapUrl]);
    expect(urls('phone', set)).not.toContain(mapUrl);
    expect(urls('phone', set)).toContain(uiUrl);
    expect(urls('phone', set)).toEqual(expect.arrayContaining([atlasUrl, phone[atlasUrl]]));
  }
  // Meta ZONE-SIZE-LIMITS ZL21: a desktop lists a material's image as its KTX2 alone too, an ETC1S file apart from the phone's
  const desktop = half.ktx2Table.desktop;
  expect(desktop[mapUrl]).toMatch(/\/blobs\/[a-f0-9]{64}-[a-f0-9]{8}\.ktx2$/u);
  expect(desktop[mapUrl]).not.toBe(phone[mapUrl]);
  expect(urls('desktop', 'whole')).toContain(desktop[mapUrl]);
  expect(urls('desktop', 'whole')).not.toContain(mapUrl);
  expect(urls('desktop', 'whole')).toEqual(expect.arrayContaining([uiUrl, atlasUrl]));
}, 60_000);

// Meta ZONE-SIZE-LIMITS ZL24: a desktop samples a splat ground's layers as their `#layer` KTX2 alone (`clientSplatLayers`), so its
// sets list the KTX2 and never the layer image: Pine's desktop whole set listed 12 layer images, 5.1 MB, beside their KTX2.
it('lists a splat layer as its KTX2 alone on a desktop', () => {
  const held = openShardfile(folderTarball('test/fixtures/corpus/brasscap-mesa'), {preparationOnly: true});
  const discovery = pageTable();
  const layers = [png, jpg, other].map(bytes => {
    const hash = digest(bytes), ext = bytes === png ? 'png' : 'jpg', path = `blobs/image/${hash}.${ext}`;
    return {hash, bytes, path, url: `/shardfiles/${held.slug}/${path}`};
  });
  const [colour, normal, arm] = layers.map(layer => layer.hash);
  const reads = new Map<string, Uint8Array>([[`mounts/shardfiles/${held.slug}/discovery.json`, discovery], ...layers.map(layer => [layer.path, layer.bytes] as [string, Uint8Array])]);
  const four = (hash: string | undefined): string[] => [hash ?? '', hash ?? '', hash ?? '', hash ?? ''];
  const splat = {boreal: {normalK: [1, 1, 1, 1], trailDust: [1, 1, 1, 1]}, material: 'z.ground', merge: 'cell', tints: [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]], layers: {colour: four(colour), normal: four(normal), arm: four(arm)}};
  const props = {...held.source.props, splat} as unknown as typeof held.source.props;
  const fixture: OpenShardfile = {
    ...held, preparationOnly: false,
    source: {...held.source, props, files: [...held.source.files, ...layers.map(layer => ({kind: 'image' as const, hash: layer.hash, compressed: layer.bytes.length, decoded: 0, gpu: 0, triangles: 0, draws: 0, dependencies: [], critical: false}))]},
    index: {...held.index, files: layers.map(layer => ({kind: 'image' as const, path: layer.path, hash: layer.hash, compressed: layer.bytes.length, decoded: 0, gpu: 0, triangles: 0, draws: 0, dependencies: [], critical: false}))},
    cook: {version: 3, renderer: colour ?? '', inputHash: colour ?? '', packs: 'fence', fence: layers.map(layer => layer.hash),
      programs: {version: 2, build: 'wire-fixture', lines: ['void main() {}'], shaders: [[0]], programs: [[0, 0]]},
      mounts: [{url: `/shardfiles/${held.slug}/discovery.json`, path: `mounts/shardfiles/${held.slug}/discovery.json`, hash: digest(discovery), bytes: discovery.length}]},
    read: path => reads.get(path) ?? held.read(path),
  };
  const half = shardHalf(fixture, (_url, bytes) => bytes.length, undefined, {phone: true, encode: astc6, images: encode});
  const desktop = half.ktx2Table.desktop;
  const whole = [...half.folderRows('desktop', 'whole'), ...half.mountRows('desktop', 'whole')].map(file => file.url.split('?')[0] ?? file.url);
  for (const layer of layers) {
    expect(desktop[`${layer.url}#layer`]).toMatch(/\.ktx2$/u);
    expect(whole).toContain(desktop[`${layer.url}#layer`]);
    expect(whole).not.toContain(layer.url);
  }
}, 60_000);
