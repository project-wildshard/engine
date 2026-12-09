// @vitest-environment happy-dom
// HOST-AUDIT HA11: a models/library row draws as an ordinary model: its levels, far form, shadow rule, channels,
// variants and colliders.
import { describe, expect, test } from 'vitest';
import { BoxGeometry, BufferAttribute, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, Texture, type Object3D } from 'three';
import type { ModelRow } from '@wildshard/format/modelLibrary';
import { modelContext, type ModelPart } from '@wildshard/engine/models/model';
import { place } from '@wildshard/engine/models/place';
import { Rng } from '@wildshard/format/seededRng';
import { libraryCollider, libraryModelDef, libraryReach, libraryRowFiles, type LibrarySources } from './modelLibraryDraw';

function isInstanced(node: Object3D): node is InstancedMesh { return node instanceof InstancedMesh; }

function hut(): Group {
  const root = new Group(), wood = new MeshStandardMaterial({ name: 'wood' }), roof = new MeshStandardMaterial({ name: 'roof' });
  const body = new Mesh(new BoxGeometry(2, 2, 2), wood); body.name = 'body';
  body.geometry.setAttribute('_sway', new BufferAttribute(new Float32Array(body.geometry.getAttribute('position').count), 1));
  const top = new Mesh(new BoxGeometry(2, 0.5, 2), roof); top.name = 'roof'; top.position.y = 1.25; body.add(top);
  const low = new Mesh(new BoxGeometry(2, 2, 2), wood); low.name = 'low';
  const proxy = new Mesh(new BoxGeometry(1, 1, 1), wood); proxy.name = 'proxy';
  root.add(body, low, proxy);
  return root;
}
const sources = (loaded: string[] = []): LibrarySources => {
  const scenes = new Map<string, Object3D>([['hut.glb', hut()]]), image = new Texture();
  const meshes = (file: string, name: string | undefined): Mesh[] | undefined => {
    const root = scenes.get(file), out: Mesh[] = [];
    if (root === undefined) return undefined;
    (name === undefined ? root : root.getObjectByName(name))?.traverse(node => { if (node instanceof Mesh) out.push(node as Mesh); });
    return out;
  };
  return { meshes, image: file => (file.endsWith('.png') ? image : undefined), tier: 'desktop',
    load: (glbs, images) => { loaded.push(...glbs, ...images); return Promise.resolve(); } };
};
const ROW: ModelRow = { id: 'hut', category: 'buildings', file: 'hut.glb', mesh: 'body', channels: [{ name: 'aSway', size: 1 }],
  lods: [{ from: { phone: 20, desktop: 40 }, mesh: 'low' }], far: { kind: 'card', from: 120, file: 'hut-far.png', size: [3, 4], facing: 'upright' },
  shadow: { cast: 'proxy', mesh: 'proxy' }, variants: [{ id: 'red', palette: { roof: [1, 0, 0] }, parts: { roof: false } }],
  colliders: [{ kind: 'box', centre: [0, 1, 0], half: [1, 1, 1] }, { kind: 'capsule', from: [0, 0, 0], to: [0, 2, 0], radius: 0.3 }] };
const build = (row: ModelRow, variant = ''): readonly ModelPart[] => libraryModelDef(row, sources()).build(modelContext(null), { variant }, new Rng(1)) as readonly ModelPart[];

describe('models/library rows draw as models', () => {
  test('a row loads its GLBs and images', async () => {
    const loaded: string[] = [];
    await libraryModelDef(ROW, sources(loaded)).prepare?.();
    expect(loaded).toEqual(['hut.glb', 'hut-far.png']);
    expect(libraryRowFiles({ id: 'c', file: 'a.glb', colliders: [{ kind: 'mesh', file: 'c.glb' }], shadow: { cast: 'proxy', file: 'p.glb' } }).glbs).toEqual(['a.glb', 'p.glb', 'c.glb']);
  });

  test('the near level draws the named mesh and what hangs under it, its channel renamed, and casts through the proxy', () => {
    const parts = build(ROW);
    expect(parts).toHaveLength(3);
    expect(parts[0]?.geometry.getAttribute('aSway')).toBeDefined();
    expect(parts[0]?.geometry.getAttribute('_sway')).toBeUndefined();
    expect(parts.slice(0, 2).every(part => part.castShadow === false)).toBe(true);
    const proxy = parts[2];
    expect(proxy?.castShadow).toBe(true);
    expect(proxy?.material).toBeInstanceOf(MeshBasicMaterial);
    expect(proxy?.material.colorWrite).toBe(false);
    // the roof's geometry is moved into the row's space once
    expect(parts[1]?.geometry.boundingSphere?.center.y).toBeCloseTo(1.25);
    expect(build(ROW)[0]?.geometry).not.toBe(parts[0]?.geometry); // one def per build here; a def shares its own
  });

  test('a variant hides its parts and tints its palette slots', () => {
    const def = libraryModelDef({ ...ROW, variants: [{ id: 'red', palette: { wood: [1, 0, 0] } }, { id: 'bare', parts: { roof: false } }] }, sources());
    const plain = def.build(modelContext(null), { variant: '' }, new Rng(1)) as readonly ModelPart[];
    const red = def.build(modelContext(null), { variant: 'red' }, new Rng(1)) as readonly ModelPart[];
    const bare = def.build(modelContext(null), { variant: 'bare' }, new Rng(1)) as readonly ModelPart[];
    expect(red[0]?.material).not.toBe(plain[0]?.material);
    const tint = red[0]?.material;
    expect(tint instanceof MeshStandardMaterial ? [tint.color.r, tint.color.g] : []).toEqual([1, 0]);
    expect(red[1]?.material).toBe(plain[1]?.material);
    expect(red[0]?.geometry).toBe(plain[0]?.geometry);
    expect(bare).toHaveLength(2);
    expect(def.variants?.map(variant => variant.params)).toEqual([{ variant: 'red' }, { variant: 'bare' }]);
  });

  test('levels stand at the tier distance, then the far card', () => {
    const def = libraryModelDef(ROW, sources());
    expect(def.lods?.map(lod => lod.from)).toEqual([40, 120]);
    expect(def.lods?.every(lod => lod.tierScaled === false)).toBe(true);
    expect(libraryModelDef(ROW, { ...sources(), tier: 'phone' }).lods?.map(lod => lod.from)).toEqual([20, 120]);
    const far = def.lods?.[1]?.build(modelContext(null), { variant: '' }, new Rng(1)) ?? [];
    expect(far).toHaveLength(1);
    expect(far[0]?.castShadow).toBe(false);
    far[0]?.geometry.computeBoundingBox();
    expect(far[0]?.geometry.boundingBox?.min.y).toBeCloseTo(0);
    expect(far[0]?.geometry.boundingBox?.max.y).toBeCloseTo(4);
  });

  test('colliders keep their shapes for the cook; the model registers none itself (HD39)', () => {
    expect(libraryModelDef(ROW, sources()).colliders).toBeUndefined();
    expect((ROW.colliders ?? []).flatMap(collider => libraryCollider(collider, 'hut', sources()))).toEqual([
      { kind: 'box', x: 0, y: 1, z: 0, hx: 1, hy: 1, hz: 1 },
      { kind: 'capsule', x: 0, y: 1, z: 0, halfHeight: 1, radius: 0.3, rot: { x: 0, y: 0, z: 0, w: 1 } },
    ]);
    expect(libraryCollider({ kind: 'capsule', from: [1, 1, 1], to: [1, 1, 1], radius: 0.5 }, 'hut', sources())).toEqual([{ kind: 'ball', x: 1, y: 1, z: 1, radius: 0.5 }]);
    expect(() => libraryCollider({ kind: 'mesh', file: 'hut.glb', mesh: 'nope' }, 'hut', sources())).toThrow(/holds no mesh/u);
    const [mesh] = libraryCollider({ kind: 'mesh', file: 'hut.glb', mesh: 'proxy' }, 'hut', sources());
    expect(mesh?.kind).toBe('trimesh');
  });

  test('a card row draws one quad; a turning card casts only through its proxy', () => {
    const parts = build({ id: 'reed', card: { image: 'reed.png', size: [1, 2], facing: 'upright' } });
    expect(parts).toHaveLength(1);
    expect(parts[0]?.castShadow).toBe(false);
    const proxied = build({ id: 'reed', card: { image: 'reed.png', size: [1, 2], facing: 'upright' }, shadow: { cast: 'proxy', file: 'hut.glb', mesh: 'proxy' } });
    expect(proxied.map(part => part.castShadow)).toEqual([false, true]);
  });

  test('a mirrored node keeps its faces outward; a part toggle reads the file\'s own names', () => {
    const scene = new Group(), mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    mesh.name = 'Panel001'; mesh.userData['glbName'] = 'Panel.001'; mesh.scale.x = -1; scene.add(mesh);
    const first = mesh.geometry.getIndex()?.getX(1);
    const src: LibrarySources = { meshes: () => [mesh], image: () => undefined, tier: 'desktop', load: () => Promise.resolve() };
    const def = libraryModelDef({ id: 'm', file: 'm.glb', variants: [{ id: 'bare', parts: { 'Panel.001': false } }] }, src);
    const parts = def.build(modelContext(null), { variant: '' }, new Rng(1)) as readonly ModelPart[];
    expect(parts[0]?.geometry.getIndex()?.getX(2)).toBe(first);
    expect(def.build(modelContext(null), { variant: 'bare' }, new Rng(1))).toEqual([]);
  });

  test('a row reaches as far as its widest level or far form', () => {
    const def = libraryModelDef(ROW, sources());
    expect(libraryReach(def)).toBeGreaterThan(Math.hypot(1.5, 4) - 1e-6);
  });

  test('a variant palette never tints a look graph', () => {
    const graph = new MeshStandardMaterial({ name: 'graph' });
    const def = libraryModelDef({ ...ROW, material: 'stone', variants: [{ id: 'red', palette: { wood: [1, 0, 0] } }] }, { ...sources(), material: () => graph });
    const red = def.build(modelContext(null), { variant: 'red' }, new Rng(1)) as readonly ModelPart[];
    expect(red[0]?.material).toBe(graph);
  });

  test('two hundred copies of a three-part row are three instanced draws', () => {
    const { lods: _lods, far: _far, ...near } = ROW;
    const def = libraryModelDef(near, sources());
    const copies = Array.from({ length: 200 }, (_, i) => ({ x: (i % 20) * 4, y: 0, z: Math.floor(i / 20) * 4 }));
    const placed = place(def, copies, { ctx: modelContext(null), draw: 'instanced', registry: null, cull: {} });
    const draws: InstancedMesh[] = [];
    placed.object.traverse(node => { if (isInstanced(node)) draws.push(node); });
    expect(draws).toHaveLength(3);
    expect(draws.every(draw => draw.instanceMatrix.count === 200)).toBe(true);
  });
});
