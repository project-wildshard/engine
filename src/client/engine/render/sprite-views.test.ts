import { expect, test, vi } from 'vitest';
import { BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, type WebGLRenderer } from 'three';
import { bakeSpriteViews } from './spriteViews';

test('a hidden warm shot submits its rig without a precise vertex walk', () => {
  const parent = new Group(), rig = new Mesh(new BoxGeometry(2, 4, 1), new MeshBasicMaterial());
  parent.add(rig); rig.position.set(9, 1, -7);
  const vertices = vi.spyOn(rig, 'getVertexPosition');
  const draw = vi.fn();
  const renderer = {
    autoClear: true, getClearColor: () => new Color(1, 1, 1), getClearAlpha: () => 1,
    getRenderTarget: () => null, getScissorTest: () => false, clear: vi.fn(),
    setRenderTarget: vi.fn(), setClearColor: vi.fn(), setScissorTest: vi.fn(),
    render: () => { draw(rig.frustumCulled); },
  } as unknown as WebGLRenderer;
  const warm = bakeSpriteViews(renderer, rig, { views: 1, size: 4, warmFrame: { y: 1, half: 3 } });
  expect(vertices).not.toHaveBeenCalled();
  expect(draw.mock.calls).toEqual([[false]]);
  expect(rig.frustumCulled).toBe(true);
  expect(rig.parent).toBe(parent);
  expect(rig.position.toArray()).toEqual([9, 1, -7]);
  const visible = bakeSpriteViews(renderer, rig, { views: 2, size: 16 });
  expect(vertices).toHaveBeenCalled();
  expect(draw.mock.calls).toEqual([[false], [true], [true]]);
  expect(visible.width).toBeCloseTo(4.2);
  warm.texture.dispose(); visible.texture.dispose();
});

test('TP14: the precise box skins each bone once, the same box three walks vertex by vertex', async () => {
  const { Bone, Skeleton, SkinnedMesh, Float32BufferAttribute, Uint16BufferAttribute, CylinderGeometry, Box3 } = await import('three');
  const { preciseBox } = await import('./spriteViews');
  const geometry = new CylinderGeometry(0.5, 0.8, 4, 24, 16), position = geometry.getAttribute('position');
  const index: number[] = [], weight: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const t = (position.getY(i) + 2) / 4;
    index.push(0, 1, 2, 0); weight.push(1 - t, t * 0.7, t * 0.3, 0);
  }
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4));
  const root = new Bone(), mid = new Bone(), tip = new Bone();
  root.add(mid); mid.add(tip); mid.position.y = 2; tip.position.y = 1.5;
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  mesh.add(root); mesh.position.set(3, -1, 2); mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton([root, mid, tip]));
  // posed after the bind, under a turned parent, beside a plain child mesh
  mid.rotation.set(0.4, 0.2, -0.7); tip.rotation.z = 1.1; root.position.x = 0.3;
  const parent = new Group(); parent.add(mesh); parent.rotation.y = 0.8; parent.scale.setScalar(1.3);
  const plain = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial()); plain.position.set(0, 6, 0); mesh.add(plain);
  parent.updateMatrixWorld(true);
  const three = new Box3().setFromObject(parent, true), ours = preciseBox(parent);
  for (const [a, b] of [[ours.min, three.min], [ours.max, three.max]] as const) {
    expect(a.x).toBeCloseTo(b.x, 5); expect(a.y).toBeCloseTo(b.y, 5); expect(a.z).toBeCloseTo(b.z, 5);
  }
  const skinned = vi.spyOn(mesh, 'getVertexPosition');
  preciseBox(parent);
  expect(skinned).not.toHaveBeenCalled();
});
