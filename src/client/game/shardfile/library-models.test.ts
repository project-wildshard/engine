// @vitest-environment happy-dom
// HOST-AUDIT HA11: the drawn meshes are the ones admission checked, picked by the file's own names.
import { expect, test } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import type { GLTFReference } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadedMeshes, type LoadedGlb } from './libraryModels';

test('a node name picks its mesh and the primitives a multi-primitive mesh became; three\'s renames do not matter', () => {
  const material = new MeshBasicMaterial(), scene = new Group(), associations = new Map<unknown, GLTFReference>();
  // node 0 "body.001" (three renames it): a two-primitive mesh, so a group of two meshes; node 1 "roof" under it
  const body = new Group(); body.name = 'body001';
  const a = new Mesh(new BoxGeometry(), material), b = new Mesh(new BoxGeometry(), material);
  const roof = new Mesh(new BoxGeometry(), material); roof.name = 'roof';
  body.add(a, b, roof); scene.add(body);
  associations.set(body, { meshes: 0, nodes: 0 }); associations.set(a, { meshes: 0, primitives: 0 }); associations.set(b, { meshes: 0, primitives: 1 });
  associations.set(roof, { meshes: 1, primitives: 0, nodes: 1 });
  const json = { scenes: [{ nodes: [0] }], nodes: [{ name: 'body.001', mesh: 0, children: [1] }, { name: 'roof', mesh: 1 }], meshes: [{ name: 'm0' }, { name: 'm1' }] };
  const file: LoadedGlb = { scene, parser: { json, associations } };
  expect(loadedMeshes(file, 'body.001')).toEqual([a, b, roof]);
  expect(loadedMeshes(file, 'roof')).toEqual([roof]);
  expect(loadedMeshes(file, 'm1')).toEqual([roof]);
  expect(loadedMeshes(file, 'body001')).toEqual([]);
  expect(loadedMeshes(file, undefined)).toEqual([a, b, roof]);
});

test('a node with a camera keeps its primitives a level down; its authored name rides userData', () => {
  const material = new MeshBasicMaterial(), scene = new Group(), associations = new Map<unknown, GLTFReference>();
  const node = new Group(), held = new Group(), a = new Mesh(new BoxGeometry(), material), b = new Mesh(new BoxGeometry(), material);
  held.add(a, b); node.add(held); scene.add(node);
  associations.set(node, { nodes: 0 }); associations.set(held, { meshes: 0 }); associations.set(a, { meshes: 0, primitives: 0 }); associations.set(b, { meshes: 0, primitives: 1 });
  const file: LoadedGlb = { scene, parser: { json: { scenes: [{ nodes: [0] }], nodes: [{ name: 'Panel.001', mesh: 0, camera: 0 }], meshes: [{}] }, associations } };
  expect(loadedMeshes(file, 'Panel.001')).toEqual([a, b]);
  expect(node.userData['glbName']).toBe('Panel.001');
});
