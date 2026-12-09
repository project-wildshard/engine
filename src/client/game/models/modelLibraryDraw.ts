import { BufferAttribute, Color, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SkinnedMesh, Vector3, type BufferGeometry, type InterleavedBufferAttribute, type Material, type Mesh, type Object3D, type Texture } from 'three';
import type { ModelCollider, ModelRow } from '@wildshard/format/modelLibrary';
import type { ColliderSpec, ModelDef, ModelPart } from '@wildshard/engine/models/model';
import type { ModelCategory } from '@wildshard/engine/world/registry';
import { patchShader, PATCH_ORDER } from '@wildshard/engine/render/shaderPatches';
import { ownedArray } from '@wildshard/engine/core/ownedBuffer';
import { NO_VIEW_MERGE } from '../grid/staticViewMerge';
import { libraryChannelAttribute } from '../../../shared/game/models/libraryGlb';

/**
 * HOST-AUDIT HA11 (G6): a `models/library` row as an ordinary model, so `place` draws it the way it draws every other
 * model (instanced or merged, culled, its levels by distance, its colliders registered):
 *
 * - **source**: the row's GLB (`mesh` picks one object of it, with what hangs under it), or a `card`;
 * - **lods**: each level's GLB or mesh from its `from` metres on this tier;
 * - **far**: past its `from`, a far `card` (one quad facing the camera, or turning upright about +Y) or an `impostor` (an
 *   atlas of views, `grid` columns of azimuth from +z towards +x, rows of elevation, the image's top row first; the quad
 *   shows the view nearest the camera's);
 * - **shadow**: `self` casts from what it draws, `none` casts nothing, `proxy` casts from the proxy alone (a lod level, a
 *   file or a mesh) through a material that writes no colour and no depth, so the near levels cast nothing themselves;
 * - **channels**: each declared vertex channel `aName` is the GLB's `_NAME` attribute, handed to the material as `aName`;
 * - **colliders**: not registered here (HD39: one set, which the server stands from its bake); `libraryCollider` gives
 *   the registry's shapes for the cook that writes them onto the placement;
 * - **variants**: a placement's `variant` names one; its `palette` tints the GLB materials of that name, its `parts` hide
 *   the objects of a name set false. A row drawn with a look graph takes no palette.
 *
 * Lights, sockets, camera fade and the contact shadow are the row's too, read by `libraryLights` and `librarySocket` for
 * the systems that own them; they draw nothing here.
 */

/** A placed copy's choice: the variant it shows (`''`: the row as authored). */
export interface LibraryParams { readonly variant: string }

/** What the library draws from: the loaded GLBs, images and look materials. All read synchronously after `prepare`. */
export interface LibrarySources {
  /** the meshes a name picks in a loaded product GLB, by the file's own names (`glbPick`): undefined, not loaded */
  readonly meshes: (file: string, name: string | undefined) => readonly Mesh[] | undefined;
  /** a loaded product image */
  readonly image: (file: string) => Texture | undefined;
  /** a `look.materials` surface graph's material by id; undefined: none (the GLB's own materials draw) */
  readonly material?: (id: string) => Material | undefined;
  /** load every file named (GLBs and images) */
  readonly load: (glbs: readonly string[], images: readonly string[]) => Promise<void>;
  readonly tier: 'phone' | 'desktop';
  /** keep a resource the library made (a moved geometry, a tinted material, a far form) until the library ends */
  readonly own?: (resource: BufferGeometry | Material) => void;
}

const CATEGORY: Readonly<Record<NonNullable<ModelRow['category']>, ModelCategory>> = {
  buildings: 'buildings', nature: 'nature', creatures: 'creatures', people: 'people', gear: 'gear', props: 'props', cards: 'props',
};
const TURN = Math.PI * 2;

const distance = (value: number | { readonly phone: number; readonly desktop: number }, tier: LibrarySources['tier']): number =>
  typeof value === 'number' ? value : value[tier];

/** The GLB files and images a row draws from. */
export function libraryRowFiles(row: ModelRow): { readonly glbs: string[]; readonly images: string[] } {
  const glbs = new Set<string>(), images = new Set<string>();
  if (row.file !== undefined) glbs.add(row.file);
  for (const lod of row.lods ?? []) if (lod.file !== undefined) glbs.add(lod.file);
  if (row.shadow?.cast === 'proxy' && row.shadow.file !== undefined) glbs.add(row.shadow.file);
  for (const collider of row.colliders ?? []) if (collider.kind === 'mesh') glbs.add(collider.file);
  if (row.far !== undefined) images.add(row.far.file);
  if (row.card?.image !== undefined) images.add(row.card.image);
  return { glbs: [...glbs], images: [...images] };
}

/** Where the loader leaves an object's name as the file wrote it (three renames `Panel.001` to `Panel001`). */
export const GLB_NAME = 'glbName';

/** Whether a mesh, or an object it hangs under, is a part the variant hides, by the file's own names. */
function hidden(mesh: Object3D, parts: Readonly<Record<string, boolean>> | undefined): boolean {
  if (parts === undefined) return false;
  for (let node: Object3D | null = mesh; node !== null; node = node.parent) {
    const authored: unknown = node.userData[GLB_NAME];
    if (parts[typeof authored === 'string' ? authored : node.name] === false) return true;
  }
  return false;
}

/** Turn a geometry's triangles round (a mirrored node's move reverses them; three flips culling by the object's own
 *  transform, which a moved geometry no longer has). */
function reverseWinding(geometry: BufferGeometry): void {
  const index = geometry.getIndex();
  if (index !== null) {
    for (let i = 0; i + 2 < index.count; i += 3) { const b = index.getX(i + 1); index.setX(i + 1, index.getX(i + 2)); index.setX(i + 2, b); }
    index.needsUpdate = true;
    return;
  }
  for (const attribute of Object.values(geometry.attributes)) {
    for (let i = 0; i + 2 < attribute.count; i += 3) for (let c = 0; c < attribute.itemSize; c++) {
      const b = attribute.getComponent(i + 1, c); attribute.setComponent(i + 1, c, attribute.getComponent(i + 2, c)); attribute.setComponent(i + 2, c, b);
    }
    attribute.needsUpdate = true;
  }
}

/** A copy of an attribute in floats (a quantized or normalized GLB attribute moves exactly only as floats). */
function floats(geometry: BufferGeometry, name: string): void {
  const attribute = geometry.getAttribute(name) as BufferAttribute | InterleavedBufferAttribute | undefined;
  if (attribute === undefined || (attribute instanceof BufferAttribute && attribute.array instanceof Float32Array)) return;
  const values = ownedArray(Float32Array, attribute.count * attribute.itemSize, { owner: 'game/model-library', asset: name, kind: 'geometry-cpu' });
  for (let i = 0; i < attribute.count; i++) for (let c = 0; c < attribute.itemSize; c++) values[i * attribute.itemSize + c] = attribute.getComponent(i, c);
  geometry.setAttribute(name, new BufferAttribute(values, attribute.itemSize));
}

const reaches = new WeakMap<object, () => number>();
/** A row's horizontal reach from its origin (m), for the tiles a copy touches: its widest loaded level or far form. */
export function libraryReach(def: ModelDef<LibraryParams>): number { return reaches.get(def)?.() ?? 0; }

/**
 * A row as a model (see the module comment). `id` is `library/<row id>`; the shard's scenes place it by the row's id.
 * Each copy's geometry is the GLB's, moved into the file's root space once (in floats) and shared by every copy, so a
 * library row places `single` or `instanced` (the scene admission says so); merging or batching would pose it in place.
 */
export function libraryModelDef(row: ModelRow, sources: LibrarySources): ModelDef<LibraryParams> {
  const shadow = row.shadow ?? { cast: 'self' as const };
  const variants = new Map((row.variants ?? []).map(variant => [variant.id, variant]));
  const geometries = new Map<Mesh, BufferGeometry>();
  const own = <T extends BufferGeometry | Material>(resource: T): T => { sources.own?.(resource); return resource; };
  const tinted = new Map<string, Material>();
  let shadowOnly: Material | undefined;
  let far: { readonly geometry: BufferGeometry; readonly material: Material } | undefined;

  /** a mesh's geometry in its scene's space, its channels under the names the graph reads */
  const geometryOf = (mesh: Mesh): BufferGeometry => {
    let geometry = geometries.get(mesh);
    if (geometry === undefined) {
      if (mesh instanceof SkinnedMesh || mesh instanceof InstancedMesh) throw new Error(`models/library ${row.id}: ${mesh.name} is skinned or instanced; a library mesh is a plain mesh`);
      mesh.updateWorldMatrix(true, false);
      geometry = own(mesh.geometry.clone());
      for (const name of ['position', 'normal', 'tangent']) floats(geometry, name);
      geometry.applyMatrix4(mesh.matrixWorld);
      if (mesh.matrixWorld.determinant() < 0) {
        reverseWinding(geometry);
        // the mirror flips the bitangent too: a normal map reads it from the tangent's sign
        const tangent = geometry.getAttribute('tangent');
        if (tangent !== undefined && tangent.itemSize === 4) { for (let i = 0; i < tangent.count; i++) tangent.setW(i, -tangent.getW(i)); tangent.needsUpdate = true; }
      }
      for (const channel of row.channels ?? []) {
        const name = libraryChannelAttribute(channel.name).toLowerCase(), attribute = geometry.getAttribute(name);
        if (attribute !== undefined) { geometry.setAttribute(channel.name, attribute); geometry.deleteAttribute(name); }
      }
      geometry.computeBoundingSphere();
      geometries.set(mesh, geometry);
    }
    return geometry;
  };
  /** the material a mesh draws with under a variant: the row's look graph as it is (a graph's patches don't survive a
   *  clone, so a palette never tints one), else the GLB's own, tinted by the palette slot of the GLB material's name */
  const materialOf = (mesh: Mesh, variant: string): Material => {
    const graph = row.material === undefined ? undefined : sources.material?.(row.material);
    if (graph !== undefined) return graph;
    const base = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (base === undefined) throw new Error(`models/library ${row.id}: a mesh with no material`);
    const colour = variants.get(variant)?.palette?.[base.name];
    if (colour === undefined) return base;
    const key = `${variant}\u0000${base.uuid}`;
    let made = tinted.get(key);
    if (made === undefined) {
      made = own(base.clone());
      const tint: unknown = 'color' in made ? made.color : undefined;
      if (tint instanceof Color) tint.setRGB(colour[0], colour[1], colour[2]);
      tinted.set(key, made);
    }
    return made;
  };
  const meshesOf = (file: string | undefined, mesh: string | undefined, part: string): readonly Mesh[] => {
    if (file === undefined) throw new Error(`models/library ${row.id} ${part}: no file`);
    const meshes = sources.meshes(file, mesh);
    if (meshes === undefined) throw new Error(`models/library ${row.id} ${part}: ${file} is not loaded`);
    if (meshes.length === 0) throw new Error(`models/library ${row.id} ${part}: ${file} holds no mesh ${mesh ?? ''}`);
    return meshes;
  };
  const shadowMaterial = (): Material => (shadowOnly ??= own(new MeshBasicMaterial({ colorWrite: false, depthWrite: false, name: `library ${row.id} shadow` })));
  const proxyParts = (): ModelPart[] => {
    if (shadow.cast !== 'proxy') return [];
    const level = shadow.lod === undefined ? undefined : row.lods?.[shadow.lod];
    const meshes = level === undefined ? meshesOf(shadow.file ?? row.file, shadow.mesh, 'shadow proxy') : meshesOf(level.file ?? row.file, level.mesh ?? (level.file === undefined ? row.mesh : undefined), 'shadow proxy');
    return meshes.map(mesh => ({ geometry: geometryOf(mesh), material: shadowMaterial(), castShadow: true, receiveShadow: false }));
  };
  /** one level's parts: its meshes under the variant, casting by the shadow rule, then the proxy */
  const level = (file: string | undefined, mesh: string | undefined, part: string, params: LibraryParams): ModelPart[] => {
    const parts = variants.get(params.variant)?.parts;
    const drawn: ModelPart[] = meshesOf(file, mesh, part).filter(node => !hidden(node, parts))
      .map(node => ({ geometry: geometryOf(node), material: materialOf(node, params.variant), castShadow: shadow.cast === 'self', receiveShadow: true }));
    return [...drawn, ...proxyParts()];
  };
  const farParts = (): ModelPart[] => {
    if (row.far === undefined) return [];
    if (far === undefined) {
      const image = sources.image(row.far.file);
      if (image === undefined) throw new Error(`models/library ${row.id} far: ${row.far.file} is not loaded`);
      far = { geometry: own(cardGeometry(row.far.size)), material: own(farMaterial(image, row.far, row.id)) };
    }
    return [{ geometry: far.geometry, material: far.material, castShadow: false, receiveShadow: false }];
  };
  const cardParts = (): ModelPart[] => {
    const card = row.card;
    if (card === undefined) return [];
    if (far === undefined) {
      const graph = card.material === undefined ? undefined : sources.material?.(card.material);
      const image = card.image === undefined ? undefined : sources.image(card.image);
      // a graph card stands as authored: its graph owns its vertex stage, so it isn't turned here (and the shared look
      // is never patched in place)
      let material: Material;
      if (graph !== undefined) material = graph;
      else if (image !== undefined) material = own(farMaterial(image, { kind: 'card', facing: card.facing === 'fixed' ? undefined : card.facing }, row.id));
      else throw new Error(`models/library ${row.id} card: nothing to show`);
      far = { geometry: own(cardGeometry(card.size)), material };
    }
    // a turning card casts from its proxy only: the shadow pass would see the unturned quad
    const casts = shadow.cast === 'self' && (card.facing === 'fixed' || card.material !== undefined);
    return [{ geometry: far.geometry, material: far.material, castShadow: casts, receiveShadow: false }, ...proxyParts()];
  };

  // the distances are already this tier's: `place` must not scale them again
  const lods = (row.lods ?? []).map((lod, i) => ({
    from: distance(lod.from, sources.tier), tierScaled: false as const,
    build: (_ctx: unknown, params: LibraryParams) => level(lod.file ?? row.file, lod.mesh ?? (lod.file === undefined ? row.mesh : undefined), `lod ${String(i)}`, params),
  }));
  if (row.far !== undefined) lods.push({ from: distance(row.far.from, sources.tier), tierScaled: false as const, build: () => farParts() });
  const files = libraryRowFiles(row);
  const def: ModelDef<LibraryParams> = {
    id: `library/${row.id}`,
    name: row.id,
    category: CATEGORY[row.category ?? 'props'],
    pipeline: 'blender',
    file: row.file ?? row.card?.image ?? row.id,
    defaults: { variant: '' },
    variants: (row.variants ?? []).map(variant => ({ id: variant.id, label: variant.id, params: { variant: variant.id } })),
    prepare: () => sources.load(files.glbs, files.images),
    build: (_ctx, params) => (row.card === undefined ? level(row.file, row.mesh, 'file', params) : cardParts()),
    ...(lods.length === 0 ? {} : { lods }),
    // HD39: no colliders here. The server stands a scene's solids from its bake, so a row's colliders reach play through
    // the placement's own `colliders` (the cook writes them from the row, `libraryCollider`), the one set both sides read
  };
  reaches.set(def, () => {
    const levels: [string | undefined, string | undefined][] = [[row.file, row.mesh], ...(row.lods ?? []).map(lod => [lod.file ?? row.file, lod.mesh ?? (lod.file === undefined ? row.mesh : undefined)] as [string | undefined, string | undefined])];
    for (const [file, mesh] of levels) if (file !== undefined && sources.meshes(file, mesh) !== undefined) for (const node of meshesOf(file, mesh, 'reach')) geometryOf(node);
    let reach = Math.max(row.far === undefined ? 0 : Math.hypot(row.far.size[0] / 2, row.far.size[1]), row.card === undefined ? 0 : Math.hypot(row.card.size[0] / 2, row.card.size[1]));
    for (const geometry of geometries.values()) reach = Math.max(reach, (geometry.boundingSphere?.radius ?? 0) + Math.hypot(geometry.boundingSphere?.center.x ?? 0, geometry.boundingSphere?.center.z ?? 0));
    return reach;
  });
  return def;
}

/** A quad `size` metres, standing on its bottom edge's middle, facing +z. */
function cardGeometry(size: readonly [number, number]): BufferGeometry {
  return new PlaneGeometry(size[0], size[1]).translate(0, size[1] / 2, 0);
}

/** A far form's lit, alpha-cut material over its image, turned to the camera in the vertex shader. */
function farMaterial(image: Texture, far: { readonly kind: 'card' | 'impostor'; readonly facing?: 'camera' | 'upright' | undefined; readonly views?: 'ring' | 'hemisphere' | 'sphere'; readonly grid?: readonly [number, number] }, id: string): Material {
  const material = new MeshStandardMaterial({ map: image, alphaTest: 0.5, roughness: 1, metalness: 0, name: `library ${id} far` });
  const facing = far.kind === 'impostor' ? (far.views === 'ring' ? 'upright' : 'camera') : far.facing;
  // a turned quad keeps its copy's own frame: a regional static merge would fold the copies' origins away
  if (facing !== undefined) material.userData[NO_VIEW_MERGE] = true;
  if (facing !== undefined) faceCamera(material, facing, far.kind === 'impostor' ? { views: far.views ?? 'ring', grid: far.grid ?? [1, 1] } : undefined);
  return material;
}

/**
 * Turn a quad to the camera in its vertex shader, per copy (instanced and batched copies too): `camera` faces it whole,
 * `upright` turns it about +Y only. An impostor also picks its atlas cell from the camera's direction in the copy's own
 * frame. The copy's scale sizes the quad; its lighting normal faces the camera.
 */
function faceCamera(material: Material, facing: 'camera' | 'upright', impostor: { readonly views: 'ring' | 'hemisphere' | 'sphere'; readonly grid: readonly [number, number] } | undefined): void {
  const [columns, rows] = impostor?.grid ?? [1, 1];
  const elevation = impostor?.views === 'sphere' ? '(asin(clamp(wsLocal.y, -1.0, 1.0)) + 1.5707963) / 3.1415927'
    : impostor?.views === 'hemisphere' ? 'max(asin(clamp(wsLocal.y, -1.0, 1.0)), 0.0) / 1.5707963' : '0.0';
  const key = `library-face|${facing}|${impostor === undefined ? '-' : `${impostor.views}|${String(columns)}x${String(rows)}`}`;
  patchShader(material, 'library.face', PATCH_ORDER.decorate, shader => {
    const cell = impostor === undefined ? '' : `
      mat3 wsLinear = mat3(wsWorld);
      vec3 wsLocal = abs(determinant(wsLinear)) > 1e-12 ? normalize(inverse(wsLinear) * wsView) : vec3(0.0, 0.0, 1.0);
      float wsColumn = mod(floor(atan(wsLocal.x, wsLocal.z) / ${TURN.toFixed(7)} * ${columns.toFixed(1)} + 0.5), ${columns.toFixed(1)});
      float wsRow = floor(${elevation} * ${(rows - 1).toFixed(1)} + 0.5);
      #ifdef USE_MAP
        vMapUv = vec2((wsColumn + uv.x) / ${columns.toFixed(1)}, 1.0 - (wsRow + 1.0 - uv.y) / ${rows.toFixed(1)});
      #endif`;
    const turn = facing === 'camera' ? `
      vec4 mvPosition = viewMatrix * vec4(wsCentre, 1.0);
      mvPosition.xy += transformed.xy * wsScale;
      #ifndef FLAT_SHADED
        vNormal = vec3(0.0, 0.0, 1.0);
      #endif` : `
      vec3 wsToCamera = wsView; wsToCamera.y = 0.0;
      wsToCamera = length(wsToCamera) > 1e-5 ? normalize(wsToCamera) : vec3(0.0, 0.0, 1.0);
      vec3 wsAt = wsCentre + vec3(wsToCamera.z, 0.0, -wsToCamera.x) * transformed.x * wsScale.x + vec3(0.0, transformed.y * wsScale.y, 0.0);
      vec4 mvPosition = viewMatrix * vec4(wsAt, 1.0);
      #ifndef FLAT_SHADED
        vNormal = normalize((viewMatrix * vec4(wsToCamera, 0.0)).xyz);
      #endif`;
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      mat4 wsCopy = mat4(1.0);
      #ifdef USE_BATCHING
        wsCopy = batchingMatrix;
      #endif
      #ifdef USE_INSTANCING
        wsCopy = instanceMatrix * wsCopy;
      #endif
      mat4 wsWorld = modelMatrix * wsCopy;
      vec3 wsCentre = (wsWorld * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vec2 wsScale = vec2(length(wsWorld[0].xyz), length(wsWorld[1].xyz));
      // towards the camera: from the copy to its eye, or the view's own axis for an orthographic camera
      vec3 wsView = isOrthographic ? normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])) : normalize(cameraPosition - wsCentre);${cell}${turn}
      gl_Position = projectionMatrix * mvPosition;`);
  }, { key: prior => `${prior}|${key}`, pureKey: true });
}

const UP = new Vector3(0, 1, 0);
/** A row's collider as the registry takes it. A mesh collider is its mesh's triangles, in the row's space. */
export function libraryCollider(collider: ModelCollider, id: string, sources: Pick<LibrarySources, 'meshes'>): ColliderSpec[] {
  switch (collider.kind) {
    case 'box': return [{ kind: 'box', x: collider.centre[0], y: collider.centre[1], z: collider.centre[2], hx: collider.half[0], hy: collider.half[1], hz: collider.half[2], ...(collider.yaw === undefined ? {} : { yaw: collider.yaw }) }];
    case 'sphere': return [{ kind: 'ball', x: collider.centre[0], y: collider.centre[1], z: collider.centre[2], radius: collider.radius }];
    case 'capsule': {
      const from = new Vector3(...collider.from), to = new Vector3(...collider.to), axis = to.clone().sub(from), length = axis.length();
      const mid = from.add(to).multiplyScalar(0.5);
      if (length < 1e-6) return [{ kind: 'ball', x: mid.x, y: mid.y, z: mid.z, radius: collider.radius }];
      const rot = new Quaternion().setFromUnitVectors(UP, axis.divideScalar(length));
      return [{ kind: 'capsule', x: mid.x, y: mid.y, z: mid.z, halfHeight: length / 2, radius: collider.radius, rot: { x: rot.x, y: rot.y, z: rot.z, w: rot.w } }];
    }
    case 'mesh': {
      const meshes = sources.meshes(collider.file, collider.mesh);
      if (meshes === undefined) throw new Error(`models/library ${id} collider: ${collider.file} is not loaded`);
      if (meshes.length === 0) throw new Error(`models/library ${id} collider: ${collider.file} holds no mesh ${collider.mesh ?? ''}`);
      return meshes.map(mesh => trimeshOf(mesh));
    }
    default: return [];
  }
}

function trimeshOf(mesh: Mesh): ColliderSpec {
  mesh.updateWorldMatrix(true, false);
  const position = mesh.geometry.getAttribute('position'), at = new Vector3(), world = new Matrix4().copy(mesh.matrixWorld);
  const label = { owner: 'game/model-library', asset: 'collider', kind: 'geometry-cpu' } as const;
  const vertices = ownedArray(Float32Array, position.count * 3, label);
  for (let i = 0; i < position.count; i++) { at.fromBufferAttribute(position, i).applyMatrix4(world); vertices.set([at.x, at.y, at.z], i * 3); }
  const index = mesh.geometry.getIndex();
  const indices = ownedArray(Uint32Array, index === null ? position.count : index.count, label);
  for (let i = 0; i < indices.length; i++) indices[i] = index === null ? i : index.getX(i);
  return { kind: 'trimesh', x: 0, y: 0, z: 0, vertices, indices };
}

/** A row's lights in its own space, for the owner of light points. */
export function libraryLights(row: ModelRow): NonNullable<ModelRow['lights']> { return row.lights ?? []; }

/** A socket's place in the row's space (its bone's, when it names one, is the rig's to resolve), or undefined. */
export function librarySocket(row: ModelRow, id: string): { readonly at: readonly [number, number, number]; readonly yaw: number; readonly bone?: string } | undefined {
  const socket = row.sockets?.find(entry => entry.id === id);
  return socket === undefined ? undefined : { at: socket.at, yaw: socket.yaw ?? 0, ...(socket.bone === undefined ? {} : { bone: socket.bone }) };
}
