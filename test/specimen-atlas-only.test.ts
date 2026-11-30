import {expect, it} from 'vitest';
import {atlasOnlyFiles} from '../src/cook/game/cookedKtx2';

// Meta ZONE-SIZE-LIMITS ZL23: a specimen atlas reads its cooked KTX2 by hash on a page that loads KTX2, so the cook lists the
// KTX2 alone for a file named only as an atlas; a file another row names too (a skin's map) keeps its image listed.
const sampler = {wrapS: 10497, wrapT: 33071, minFilter: 9987, magFilter: 9729, anisotropy: 4, colourSpace: 'srgb'};
const atlas = (file: string) => ({file, bytes: 4096, ...sampler});

it('names a file only every one of whose references is a specimen atlas row', () => {
  const files = new Map<string, unknown>([
    ['world/dressing-desktop.json', {rows: [{kind: 'asset', row: {atlas: atlas('models/painted/atlas-a.png'), phoneAtlas: atlas('models/painted/atlas-b.png')}}]}],
    ['world/dressing-phone.json', {rows: [{kind: 'asset', row: {atlas: atlas('models/painted/atlas-a.png')}}, {atlas: atlas('models/painted/horse.png')}]}],
    ['looks/skins.json', {horse: {map: 'models/painted/horse.png'}}],
    // ZL24: a posed library's tier atlas reads its KTX2 by URL too
    ['look/wildlife-draw.json', {tiers: {desktop: {geometry: 'models/life/birds.glb', atlas: 'models/life/birds.base.png'}, phone: {geometry: 'models/life/birds.phone.glb'}}}],
    ['blobs/bin/b.bin', 'not json'],
  ]);
  const index = {files: [...files.keys()].map(path => ({path, kind: path.endsWith('.json') ? 'json' as const : 'bin' as const}))};
  const read = (path: string): Uint8Array => new TextEncoder().encode(typeof files.get(path) === 'string' ? 'x' : JSON.stringify(files.get(path)));
  expect([...atlasOnlyFiles(index, read)].sort()).toEqual(['models/life/birds.base.png', 'models/painted/atlas-a.png', 'models/painted/atlas-b.png']);
});
