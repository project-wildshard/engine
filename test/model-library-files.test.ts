// HOST-AUDIT HA11: a checked folder admits `models/library` only when every file its rows name is a product file.
import { expect, test } from 'vitest';
import { fixtureFolderFile } from './fixtures/folderFile';
import { emptyShardfile } from '../src/shared/host/author';
import type { ModelLibrary } from '@wildshard/format/modelLibrary';
import { createShardFolder, modelLibraryFiles } from '../src/shared/game/shardfile/shardFolder';

const LIBRARY: Pick<ModelLibrary, 'models'> = { models: [
  { id: 'hut', file: 'models/hut.glb', lods: [{ from: 40, file: 'models/hut-lo.glb' }, { from: 80, mesh: 'far' }],
    far: { kind: 'card', from: 160, file: 'images/hut-far.png', size: [4, 3] }, shadow: { cast: 'proxy', file: 'models/hut-shadow.glb' },
    colliders: [{ kind: 'box', centre: [0, 1, 0], half: [2, 1, 2] }, { kind: 'mesh', file: 'models/hut-collide.glb' }] },
  { id: 'reed', card: { image: 'images/reed.png', size: [1, 2], facing: 'upright' } },
] };
const NAMES = ['models/hut.glb', 'models/hut-lo.glb', 'images/hut-far.png', 'models/hut-shadow.glb', 'models/hut-collide.glb', 'images/reed.png'];

const folder = (names: readonly string[]) => createShardFolder({ slug: 'models-fixture', revision: 1, check: true,
  shardfile: emptyShardfile({ slug: 'models-fixture', name: 'Models', author: 'Fixture', revision: 1, seed: 1 }),
  sections: new Map([['models/library', LIBRARY]]),
  files: new Map(names.map(name => [name, fixtureFolderFile(name, { hash: name, url: name })])), read: () => Promise.resolve(new Uint8Array()) });

test('a model library names its source, lods, far form, shadow proxy, mesh collider and card image', () => {
  expect(modelLibraryFiles(LIBRARY).map(row => row.file)).toEqual(NAMES);
});

test('a folder whose library names a file it does not hold is refused, naming the row and part', () => {
  expect(() => folder(NAMES)).not.toThrow();
  expect(() => folder(NAMES.filter(name => name !== 'models/hut-lo.glb'))).toThrow(/models\/library hut lod 0 names models\/hut-lo\.glb/u);
});
