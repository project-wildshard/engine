import type { ModelLibrary, ModelRow } from '@wildshard/format/modelLibrary';

/**
 * HOST-AUDIT HA11 (G6): the byte checks a `models/library` row's GLBs pass at admission. The row's names are promises
 * about the file: the mesh it draws (`mesh`, a lod's or a proxy's or a mesh collider's) is a mesh in that file, its
 * declared vertex channels ride every primitive it draws at their width, and a socket's `bone` is a joint of a skin in
 * the row's GLB. A file that breaks one is refused by name here, never found broken in the middle of a draw.
 *
 * A vertex channel `aName` (what a graph's `attribute` node reads) is the glTF custom attribute `_NAME`: glTF wants a
 * custom attribute to start with an underscore, and `_SWAY` is the channel the format's sway already names.
 */

const GLB_MAGIC = 0x46546c67, GLB_VERSION = 2, JSON_CHUNK = 0x4e4f534a, HEADER = 20;
/** glTF accessor types by their component count. */
const WIDTHS: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** The parts of a glTF document the checks read. */
interface GlbDocument {
  readonly nodes?: readonly { readonly name?: string; readonly mesh?: number }[];
  readonly meshes?: readonly { readonly name?: string; readonly primitives?: readonly { readonly attributes?: Readonly<Record<string, number>> }[] }[];
  readonly accessors?: readonly { readonly type?: string }[];
  readonly skins?: readonly { readonly joints?: readonly number[] }[];
}

/** A GLB's JSON chunk, or why the bytes are not a GLB. */
export function glbDocument(bytes: Uint8Array): GlbDocument | string {
  if (bytes.byteLength < HEADER) return 'is shorter than a GLB header';
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) return 'is not a GLB (no glTF magic)';
  if (view.getUint32(4, true) !== GLB_VERSION) return 'is not a glTF 2 GLB';
  if (view.getUint32(8, true) !== bytes.byteLength) return 'has a GLB length that differs from its bytes';
  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== JSON_CHUNK || HEADER + length > bytes.byteLength) return 'has no JSON chunk first';
  try {
    const json: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(HEADER, HEADER + length)));
    if (typeof json !== 'object' || json === null || Array.isArray(json)) return 'has a JSON chunk that is not an object';
    return json;
  } catch {
    return 'has a JSON chunk that does not parse';
  }
}

/** The glTF attribute a declared vertex channel rides: `aSway` is `_SWAY`. */
export function libraryChannelAttribute(channel: string): string {
  return `_${channel.slice(1).toUpperCase()}`;
}

/** The meshes (indices) a name picks in a document: a node of that name's mesh, else a mesh of that name. All of them
 *  when no name is given. Empty: the name picks nothing. */
function meshesNamed(doc: GlbDocument, name: string | undefined): number[] {
  const meshes = doc.meshes ?? [];
  if (name === undefined) return meshes.map((_, i) => i);
  const byNode = (doc.nodes ?? []).flatMap(node => node.name === name && typeof node.mesh === 'number' && meshes[node.mesh] !== undefined ? [node.mesh] : []);
  if (byNode.length > 0) return [...new Set(byNode)];
  return meshes.flatMap((mesh, i) => (mesh.name === name ? [i] : []));
}

/** Whether `bone` names a node that is a joint of some skin. */
function isJoint(doc: GlbDocument, bone: string): boolean {
  const joints = new Set((doc.skins ?? []).flatMap(skin => skin.joints ?? []));
  return (doc.nodes ?? []).some((node, i) => node.name === bone && joints.has(i));
}

/** What a set of drawn meshes gets wrong against the row's channels. */
function channelErrors(doc: GlbDocument, meshes: readonly number[], channels: NonNullable<ModelRow['channels']>, at: string): string[] {
  const errors: string[] = [];
  for (const channel of channels) {
    const attribute = libraryChannelAttribute(channel.name);
    for (const index of meshes) {
      const mesh = doc.meshes?.[index];
      for (const [p, primitive] of (mesh?.primitives ?? []).entries()) {
        const accessor = primitive.attributes?.[attribute];
        const width = accessor === undefined ? undefined : WIDTHS[doc.accessors?.[accessor]?.type ?? ''];
        const where = `${at} mesh ${mesh?.name ?? String(index)} primitive ${String(p)}`;
        if (accessor === undefined) errors.push(`${where} lacks vertex channel ${channel.name} (${attribute})`);
        else if (width !== channel.size) errors.push(`${where} carries ${channel.name} (${attribute}) ${String(width ?? 'of no type')} wide, not ${String(channel.size)}`);
      }
    }
  }
  return errors;
}

/**
 * Every way a library's GLBs break what their rows say. `bytesOf` gives a product file's bytes by name (undefined: not
 * at hand, which the name check in the folder already refuses). Cards' images and far forms are images, not GLBs, and
 * are not read here.
 */
export function modelLibraryGlbErrors(library: Pick<ModelLibrary, 'models'>, bytesOf: (file: string) => Uint8Array | undefined): string[] {
  const docs = new Map<string, GlbDocument | string | undefined>();
  const read = (file: string): GlbDocument | string | undefined => {
    if (!docs.has(file)) { const bytes = bytesOf(file); docs.set(file, bytes === undefined ? undefined : glbDocument(bytes)); }
    return docs.get(file);
  };
  const errors: string[] = [];
  for (const row of library.models) {
    const at = (part: string): string => `models/library ${row.id} ${part}`;
    /** A GLB a part names and the meshes it picks there; undefined when the file is not at hand or broken (said once). */
    const pick = (part: string, file: string | undefined, mesh: string | undefined): { doc: GlbDocument; meshes: number[] } | undefined => {
      if (file === undefined) return undefined;
      const doc = read(file);
      if (doc === undefined) return undefined;
      if (typeof doc === 'string') { errors.push(`${at(part)}: ${file} ${doc}`); return undefined; }
      const meshes = meshesNamed(doc, mesh);
      if (meshes.length === 0) { errors.push(mesh === undefined ? `${at(part)}: ${file} holds no mesh` : `${at(part)}: ${file} holds no mesh named ${mesh}`); return undefined; }
      return { doc, meshes };
    };
    const own = pick('file', row.file, row.mesh);
    const channels = row.channels ?? [];
    if (own !== undefined && channels.length > 0) errors.push(...channelErrors(own.doc, own.meshes, channels, at('file')));
    for (const [i, lod] of (row.lods ?? []).entries()) {
      const level = pick(`lod ${String(i)}`, lod.file ?? row.file, lod.mesh ?? (lod.file === undefined ? row.mesh : undefined));
      if (level !== undefined && channels.length > 0) errors.push(...channelErrors(level.doc, level.meshes, channels, at(`lod ${String(i)}`)));
    }
    if (row.shadow?.cast === 'proxy' && row.shadow.lod === undefined) pick('shadow proxy', row.shadow.file ?? row.file, row.shadow.mesh);
    for (const [i, collider] of (row.colliders ?? []).entries()) if (collider.kind === 'mesh') pick(`collider ${String(i)}`, collider.file, collider.mesh);
    const bones = (row.sockets ?? []).filter(socket => socket.bone !== undefined);
    if (bones.length > 0 && row.file !== undefined) {
      const doc = read(row.file);
      if (typeof doc === 'object') for (const socket of bones) if (!isJoint(doc, socket.bone ?? '')) errors.push(`${at(`socket ${socket.id}`)}: ${row.file} has no skin joint named ${socket.bone ?? ''}`);
    }
  }
  return errors;
}
