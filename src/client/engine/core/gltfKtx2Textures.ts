/**
 * PLAY-IN-30S TP17 (D1, Jake 2026-11-30: "Swap"): a phone reads a glTF texture's listed KTX2 in place of the image the
 * glTF names by URI. One zone's cabin-materials crate, barrel, bucket and hatchet name twelve 1k JPGs (2.2 MB on the wire,
 * 5.6 MB of GPU memory each) while the cook's phone table names each one's 512 ASTC KTX2 (0.16 MB). The cook encodes a
 * glTF's external texture in glTF's own orientation (`cookedKtx2.ts` `flipsImage`), so the KTX2 samples as the image did
 * with three's glTF `flipY = false`. Desktop is unchanged: only a phone page that loads KTX2 asks, and only for a texture
 * whose image has a `#gltf` row in the phone table (the cook writes one for each image a product GLB names, so a `.gltf`
 * mount's own textures, as one zone's fire pit's, read as before); anything else (a data URI, an embedded image, a KHR_texture_basisu texture)
 * loads as three does. A KTX2 that fails to read gives way to the image, which stays published.
 */
import * as THREE from 'three';
import type { GLTFLoaderPlugin, GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** What the hook asks of the page: the KTX2 stand-in of an image path this page reads as KTX2, and the texture itself. */
export interface GltfKtx2Reads {
  /** the stand-in's URL, or undefined: a desktop, a page on images, or no table row (the image loads as before) */
  readonly standIn: (path: string) => string | undefined;
  /** the stand-in as a texture, or null when there is none after all */
  readonly read: (path: string) => Promise<THREE.CompressedTexture | null>;
}

interface GltfJson {
  readonly textures?: readonly { readonly source?: number; readonly extensions?: Record<string, unknown> }[];
  readonly images?: readonly { readonly uri?: string }[];
}

/** A resolved image URL as the path the KTX2 tables key it by (decoded, no origin, query or hash), or undefined. */
export function gltfImagePath(resolved: string): string | undefined {
  try {
    const base = typeof location === 'undefined' ? 'http://page.invalid/' : location.href;
    return decodeURI(new URL(resolved, base).pathname);
  } catch { return undefined; }
}

/** The plugin for one parse: `loadTexture` claims a texture whose image has a phone KTX2 stand-in, else returns null. */
export function gltfKtx2Textures(parser: GLTFParser, reads: GltfKtx2Reads): GLTFLoaderPlugin & { loadTexture: (textureIndex: number) => Promise<THREE.Texture> | null } {
  return {
    name: 'WS_gltf_ktx2_textures',
    loadTexture(textureIndex: number): Promise<THREE.Texture> | null {
      const json = parser.json as GltfJson, def = json.textures?.[textureIndex], source = def?.source;
      if (def === undefined || source === undefined || def.extensions !== undefined && Object.keys(def.extensions).length > 0) return null;
      const uri = json.images?.[source]?.uri;
      if (typeof uri !== 'string' || uri === '' || uri.startsWith('data:') || uri.startsWith('blob:')) return null;
      const resolved = THREE.LoaderUtils.resolveURL(uri, parser.options.path ?? ''), path = gltfImagePath(resolved);
      if (path === undefined || reads.standIn(path) === undefined) return null;
      // three's own texture step (sampler, name, flipY = false, the parser's caches) with a loader that reads the KTX2
      const loader = {
        load(url: string, onLoad: (texture: THREE.Texture) => void, _onProgress: unknown, onError: (error: unknown) => void): void {
          void standInOrImage(parser, reads, path, url).then(onLoad).catch(onError);
        },
      };
      return parser.loadTextureImage(textureIndex, source, loader as unknown as THREE.Loader);
    },
  };
}

/** The stand-in, or the image when it fails to read or is gone (the image stays published). */
async function standInOrImage(parser: GLTFParser, reads: GltfKtx2Reads, path: string, url: string): Promise<THREE.Texture> {
  try {
    const texture = await reads.read(path);
    if (texture !== null) return texture;
  } catch (error) {
    console.warn(`[ktx2] glTF texture stand-in for ${path} failed; reading the image`, error);
  }
  return imageTexture(parser, url);
}

/** The image the glTF names, through the parser's own texture loader (an ImageBitmap comes back wrapped, as three does). */
function imageTexture(parser: GLTFParser, url: string): Promise<THREE.Texture> {
  const loader = parser.textureLoader as THREE.Loader & { isImageBitmapLoader?: boolean; load: (url: string, onLoad: (value: unknown) => void, onProgress?: unknown, onError?: (error: unknown) => void) => void };
  return new Promise((resolve, reject) => {
    loader.load(url, value => {
      if (value instanceof THREE.Texture) { resolve(value); return; }
      const texture = new THREE.Texture(value as ImageBitmap); texture.needsUpdate = true; resolve(texture);
    }, undefined, reject);
  });
}
