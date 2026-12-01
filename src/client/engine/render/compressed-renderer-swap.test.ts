import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { BufferGeometry, CompressedTexture, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { pageScope } from '../../../shared/engine/app/resources';
import { cacheUntilDisposed } from '../app/disposalCache';
import { compressedTextureKey, registerCompressedMipmaps } from './compressedMipmaps';
import { uploadCompressedTexture } from './compressedUpload';

// QA 11-30 row 7 (found by opus-fer running FER7's loopback tour, 11-30): phone WebKit could not finish Nalati Grasslands after
// travelling from Driftwood: "Compressed texture Image_0 has no mipmaps and is not resident on this renderer". A same-page
// zone entry (ZONE-ENTRY ZE10a2) disposes the session's renderer and builds the next zone on a new one over the same context.
// A page cache kept a texture whose mip chain a draw on the old renderer had retired: its storage dropped with that renderer,
// and the new one had no pixels to upload. The renderer's disposal now disposes what it retired, so the cache forgets it.

beforeEach(() => {
  vi.spyOn(pageScope, 'raf').mockImplementation(fn => { queueMicrotask(() => { fn(0); }); return 0; });
  vi.spyOn(pageScope, 'timeout').mockImplementation((_ms, fn) => { queueMicrotask(fn); return 0; });
});
afterEach(() => { vi.restoreAllMocks(); });

/** A renderer with three's texture contract: an upload needs mips, a draw binds the texture, `properties.dispose` forgets all. */
function renderer(): { renderer: WebGLRenderer; draw: (texture: CompressedTexture) => void; dispose: () => void; uploads: () => number } {
  const made: unknown = Object.create(WebGLRenderer.prototype);
  if (!(made instanceof WebGLRenderer)) throw new Error('Missing renderer fixture');
  let records = new WeakMap<object, Record<string, unknown>>(), uploads = 0;
  const get = (object: object): Record<string, unknown> => {
    let record = records.get(object);
    if (record === undefined) { record = {}; records.set(object, record); }
    return record;
  };
  const initTexture = (texture: CompressedTexture): void => {
    const native = get(texture);
    if (native['__version'] === texture.version) return;
    if (texture.mipmaps.length === 0) throw new Error('three uploaded an empty chain');
    native['__webglTexture'] = {}; native['__version'] = texture.version; native['__cacheKey'] = compressedTextureKey(texture);
    get(texture.source)['__version'] = texture.source.version;
    uploads++;
  };
  let bound: CompressedTexture | null = null;
  const fields: Record<string, unknown> = {
    properties: { get, remove: (object: object) => { records.delete(object); }, dispose: () => { records = new WeakMap(); } },
    initTexture, getContext: () => ({ isContextLost: () => false, NO_ERROR: 0, getError: () => 0 }),
    renderBufferDirect: () => { if (bound !== null) made.properties.get(bound); },
  };
  for (const [key, value] of Object.entries(fields)) Reflect.set(made, key, value);
  return { renderer: made, uploads: () => uploads, dispose: () => { made.properties.dispose(); },
    draw: texture => {
      bound = texture;
      try { made.renderBufferDirect(new PerspectiveCamera(), new Scene(), new BufferGeometry(), new MeshBasicMaterial(), new Mesh(), { start: 0, count: 0, materialIndex: 0 }); }
      finally { bound = null; }
    } };
}

/** A page cache of a parsed rig, `{ scene, animations }` (`memoUntilDisposed`, as the viewmodel's arms keep one), kept
 *  until a resource of it is disposed; each miss a fresh parse and transcode. */
function pageCache(): { read: () => CompressedTexture; transcodes: () => number } {
  let kept: { rig: { scene: Group; animations: [] }; map: CompressedTexture } | undefined, transcodes = 0;
  return { transcodes: () => transcodes, read: () => {
    if (kept !== undefined) return kept.map;
    const map = new CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
    map.name = 'Image_0'; map.needsUpdate = true; registerCompressedMipmaps(map); transcodes++;
    const rig = { scene: new Group().add(new Mesh(new BufferGeometry(), new MeshBasicMaterial({ map }))), animations: [] as [] };
    const entry = { rig, map };
    kept = entry;
    // the memo holds the container, as a rig memo does: only its scene's resources can tell it the texture went
    cacheUntilDisposed(rig, () => { if (kept === entry) kept = undefined; });
    return map;
  } };
}

test('QA 11-30 row 7: the next zone renderer never receives a chain the last one retired', async () => {
  const cache = pageCache(), first = renderer(), second = renderer();
  const driftwood = cache.read();
  await uploadCompressedTexture(first.renderer, driftwood);
  first.draw(driftwood);
  expect(driftwood.mipmaps, 'the first draw retires the CPU chain').toHaveLength(0);
  const disposed = vi.fn<() => void>();
  driftwood.addEventListener('dispose', disposed);
  // the same-page entry: the old session's renderer goes, over the context the next one keeps
  first.dispose();
  expect(disposed, 'its storage dropped with its renderer').toHaveBeenCalledTimes(1);
  const nalati = cache.read();
  expect(nalati, 'the cache forgot the dropped texture').not.toBe(driftwood);
  expect(cache.transcodes()).toBe(2);
  await expect(uploadCompressedTexture(second.renderer, nalati)).resolves.toBeUndefined();
  expect(second.uploads()).toBe(1);
  second.draw(nalati);
  expect(nalati.mipmaps).toHaveLength(0);
});

test('QA 11-30 row 7: a cache that keeps a dropped chain anyway is named, not taken for a missing upload', async () => {
  const first = renderer(), second = renderer();
  const texture = new CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
  texture.name = 'Image_0'; texture.needsUpdate = true; registerCompressedMipmaps(texture);
  await uploadCompressedTexture(first.renderer, texture);
  first.draw(texture);
  first.dispose();
  await expect(uploadCompressedTexture(second.renderer, texture)).rejects.toThrow(/Image_0 has no mipmaps .*retired by a draw on another renderer/u);
});

test('QA 11-30 row 7: a live renderer keeps what it retired; only its own disposal drops it', async () => {
  const first = renderer(), other = renderer();
  const kept = new CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
  kept.needsUpdate = true; registerCompressedMipmaps(kept);
  await uploadCompressedTexture(first.renderer, kept);
  first.draw(kept);
  const disposed = vi.fn<() => void>();
  kept.addEventListener('dispose', disposed);
  other.dispose();
  expect(disposed).not.toHaveBeenCalled();
  await expect(uploadCompressedTexture(first.renderer, kept)).resolves.toBeUndefined();
  first.dispose();
  expect(disposed).toHaveBeenCalledTimes(1);
});
