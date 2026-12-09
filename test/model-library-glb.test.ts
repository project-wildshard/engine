// HOST-AUDIT HA11: a model library's GLBs hold the meshes, vertex channels and socket bones their rows name.
import { describe, expect, test } from 'vitest';
import type { ModelLibrary } from '@wildshard/format/modelLibrary';
import { glbDocument, libraryChannelAttribute, modelLibraryGlbErrors } from '../src/shared/game/models/libraryGlb';

/** A GLB with this JSON chunk and no BIN. */
function glb(json: object): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json)), length = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(20 + length), view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, out.length, true);
  view.setUint32(12, length, true); view.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20); out.set(text, 20);
  return out;
}

const HUT = glb({
  scenes: [{ nodes: [0, 1, 2, 3] }],
  nodes: [{ name: 'body', mesh: 0 }, { name: 'far', mesh: 1 }, { name: 'Hand' }, { name: 'Root' }],
  meshes: [{ name: 'body-mesh', primitives: [{ attributes: { POSITION: 0, _SWAY: 1 } }] }, { primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ type: 'VEC3', count: 8 }, { type: 'SCALAR', count: 8 }],
  skins: [{ joints: [2] }],
});
const files = new Map([['hut.glb', HUT], ['card.png', new Uint8Array(24).fill(0x89)], ['proxy.glb', glb({ scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ name: 'p', primitives: [] }] })],
  ['group.glb', glb({ scenes: [{ nodes: [0, 3] }], nodes: [{ name: 'house', children: [1, 2] }, { name: 'wall', mesh: 0 }, { name: 'roof', mesh: 1 }, { name: 'rig', mesh: 0, skin: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, _SWAY: 1 } }] }, { primitives: [{ attributes: { POSITION: 0, _SWAY: 2 } }] }],
    accessors: [{ type: 'VEC3', count: 8 }, { type: 'SCALAR', count: 8 }, { type: 'SCALAR', count: 4 }], skins: [{ joints: [0] }] })]]);
const errors = (models: ModelLibrary['models']): string[] => modelLibraryGlbErrors({ models }, file => files.get(file));

describe('model library GLB checks', () => {
  test('a channel rides its underscore attribute', () => {
    expect(libraryChannelAttribute('aSway')).toBe('_SWAY');
    expect(libraryChannelAttribute('aWindMask')).toBe('_WINDMASK');
  });

  test('a well-formed row passes', () => {
    expect(errors([{ id: 'hut', file: 'hut.glb', mesh: 'body', channels: [{ name: 'aSway', size: 1 }],
      sockets: [{ id: 'hand', at: [0, 1, 0], bone: 'Hand' }], shadow: { cast: 'proxy', file: 'proxy.glb' },
      colliders: [{ kind: 'mesh', file: 'proxy.glb', mesh: 'p' }] }])).toEqual([]);
  });

  test('a mesh is found by its node name or its own name', () => {
    expect(errors([{ id: 'a', file: 'hut.glb', mesh: 'body-mesh' }])).toEqual([]);
    expect(errors([{ id: 'a', file: 'hut.glb', mesh: 'roof' }])).toEqual(['models/library a file: hut.glb holds no mesh named roof']);
  });

  test('a lod, proxy or collider naming a missing mesh is refused', () => {
    expect(errors([{ id: 'a', file: 'hut.glb', lods: [{ from: 30, mesh: 'gone' }], shadow: { cast: 'proxy', mesh: 'gone2' },
      colliders: [{ kind: 'mesh', file: 'proxy.glb', mesh: 'x' }] }])).toEqual([
      'models/library a lod 0: hut.glb holds no mesh named gone',
      'models/library a shadow proxy: hut.glb holds no mesh named gone2',
      'models/library a collider 0: proxy.glb holds no mesh named x',
    ]);
  });

  test('a declared channel every drawn primitive lacks, or carries at another width, is refused', () => {
    expect(errors([{ id: 'a', file: 'hut.glb', channels: [{ name: 'aSway', size: 2 }] }])).toEqual([
      'models/library a file mesh body-mesh primitive 0 carries aSway (_SWAY) 1 wide, not 2',
      'models/library a file mesh 1 primitive 0 lacks vertex channel aSway (_SWAY)',
    ]);
    // the named mesh only
    expect(errors([{ id: 'a', file: 'hut.glb', mesh: 'body', channels: [{ name: 'aSway', size: 1 }] }])).toEqual([]);
    // a lod draws with the row's material, so it carries the channels too
    expect(errors([{ id: 'a', file: 'hut.glb', mesh: 'body', channels: [{ name: 'aSway', size: 1 }], lods: [{ from: 40, mesh: 'far' }] }]))
      .toEqual(['models/library a lod 0 mesh 1 primitive 0 lacks vertex channel aSway (_SWAY)']);
  });

  test('a group name picks every mesh under it, and their channels are checked one value per vertex', () => {
    expect(errors([{ id: 'g', file: 'group.glb', mesh: 'house', channels: [{ name: 'aSway', size: 1 }] }]))
      .toEqual(['models/library g file mesh 1 primitive 0 carries aSway (_SWAY) for 4 vertices, not its 8']);
    expect(errors([{ id: 'g', file: 'group.glb', mesh: 'wall', channels: [{ name: 'aSway', size: 1 }] }])).toEqual([]);
  });

  test('a skinned mesh, and two channels on one attribute, are refused', () => {
    expect(errors([{ id: 'g', file: 'group.glb', mesh: 'rig' }])).toEqual(['models/library g file: group.glb node rig is skinned; a library mesh is a plain mesh']);
    expect(errors([{ id: 'g', file: 'group.glb', mesh: 'wall', channels: [{ name: 'aSway', size: 1 }, { name: 'aSWAY', size: 1 }] }])[0])
      .toBe('models/library g file: vertex channels aSway and aSWAY both ride _SWAY');
  });

  test('a second scene, or a primitive of points or lines, is refused', () => {
    files.set('two.glb', glb({ scenes: [{ nodes: [0] }, { nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [] }] }));
    files.set('lines.glb', glb({ scenes: [{ nodes: [0] }], nodes: [{ name: 'l', mesh: 0 }], meshes: [{ primitives: [{ mode: 1 }] }] }));
    files.set('morph.glb', glb({ scenes: [{ nodes: [0] }], nodes: [{ name: 'm', mesh: 0 }], meshes: [{ primitives: [{ targets: [{}] }] }] }));
    expect(errors([{ id: 'a', file: 'two.glb' }, { id: 'b', file: 'lines.glb' }, { id: 'c', file: 'morph.glb' }])).toEqual([
      'models/library a file: two.glb holds 2 scenes; a library file holds one',
      'models/library b file: lines.glb node l draws points or lines; a library mesh is a plain mesh',
      'models/library c file: morph.glb node m has morph targets; a library mesh is a plain mesh',
    ]);
  });

  test('a socket bone must be a skin joint', () => {
    expect(errors([{ id: 'a', file: 'hut.glb', sockets: [{ id: 's', at: [0, 0, 0], bone: 'Root' }] }]))
      .toEqual(['models/library a socket s: hut.glb has no skin joint named Root']);
  });

  test('a file that is not a GLB is refused once per part, and a file not at hand is left to the name check', () => {
    expect(errors([{ id: 'a', file: 'card.png' }, { id: 'b', file: 'absent.glb' }])).toEqual(['models/library a file: card.png is not a GLB (no glTF magic)']);
    expect(glbDocument(new Uint8Array(8))).toBe('is shorter than a GLB header');
    const short = glb({}); new DataView(short.buffer).setUint32(8, 4, true);
    expect(glbDocument(short)).toBe('has a GLB length that differs from its bytes');
  });
});
