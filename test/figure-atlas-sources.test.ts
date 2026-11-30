import {expect, it} from 'vitest';
import {figureAtlasSources} from '../src/cook/game/cookedKtx2';

// meta ZONE-SIZE-LIMITS ZL20: a figure atlas reads its source GLBs in image form (atlasFigureSkin), so the cook gives them no
// KTX2 copy and the sets keep the source: with a copy, Nalati's desktop listed it alone and the boot failed on 404s.
const atlas = (sources: readonly string[]) => ({url: '/assets/z/people/skin.glb', name: 'camp', skeleton: 'npc.figures.v1',
  columns: 2, rows: 2, cell: 512, sources, joints: ['hips'], rim: 0.2, bands: 3});

it('names every figure atlas source, at any depth of any JSON file', () => {
  const files = new Map<string, unknown>([
    ['sections/explore/catalogue.json', {figures: {camp: {desktop: atlas(['/assets/z/people/elder.gen.glb']), phone: atlas(['/assets/z/people/elder.gen.phone.glb'])}}}],
    ['blobs/json/a.json', [{other: true, sources: ['/assets/z/not-an-atlas.glb']}]],
    ['blobs/bin/b.bin', 'not json'],
  ]);
  const index = {files: [...files.keys()].map(path => ({path, kind: path.endsWith('.json') ? 'json' as const : 'bin' as const}))};
  const read = (path: string): Uint8Array => new TextEncoder().encode(JSON.stringify(files.get(path)));
  expect([...figureAtlasSources(index, read)].sort()).toEqual(['/assets/z/people/elder.gen.glb', '/assets/z/people/elder.gen.phone.glb']);
});
