// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { CompressedTexture, LinearFilter, Mesh, MeshStandardMaterial, MirroredRepeatWrapping, RGBA_ASTC_6x6_Format, SRGBColorSpace, Texture } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { gltfImagePath, gltfKtx2Textures, type GltfKtx2Reads } from './gltfKtx2Textures';

// PLAY-IN-30S TP17 (J553): Pine's cabin-materials props are GLB blobs whose JSON names their 1k JPG mounts by absolute URI.
// On a phone that loads KTX2 each one reads its listed 512 KTX2 through three's own texture step; desktop is unchanged.
const DIFF = '/assets/pine-hollow/models/wooden_crate_02/textures/wooden_crate_02_diff_1k.jpg';
const NORMAL = '/assets/pine-hollow/models/wooden_crate_02/textures/wooden_crate_02_nor%20gl_1k.jpg';
const UNLISTED = '/assets/pine-hollow/models/wooden_crate_02/textures/unlisted.png';
const KTX2 = (path: string): string => path.replace(/\.[a-z]+$/u, '.t512-0123abcd.ktx2');
const document = {
  asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
  buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
  samplers: [{ magFilter: 9729, minFilter: 9729, wrapS: 33648, wrapT: 33648 }],
  images: [{ uri: DIFF }, { uri: NORMAL }, { uri: UNLISTED }, { uri: 'data:image/png;base64,AA==' }],
  textures: [{ source: 0, sampler: 0 }, { source: 1 }, { source: 2 }, { source: 3 }],
  materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 } }, normalTexture: { index: 1 } }],
};

afterEach(() => { vi.restoreAllMocks(); });

function compressed(): CompressedTexture {
  return new CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4, RGBA_ASTC_6x6_Format);
}
/** A real GLTFLoader with the hook registered over `reads`; the parser's image loader records what it is asked. */
async function parse(reads: GltfKtx2Reads, json: object = document): Promise<{ file: GLTF; images: string[] }> {
  const loader = new GLTFLoader(), images: string[] = [], bytes = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer;
  loader.register(parser => {
    parser.loadBuffer = () => Promise.resolve(bytes.slice(0));
    const image = { load: (url: string, onLoad: (texture: Texture) => void) => { images.push(url); queueMicrotask(() => { onLoad(new Texture()); }); } };
    parser.textureLoader = image as unknown as typeof parser.textureLoader;
    return { name: 'fixture-images' };
  });
  loader.register(parser => gltfKtx2Textures(parser, reads));
  return { file: await loader.parseAsync(JSON.stringify(json), ''), images };
}
function material(file: GLTF): MeshStandardMaterial {
  const mesh = file.scene.children[0];
  if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) throw new Error('fixture mesh');
  return mesh.material;
}

test('a phone reads each listed glTF image as its KTX2, through three\'s texture step, and the rest as images', async () => {
  const listed = new Set([DIFF, decodeURI(NORMAL)]), read: string[] = [];
  const reads: GltfKtx2Reads = {
    standIn: path => listed.has(path) ? KTX2(path) : undefined,
    read: path => { read.push(path); return Promise.resolve(compressed()); },
  };
  const { file, images } = await parse(reads), m = material(file);
  expect(read.sort()).toEqual([DIFF, decodeURI(NORMAL)].sort());
  expect(images).toEqual([UNLISTED]); // no listed JPG is ever asked
  expect(m.map).toBeInstanceOf(CompressedTexture);
  expect(m.normalMap).toBeInstanceOf(CompressedTexture);
  expect(m.roughnessMap).not.toBeInstanceOf(CompressedTexture);
  // glTF's orientation, its sampler and the map's colour space, as three sets them on an image
  expect(m.map?.flipY).toBe(false);
  expect(m.map?.generateMipmaps).toBe(false);
  expect([m.map?.magFilter, m.map?.minFilter, m.map?.wrapS, m.map?.wrapT]).toEqual([LinearFilter, LinearFilter, MirroredRepeatWrapping, MirroredRepeatWrapping]);
  expect(m.map?.colorSpace).toBe(SRGBColorSpace);
  expect(m.map?.name).toBe(DIFF);
});

test('a desktop (no stand-in) reads every image as three does', async () => {
  const read = vi.fn<GltfKtx2Reads['read']>();
  const { file, images } = await parse({ standIn: () => undefined, read });
  expect(read).not.toHaveBeenCalled();
  expect(images.sort()).toEqual([DIFF, NORMAL, UNLISTED].sort());
  expect(material(file).map).not.toBeInstanceOf(CompressedTexture);
});

test('a stand-in that fails to read, or is gone, gives way to the image', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const failing = await parse({ standIn: KTX2, read: path => path === DIFF ? Promise.reject(new Error('404')) : Promise.resolve(null) });
  expect(failing.images.sort()).toEqual([DIFF, NORMAL, UNLISTED].sort());
  expect(material(failing.file).map).toBeInstanceOf(Texture);
  expect(material(failing.file).map).not.toBeInstanceOf(CompressedTexture);
});

test('a texture that names an extension is left to its own plugin', () => {
  const json = { ...document, textures: [{ source: 0, extensions: { KHR_texture_basisu: { source: 0 } } }] };
  const plugin = gltfKtx2Textures({ json, options: { path: '' } } as unknown as Parameters<typeof gltfKtx2Textures>[0], { standIn: KTX2, read: () => Promise.resolve(null) });
  expect(plugin.loadTexture(0)).toBeNull();
});

test('paths are decoded and lose their origin and query', () => {
  expect(gltfImagePath(`https://cooked.wildshard.io${NORMAL}?v=1`)).toBe(decodeURI(NORMAL));
  expect(gltfImagePath(DIFF)).toBe(DIFF);
});
