// PLAY-IN-30S TP15: a fence shard's phone sets (`entryReadSet` not whole) follow each recorded file's dependencies with no
// tier check, so a phone that read its looks' desktop skin JSON listed the desktop GLBs and 1024 maps under it: Pine's
// phone downloaded its creatures' desktop skins (19.7 MB) beside the phone skins it draws. The cook now drops what tier
// selection says a tier never fetches from those sets too, unless the fence recorded that file itself.
// oxlint-disable-next-line import/no-nodejs-modules -- hashes for the made-up rows.
import {createHash} from 'node:crypto';
import {expect, it} from 'vitest';
import {openShardfile, shardHalf, type OpenShardfile} from '../src/cook/game/shardCook';
import {folderTarball} from '../src/cook/game/folderTarball';

const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

type Key = 'desk' | 'deskGlb' | 'deskMap' | 'phone' | 'phoneGlb' | 'phoneMap';
type Keyed = Readonly<Record<Key, string>>;
interface Made { readonly key: Key; readonly kind: 'json' | 'glb' | 'image'; readonly bytes: Uint8Array; readonly dependencies: readonly string[] }

function skinShard(fence: (hashes: Keyed) => readonly string[]): {fixture: OpenShardfile; paths: Keyed} {
  const held = openShardfile(folderTarball('test/fixtures/corpus/brasscap-mesa'), {preparationOnly: true});
  // a desktop skin and a phone skin, each a JSON binding over its own GLB and map
  const deskGlb = bytesOf('desktop glb'), deskMap = bytesOf('desktop map'), phoneGlb = bytesOf('phone glb'), phoneMap = bytesOf('phone map');
  const made: Made[] = [
    {key: 'deskGlb', kind: 'glb', bytes: deskGlb, dependencies: []}, {key: 'deskMap', kind: 'image', bytes: deskMap, dependencies: []},
    {key: 'phoneGlb', kind: 'glb', bytes: phoneGlb, dependencies: []}, {key: 'phoneMap', kind: 'image', bytes: phoneMap, dependencies: []},
    {key: 'desk', kind: 'json', bytes: bytesOf('{"skin":"desk"}'), dependencies: [digest(deskGlb), digest(deskMap)]},
    {key: 'phone', kind: 'json', bytes: bytesOf('{"skin":"phone"}'), dependencies: [digest(phoneGlb), digest(phoneMap)]},
  ];
  const rows = made.map(row => {
    const hash = digest(row.bytes);
    return {...row, hash, path: `blobs/${row.kind}/${hash}.${row.kind === 'image' ? 'png' : row.kind}`};
  });
  const pick = (value: (row: typeof rows[number]) => string): Keyed => {
    const of = (key: Key): string => { const row = rows.find(candidate => candidate.key === key); if (row === undefined) throw new Error(key); return value(row); };
    return {desk: of('desk'), deskGlb: of('deskGlb'), deskMap: of('deskMap'), phone: of('phone'), phoneGlb: of('phoneGlb'), phoneMap: of('phoneMap')};
  };
  const hashes = pick(row => row.hash);
  const files = rows.map(row => ({kind: row.kind, path: row.path, hash: row.hash, compressed: row.bytes.length, decoded: row.bytes.length, gpu: 0, triangles: 0, draws: 0, dependencies: [...row.dependencies], critical: false}));
  const look = {id: 'made-up.creature.look', recipe: 'platform.skin', material: null, species: 'made-up.creature',
    animation: {recipe: 'platform.clips', parameters: {attackSpan: 1}}, parameters: {skin: hashes.desk, phone: hashes.phone}};
  const source = {...held.source, library: [...held.source.library, hashes.desk, hashes.phone],
    files: [...held.source.files, ...files.map(({path: _path, ...row}) => row)],
    rows: {...held.source.rows, looks: [...held.source.rows.looks, look]}} as unknown as typeof held.source;
  const reads = new Map(rows.map(row => [row.path, row.bytes]));
  const fixture: OpenShardfile = {
    // the index holds only the made-up rows: the preparation-only corpus indexes blobs its tarball does not hold
    ...held, preparationOnly: false, source, index: {...held.index, files},
    cook: {version: 3, renderer: hashes.phone, inputHash: hashes.phone, packs: 'fence', fence: [...fence(hashes)],
      programs: {version: 2, build: 'wire-fixture', lines: ['void main() {}'], shaders: [[0]], programs: [[0, 0]]}, mounts: []},
    read: path => reads.get(path) ?? held.read(path),
  };
  return {fixture, paths: pick(row => `/shardfiles/${held.slug}/${row.path}`)};
}

const listed = (fixture: OpenShardfile, tier: 'phone' | 'desktop', set: 'entry' | 'whole'): string[] =>
  shardHalf(fixture, (_url, bytes) => bytes.length).folderRows(tier, set).map(row => row.url.split('?')[0] ?? row.url);

it('a phone fence set leaves out the desktop skin files of a look with a phone skin', () => {
  // Pine's phone fence recorded its looks' desktop skin and variant table JSON (the page reads a look's rows), never
  // their GLBs or maps, but the read set followed the JSON's dependencies to them
  const {fixture, paths} = skinShard(hashes => [hashes.desk, hashes.phone]);
  for (const set of ['entry', 'whole'] as const) {
    const phone = listed(fixture, 'phone', set);
    expect(phone).toEqual(expect.arrayContaining([paths.desk, paths.phone, paths.phoneGlb, paths.phoneMap]));
    expect(phone).not.toContain(paths.deskGlb);
    expect(phone).not.toContain(paths.deskMap);
  }
  // the desktop keeps its own skin
  expect(listed(fixture, 'desktop', 'whole')).toEqual(expect.arrayContaining([paths.desk, paths.deskGlb, paths.deskMap]));
});

it('a desktop skin file the fence recorded on a phone stays listed', () => {
  const {fixture, paths} = skinShard(hashes => [hashes.desk, hashes.deskGlb]);
  const phone = listed(fixture, 'phone', 'whole');
  expect(phone).toContain(paths.deskGlb);
  expect(phone).not.toContain(paths.deskMap);
});
