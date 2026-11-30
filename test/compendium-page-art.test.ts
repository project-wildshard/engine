import {expect, it} from 'vitest';
import {compendiumImageRefs} from '../src/cook/game/blobKtx2';

// Meta ZONE-SIZE-LIMITS ZL25: the journal draws the compendium's images by product URL in an `<img>`, never through the KTX2
// table, so the cook makes them no KTX2 (Pine's desktop whole set listed 1.1 MB of KTX2 for them, 93 KB under the cap).
const h = (c: string): string => c.repeat(64);

it('names every image a compendium row draws, and nothing else', () => {
  const section = {rows: {compendiums: [{
    icons: [{image: h('a')}, {image: 'not-a-hash'}],
    entries: [{plate: {sketch: h('b'), silhouette: h('c')}}, {plate: {sketch: 'data:image/svg+xml,<svg/>'}}, {notes: h('f')}],
    chalk: {atlas: h('d'), cells: {}},
  }, 'junk']}};
  expect([...compendiumImageRefs(section)].sort()).toEqual([h('a'), h('b'), h('c'), h('d')]);
  expect(compendiumImageRefs(undefined).size).toBe(0);
  expect(compendiumImageRefs({rows: {}}).size).toBe(0);
});
