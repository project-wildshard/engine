import { expect, test } from 'vitest';
import type { WorldSceneSurface } from '@wildshard/format/worldSceneSurface';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { admitWorldSceneSurface } from '../shardfile/worldSceneSurface';
import { folderCoverAppearance } from './coverAppearance';

// HOST-AUDIT HA11 (lane ha11-pine): Pine's cover appearance book moves from `look/cover-appearance.json` to the format's
// folder `look/appearances/<id>`. The engine needs no new reader: every reader takes the name a row gives (a surface's
// `map.appearance`, the biome page's `ground` and `lanterns`). Pixel diffs are noisy (ha7), so this compares what the
// drawing reads from the product from either name, call by call (the book, the images it asks for), and the book row
// the materials are built from.
const log: unknown[] = [];

const BOOK = { params: { viewer: 'uViewer' },
  kinds: [{ id: 'fern', graph: 'cover-fern', texture: 'fern', attributes: { aWind: 1 }, shadow: true, name: 'Fern', properties: { roughness: 0.8, alphaTest: 0.5 } },
    { id: 'pebbles', graph: 'cover-pebbles', properties: { roughness: 0.9 } }],
  textures: { fern: { url: 'tex/fern.webp', srgb: true, repeat: false }, glow: { url: 'tex/glow.webp', srgb: true, repeat: true } } };
const BYTES = new TextEncoder().encode(JSON.stringify(BOOK));

function folder(name: string): ShardFolder {
  const own = (file: string): string => file === name ? 'BOOK' : file;
  return { slug: 'one', revision: 1,
    hasFile: (file: string): boolean => { log.push(['has', own(file)]); return file === name || file.startsWith('tex/'); },
    file: (file: string): Promise<Uint8Array> => { log.push(['file', own(file)]); return file === name ? Promise.resolve(BYTES) : Promise.reject(new Error(file)); },
    url: (file: string): string => { log.push(['url', file]); return `/one/${file}`; } } as unknown as ShardFolder;
}

async function drawn(name: string): Promise<unknown[]> {
  log.length = 0;
  const product = folder(name);
  const surface = { id: 'timber.endGrain', kind: 'surface', properties: {}, map: { appearance: name, texture: 'glow' } } as unknown as WorldSceneSurface;
  await admitWorldSceneSurface(surface, product);
  const book = await folderCoverAppearance(product, name);
  // Each image the drawing asks the book for: the URL is resolved before the GPU load (which Node cannot run)
  for (const id of Object.keys(book.row.textures)) book.texture(product, id).catch((): void => undefined);
  log.push(['row', book.row]);
  return [...log];
}

test('the appearance book draws the same inputs from look/cover-appearance and look/appearances/<id>', async () => {
  const before = await drawn('look/cover-appearance.json'), after = await drawn('look/appearances/pine-hollow.json');
  expect(before.filter(entry => (entry as unknown[])[0] === 'url')).toEqual([['url', 'tex/fern.webp'], ['url', 'tex/glow.webp']]);
  expect(before.filter(entry => (entry as unknown[])[0] === 'file')).toEqual([['file', 'BOOK']]);
  expect(before.length).toBe(6);
  expect(after).toEqual(before);
});
