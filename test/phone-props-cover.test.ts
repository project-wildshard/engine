// PLAY-IN-30S TP16: a shard that declares L1 props tiles draws every one of them before entry (`wholeRefinementCover`:
// "every parent precedes entry"), but a fence set lists only what its recording read. Pine's fence predates that read, so
// a phone fetched its 16 LOD 1 props tiles one by one in world assembly, past its download. A set that is not whole now
// carries every LOD 1 props tile and its files; the LOD 0 tiles stay the fence's call.
// oxlint-disable-next-line import/no-nodejs-modules -- hashes for the made-up rows.
import {createHash} from 'node:crypto';
import {expect, it} from 'vitest';
import {openShardfile, shardHalf, type OpenShardfile} from '../src/cook/game/shardCook';
import {folderTarball} from '../src/cook/game/folderTarball';

const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

it('a phone fence set carries every LOD 1 props tile and its files, not the LOD 0 tiles it did not record', () => {
  const held = openShardfile(folderTarball('test/fixtures/corpus/brasscap-mesa'), {preparationOnly: true});
  const make = (text: string) => { const bytes = new TextEncoder().encode(text), hash = digest(bytes); return {bytes, hash, path: `blobs/glb/${hash}.glb`}; };
  const coarse = make('lod 1 tile'), extra = make('lod 1 tile extra'), fine = make('lod 0 tile');
  const made = [coarse, extra, fine];
  const files = made.map(row => ({kind: 'glb' as const, path: row.path, hash: row.hash, compressed: row.bytes.length, decoded: row.bytes.length, gpu: 0, triangles: 1, draws: 1, dependencies: [], critical: false}));
  const props = {version: 1, family: 'pbr', far: null, colliders: [], models: [], panels: [], textures: [], wholeLibrary: [],
    tiles: [{file: coarse.hash, additionalFiles: [extra.hash], lod: 1, x: 0, z: 0}, {file: fine.hash, lod: 0, x: 0, z: 0}]};
  const source = {...held.source, props, files: [...held.source.files, ...files.map(({path: _path, ...row}) => row)]} as unknown as typeof held.source;
  const reads = new Map(made.map(row => [row.path, row.bytes]));
  const fixture: OpenShardfile = {
    // the index holds only the made-up rows: the preparation-only corpus indexes blobs its tarball does not hold
    ...held, preparationOnly: false, source, index: {...held.index, files},
    cook: {version: 3, renderer: coarse.hash, inputHash: coarse.hash, packs: 'fence', fence: [],
      programs: {version: 2, build: 'wire-fixture', lines: ['void main() {}'], shaders: [[0]], programs: [[0, 0]]}, mounts: []},
    read: path => reads.get(path) ?? held.read(path),
  };
  const half = shardHalf(fixture, (_url, bytes) => bytes.length);
  const url = (row: {path: string}): string => `/shardfiles/${held.slug}/${row.path}`;
  for (const set of ['entry', 'whole'] as const) {
    const phone = half.folderRows('phone', set).map(row => row.url.split('?')[0] ?? row.url);
    expect(phone).toEqual(expect.arrayContaining([url(coarse), url(extra)]));
    expect(phone).not.toContain(url(fine));
  }
});

it('a shard whose ring is the whole cell carries every LOD 0 tile in a phone fence set', () => {
  // TP16: Pine declares `ring: 'cell'`, so its phone draws every fine tile and retires none; before PLAY it read the 17
  // tiles nearest its spawn one by one past the download, and the rest just after.
  const held = openShardfile(folderTarball('test/fixtures/corpus/brasscap-mesa'), {preparationOnly: true});
  const make = (text: string) => { const bytes = new TextEncoder().encode(text), hash = digest(bytes); return {bytes, hash, path: `blobs/glb/${hash}.glb`}; };
  const fine = make('lod 0 props tile'), extra = make('lod 0 props extra'), ground = make('lod 0 ground tile');
  const made = [fine, extra, ground];
  const files = made.map(row => ({kind: 'glb' as const, path: row.path, hash: row.hash, compressed: row.bytes.length, decoded: row.bytes.length, gpu: 0, triangles: 1, draws: 1, dependencies: [], critical: false}));
  const props = {version: 1, family: 'pbr', far: null, colliders: [], models: [], panels: [], textures: [], wholeLibrary: [],
    tiles: [{file: fine.hash, additionalFiles: [extra.hash], lod: 0, x: 7, z: 7}]};
  const tiles = [{lod: 0, x: 7, z: 7, files: [ground.hash], bounds: {min: [0, 0, 0], max: [1, 1, 1]}, compressed: 1, decoded: 1, gpu: 0, triangles: 1, draws: 1, geometricError: 0}];
  const reads = new Map(made.map(row => [row.path, row.bytes]));
  const phoneRows = (ring: 'cell' | undefined): string[] => {
    const source = {...held.source, props, tiles, ...(ring === undefined ? {} : {ring}), files: [...held.source.files, ...files.map(({path: _path, ...row}) => row)]} as unknown as typeof held.source;
    const fixture: OpenShardfile = {
      ...held, preparationOnly: false, source, index: {...held.index, files},
      cook: {version: 3, renderer: fine.hash, inputHash: fine.hash, packs: 'fence', fence: [],
        programs: {version: 2, build: 'wire-fixture', lines: ['void main() {}'], shaders: [[0]], programs: [[0, 0]]}, mounts: []},
      read: path => reads.get(path) ?? held.read(path),
    };
    return shardHalf(fixture, (_url, bytes) => bytes.length).folderRows('phone', 'whole').map(row => row.url.split('?')[0] ?? row.url);
  };
  const url = (row: {path: string}): string => `/shardfiles/${held.slug}/${row.path}`;
  expect(phoneRows('cell')).toEqual(expect.arrayContaining(made.map(url)));
  // a ring around the player retires far tiles: those stay the fence's call
  for (const row of made) expect(phoneRows(undefined)).not.toContain(url(row));
});
