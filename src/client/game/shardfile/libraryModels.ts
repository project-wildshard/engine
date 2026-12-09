import { Mesh, SRGBColorSpace, Texture, type Material, type Object3D } from 'three';
import type { ModelLibrary } from '@wildshard/format/modelLibrary';
import type { ModelDef } from '@wildshard/engine/models/model';
import type { Scope } from '@wildshard/engine/app/scope';
import { parseRigFile } from '@wildshard/engine/anim/rig';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { libraryModelDef, type LibraryParams, type LibrarySources } from '../models/modelLibraryDraw';

/**
 * HOST-AUDIT HA11: a shard's `models/library` as models its scenes place by row id. Each file loads once, when a row
 * that draws from it is first prepared, and lives as long as `owner`. A shard with no library has none.
 */
export interface ShardLibraryModels {
  readonly has: (id: string) => boolean;
  readonly model: (id: string) => ModelDef<LibraryParams>;
  /** load what the rows named draw from */
  readonly prepare: (ids: Iterable<string>) => Promise<void>;
}

export interface LibraryModelPorts {
  readonly product: Pick<ShardFolder, 'has' | 'section' | 'file' | 'url'>;
  readonly owner: Scope;
  readonly tier: LibrarySources['tier'];
  /** a `look.materials` graph's material by id; undefined: the GLB's own materials draw */
  readonly material?: (id: string) => Material | undefined;
  /** read a GLB (the engine's bounded rig parser by default) */
  readonly glb?: (bytes: Uint8Array, url: string) => Promise<{ readonly scene: Object3D }>;
  /** decode an image (an upright bitmap by default) */
  readonly image?: (bytes: Uint8Array) => Promise<Texture>;
}

function isMesh(node: Object3D): node is Mesh { return node instanceof Mesh; }

async function bitmapTexture(bytes: Uint8Array): Promise<Texture> {
  const bitmap = await createImageBitmap(new Blob([bytes.slice()]), { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
  const texture = new Texture(bitmap);
  texture.colorSpace = SRGBColorSpace; texture.flipY = false; texture.needsUpdate = true;
  return texture;
}

export function shardLibraryModels(ports: LibraryModelPorts): ShardLibraryModels | undefined {
  const { product, owner } = ports;
  if (!product.has('models/library')) return undefined;
  const library: ModelLibrary = product.section('models/library');
  const rows = new Map(library.models.map(row => [row.id, row]));
  const scenes = new Map<string, Object3D>(), images = new Map<string, Texture>(), loading = new Map<string, Promise<void>>();
  const readGlb = ports.glb ?? parseRigFile, readImage = ports.image ?? bitmapTexture;
  const once = (file: string, load: () => Promise<void>): Promise<void> => {
    let pending = loading.get(file);
    if (pending === undefined) { pending = load(); loading.set(file, pending); }
    return pending;
  };
  owner.onDispose(() => {
    for (const texture of images.values()) texture.dispose();
    for (const scene of scenes.values()) scene.traverse(node => { if (isMesh(node)) node.geometry.dispose(); });
    scenes.clear(); images.clear();
  });
  const sources: LibrarySources = {
    tier: ports.tier,
    scene: file => scenes.get(file),
    image: file => images.get(file),
    ...(ports.material === undefined ? {} : { material: ports.material }),
    load: async (glbs, imageFiles) => {
      await Promise.all([
        ...glbs.map(file => once(file, async () => { scenes.set(file, (await readGlb(await product.file(file), product.url(file))).scene); })),
        ...imageFiles.map(file => once(file, async () => { images.set(file, await readImage(await product.file(file))); })),
      ]);
    },
  };
  const defs = new Map<string, ModelDef<LibraryParams>>();
  const model = (id: string): ModelDef<LibraryParams> => {
    let def = defs.get(id);
    if (def === undefined) {
      const row = rows.get(id);
      if (row === undefined) throw new Error(`No models/library row ${id}`);
      def = libraryModelDef(row, sources);
      defs.set(id, def);
    }
    return def;
  };
  return {
    has: id => rows.has(id),
    model,
    prepare: async ids => { for (const id of new Set(ids)) { const prepare = model(id).prepare; if (prepare !== undefined) await prepare(); } },
  };
}
