import type * as THREE from 'three';
import type { Renderer } from './renderer';
import { assertCompressedMipmapsUnchanged, finalizeCompressedMipmaps, immutableCompressedMipmaps } from './compressedMipmaps';
import { drawHooks, propertyHooks } from './drawHooks';

type DrawTarget = Pick<Renderer, 'properties' | 'renderBufferDirect'>;
const installed = new WeakMap<DrawTarget, WeakSet<THREE.Texture>>();
/** each observed renderer's record of the native allocation a retired texture was drawn with */
const allocations = new Set<WeakMap<THREE.Texture, unknown>>();

/** Observe completed first draws without importing upload scheduling or boot services.
 * Explicit immutable inputs need both native versions. Loader inputs keep their final-preparation fence. */
export function installCompressedTextureRetirement(renderer: DrawTarget): WeakSet<THREE.Texture> {
  let final = installed.get(renderer);
  if (final === undefined) { final = new WeakSet(); installed.set(renderer, final); observeDraws(renderer, final); }
  return final;
}

/** each retired texture's one entry in its renderer's held set */
const heldRefs = new WeakMap<THREE.Texture, WeakRef<THREE.Texture>>();

/** QA 11-30 row 7: a retired texture's pixels live only in the renderer that drew it. A same-page zone entry (ZONE-ENTRY ZE10a2)
 *  disposes that renderer and builds the next zone on a new one over the same context; a page cache that still held the
 *  texture then handed the new renderer a texture with no mip chain and no storage ("Compressed texture Image_0 has no
 *  mipmaps and is not resident on this renderer", phone WebKit's one zone arrival from a second zone). So the renderer's disposal
 *  disposes every texture it retired, first, while its storage is still known: the GL texture is deleted on the kept context
 *  and every cache that keeps a texture until it is disposed forgets it, so the next zone reads it again. */
function retireWithRenderer(renderer: DrawTarget, held: Set<WeakRef<THREE.Texture>>, retired: WeakMap<THREE.Texture, unknown>): void {
  const properties = renderer.properties as DrawTarget['properties'] & { dispose?: () => void };
  const dispose = properties.dispose?.bind(properties);
  if (dispose === undefined) return;
  properties.dispose = () => {
    const textures = [...held].map(ref => ref.deref()).filter(texture => texture !== undefined);
    held.clear();
    const failures: unknown[] = [];
    for (const texture of textures) {
      heldRefs.delete(texture);
      // a texture another live renderer redrew keeps its own record there; only this renderer's retirement ends here
      retired.delete(texture);
      // one listener's throw must not keep the rest of this renderer's textures in their caches
      try { texture.dispose(); } catch (error) { failures.push(error); }
    }
    dispose();
    if (failures.length > 0) throw new AggregateError(failures, `${String(failures.length)} retired texture disposal${failures.length === 1 ? '' : 's'} failed with their renderer`);
  };
}

// A loader upload is not a draw: its caller may still change the sampler. Observe the
// textures Three actually binds, including shader-injected uniforms, and retire only
// after that first real draw succeeds. No source walk or second frame scheduler.
function observeDraws(renderer: DrawTarget, final: WeakSet<THREE.Texture>): void {
  const get = renderer.properties.get.bind(renderer.properties);
  const bound = new Set<THREE.Texture>();
  const retired = new WeakMap<THREE.Texture, unknown>();
  allocations.add(retired);
  /** QA 11-30 row 7: every texture this renderer retired, so its disposal can dispose them (`retireWithRenderer`) */
  const held = new Set<WeakRef<THREE.Texture>>();
  retireWithRenderer(renderer, held, retired);
  /** the draw each texture was last checked in: a draw asks for a bound texture's properties several times, and the
   *  retirement checks (its sampler fields, its allocation) need one look a draw (G639); outside a draw, every time */
  const checked = new WeakMap<THREE.Texture, number>();
  const hooks = drawHooks(renderer);
  const finish = (complete: boolean): void => {
      // Empty Set.clear() still replaces V8's backing table. Most draws have
      // no pending compressed input after first-draw retirement; keep that
      // empty storage instead of allocating a table for every ordinary draw.
      if (bound.size > 0) {
        if (complete) for (const texture of bound) {
          const properties: unknown = get(texture);
          // A direct immutable draw has no earlier loader readiness fence. Retain
          // its bytes unless native texture and source versions both completed.
          if (immutableCompressedMipmaps(texture)) {
            const source: unknown = get(texture.source);
            if (typeof properties !== 'object' || properties === null || Reflect.get(properties, '__webglTexture') === undefined
              || Reflect.get(properties, '__version') !== texture.version || typeof source !== 'object' || source === null
              || Reflect.get(source, '__version') !== texture.source.version) continue;
          }
          if (typeof properties === 'object' && properties !== null) retired.set(texture, Reflect.get(properties, '__webglTexture'));
          if (!heldRefs.has(texture)) { const ref = new WeakRef(texture); heldRefs.set(texture, ref); held.add(ref); }
          finalizeCompressedMipmaps(texture); final.delete(texture);
        }
        bound.clear();
      }
  };
  propertyHooks(renderer).compressed = {
    before: object => {
      if (hooks.depth > 0 && checked.get(object) === hooks.generation) return;
      assertCompressedMipmapsUnchanged(object);
    },
    after: (object, properties) => {
      if (hooks.depth > 0 && checked.get(object) === hooks.generation) {
        if (final.has(object) || immutableCompressedMipmaps(object)) { bound.add(object); hooks.retire = finish; }
        return;
      }
      if (hooks.depth > 0) checked.set(object, hooks.generation);
      const native = retired.get(object);
      if (native !== undefined && (typeof properties !== 'object' || properties === null || Reflect.get(properties, '__webglTexture') !== native)) {
        throw new Error(`Compressed texture ${object.name || object.id} lost its allocation after mip retirement`);
      }
      if (hooks.depth > 0 && (final.has(object) || immutableCompressedMipmaps(object))) { bound.add(object); hooks.retire = finish; }
    },
  };

}
