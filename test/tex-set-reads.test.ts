// Meta ZONE-SIZE-LIMITS ZL16 (J544, J549): a ground set image has two cooked copies, its plain KTX2 (a mesh's PBR material)
// and its `#layer` twin (a texture array). A zone's sets list only the copy its discovery document says it reads: Pine
// Hollow listed both for every set, 51 MB it never read.
import {describe, expect, it} from 'vitest';
import {listsTexTarget, texSetReads} from '../src/cook/game/texSetReads';

const z = (set: string, file = 'diffuse.jpg'): string => `/assets/z/tex/${set}/${file}`;
const discovery = {
  native: {ktx2: {$call: 'pageModeKtx2', args: [{shard: {desktop: {[z('lonely')]: '/assets/z/tex/lonely/diffuse-00000000.ktx2'}, phone: {}}}]}},
  data: {assets: {groundLayers: ['/assets/z/tex/grass', '/assets/z/tex/rock'], slabRock: '/assets/z/tex/rock'}, trees: {bark: 'pine_bark'}},
  rows: {bootBindings: {args: [{shard: {modes: {desktop: {ktx2: {
    terrain: [z('grass'), z('rock')], trees: [z('pine_bark'), z('fir_bark')], cabins: [z('wall'), z('wall', 'arm.jpg')],
  }}}}}]}},
};

describe('ZL16: which copy of a ground set a zone reads', () => {
  const reads = texSetReads(discovery);

  it('reads ground layers and tree bark as layers, a slab, a tree spec\'s bark and cabins plain', () => {
    expect(Object.fromEntries(reads)).toEqual({
      grass: {plain: false, layer: true}, rock: {plain: true, layer: true}, pine_bark: {plain: true, layer: true},
      fir_bark: {plain: false, layer: true}, wall: {plain: true, layer: false},
    });
  });

  it('lists a twin only where it is read as a layer, a plain file only where it is read plain', () => {
    const plain = (set: string): string => `/assets/z/tex/${set}/diffuse-0123abcd.ktx2`, layer = (set: string): string => `/assets/z/tex/${set}/diffuse.layer-0123abcd.ktx2`;
    expect(listsTexTarget(reads, z('fir_bark'), layer('fir_bark'))).toBe(true);
    expect(listsTexTarget(reads, z('fir_bark'), plain('fir_bark'))).toBe(false);
    expect(listsTexTarget(reads, z('wall'), plain('wall'))).toBe(true);
    expect(listsTexTarget(reads, z('wall'), layer('wall'))).toBe(false);
    expect(listsTexTarget(reads, z('grass'), plain('grass'))).toBe(false);
    expect([plain('rock'), layer('rock')].every(target => listsTexTarget(reads, z('rock'), target))).toBe(true);
    // A set only the KTX2 table names, and a file outside any set, keep every copy.
    expect([plain('lonely'), layer('lonely')].every(target => listsTexTarget(reads, z('lonely'), target))).toBe(true);
    expect(listsTexTarget(reads, '/assets/z/models/hut.glb', '/assets/z/models/hut-0123abcd.glb')).toBe(true);
  });

  it('keeps every copy when the zone has no discovery document', () => {
    expect(listsTexTarget(texSetReads(undefined), z('wall'), '/assets/z/tex/wall/diffuse.layer-0123abcd.ktx2')).toBe(true);
  });
});
