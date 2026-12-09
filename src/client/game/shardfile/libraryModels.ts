import { Mesh, SRGBColorSpace, Texture, type Material, type Object3D } from 'three';
import type { GLTFReference } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ModelLibrary } from '@wildshard/format/modelLibrary';
import type { ModelDef } from '@wildshard/engine/models/model';
import type { Disposable3, Scope } from '@wildshard/engine/app/scope';
import { parseRigFile } from '@wildshard/engine/anim/rig';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { GLB_NAME, libraryModelDef, libraryReach, type LibraryParams, type LibrarySources } from '../models/modelLibraryDraw';
import { ownSceneResource } from '@wildshard/engine/app/sceneOwnership';
import { glbPick, type GlbDocument } from '../../../shared/game/models/libraryGlb';

/**
 * HOST-AUDIT HA11: a shard's `models/library` as models its scenes place by row id. Each file loads once, when a row
 * that draws from it is first prepared, and lives as long as `owner`. A shard with no library has none.
 */
export interface ShardLibraryModels {
  readonly has: (id: string) => boolean;
  readonly model: (id: string) => ModelDef<LibraryParams>;
  /** a placed row's horizontal reach from its origin (m), once prepared */
  readonly reach: (id: string) => number;
  /** load what the rows named draw from */
  readonly prepare: (ids: Iterable<string>) => Promise<void>;
}

export interface LibraryModelPorts {
  readonly product: Pick<ShardFolder, 'has' | 'section' | 'file' | 'url'>;
  readonly owner: Scope;
  readonly tier: LibrarySources['tier'];
  /** a `look.materials` graph's material by id; undefined: the GLB's own materials draw */
  readonly material?: (id: string) => Material | undefined;
  /** read a GLB (the engine's bounded rig parser by default): its scene, its JSON and which object each node became */
  readonly glb?: (bytes: Uint8Array, url: string) => Promise<LoadedGlb>;
  /** decode an image (an upright bitmap by default) */
  readonly image?: (bytes: Uint8Array) => Promise<Texture>;
}

function isMesh(node: Object3D): node is Mesh { return node instanceof Mesh; }

/** What the library reads of a parsed GLB. */
export interface LoadedGlb {
  readonly scene: Object3D;
  readonly parser: { readonly json: unknown; readonly associations: ReadonlyMap<unknown, GLTFReference> };
}

/** The meshes a name picks in a loaded GLB, by the file's own node and mesh names (`glbPick`, the admission check's
 *  pick): each picked node's mesh, or the primitives its mesh became. */
export function loadedMeshes(file: LoadedGlb, name: string | undefined): Mesh[] {
  const nodes = new Map<number, Object3D>();
  const primitives: Mesh[] = [];
  const names = (file.parser.json as GlbDocument).nodes ?? [];
  file.scene.traverse(object => {
    const reference = file.parser.associations.get(object);
    if (reference?.nodes === undefined) return;
    nodes.set(reference.nodes, object);
    // the file's own name, for a variant's part toggles (three renames `Panel.001` to `Panel001`)
    const authored = names[reference.nodes]?.name;
    if (authored !== undefined) object.userData[GLB_NAME] = authored;
  });
  // the primitives a node's mesh became hang under its object, down to the next node's object (a camera or light on the
  // same node puts them a level lower)
  const attached = (object: Object3D): void => {
    if (isMesh(object)) primitives.push(object);
    for (const child of object.children) if (file.parser.associations.get(child)?.nodes === undefined) attached(child);
  };
  const json = file.parser.json as GlbDocument;
  for (const index of glbPick(json, name)) {
    const object = nodes.get(index);
    if (object === undefined) throw new Error(`GLB node ${json.nodes?.[index]?.name ?? String(index)} has no loaded object`);
    attached(object);
  }
  return primitives;
}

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
  const scenes = new Map<string, LoadedGlb>(), images = new Map<string, Texture>(), loading = new Map<string, Promise<void>>();
  const live = (): boolean => !owner.disposed && !owner.disposing;
  const readGlb: (bytes: Uint8Array, url: string) => Promise<LoadedGlb> = ports.glb ?? parseRigFile, readImage = ports.image ?? bitmapTexture;
  const once = (file: string, load: () => Promise<void>): Promise<void> => {
    let pending = loading.get(file);
    if (pending === undefined) { pending = load(); loading.set(file, pending); }
    return pending;
  };
  /** everything a loaded GLB holds: its geometries, materials and their textures */
  const release = (file: LoadedGlb): void => {
    file.scene.traverse(node => {
      if (!isMesh(node)) return;
      node.geometry.dispose();
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        for (const value of Object.values(material)) if (value instanceof Texture) value.dispose();
        material.dispose();
      }
    });
  };
  /** an image's texture and its bitmap */
  const releaseImage = (texture: Texture): void => { texture.dispose(); const image: unknown = texture.image; if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close(); };
  /** a loaded GLB's geometries, materials and textures, each once, owned by the scene's resident scope: no single drawn
   *  object adopts (and so retires) what every copy shares */
  const adopt = (file: LoadedGlb): void => {
    const seen = new Set<Disposable3>();
    file.scene.traverse(node => {
      if (!isMesh(node)) return;
      const resources: Disposable3[] = [node.geometry];
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        resources.push(material);
        for (const value of Object.values(material)) if (value instanceof Texture) resources.push(value);
      }
      for (const resource of resources) if (!seen.has(resource)) { seen.add(resource); ownSceneResource(resource, owner); }
    });
  };
  owner.onDispose(() => {
    for (const texture of images.values()) { const image: unknown = texture.image; if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close(); }
    scenes.clear(); images.clear(); loading.clear();
  });
  const sources: LibrarySources = {
    tier: ports.tier,
    meshes: (file, name) => { const loaded = scenes.get(file); return loaded === undefined ? undefined : loadedMeshes(loaded, name); },
    own: resource => { if (live()) ownSceneResource(resource, owner); else resource.dispose(); },
    image: file => images.get(file),
    ...(ports.material === undefined ? {} : { material: ports.material }),
    load: async (glbs, imageFiles) => {
      await Promise.all([
        // a load that lands after the library ended is let go at once, never cached
        ...glbs.map(file => once(file, async () => { const loaded = await readGlb(await product.file(file), product.url(file)); if (live()) { adopt(loaded); scenes.set(file, loaded); } else release(loaded); })),
        ...imageFiles.map(file => once(file, async () => { const texture = await readImage(await product.file(file)); if (live()) { ownSceneResource(texture, owner); images.set(file, texture); } else releaseImage(texture); })),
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
    reach: id => libraryReach(model(id)),
    prepare: async ids => { for (const id of new Set(ids)) { const prepare = model(id).prepare; if (prepare !== undefined) await prepare(); } },
  };
}
