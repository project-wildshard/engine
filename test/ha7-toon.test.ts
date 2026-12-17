// HOST-AUDIT HA7 (`look/toon`, G5, lane ha7-5, the delete): the toon look is read only from its `look/look` rows
// (`look.style.fog`, `look.style.shadows`, `look.ground`, `look.backdrop`); `look/toon` is no section. On every pinned
// product with the rows, the engine joins them into a toon look whose every graph compiles, and a product with no rows
// draws none. (The rows-against-section proof is plan/ha7-5's test, run while the pins held the section.)
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's files.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { compileClassicGraph } from '../src/client/engine/render/graph/glslMaterial';
import { ToonLook } from '../src/client/engine/render/families/toon';
import { hasToonLook, toonLookRow, type ToonLookProduct } from '../src/shared/game/looks/toonLookSource';
import { builtFolder } from '../src/test/game/builtFolder';

interface PinRow { readonly slug: string }
type Json = Record<string, unknown>;
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

function productOf(sections: ReadonlyMap<string, unknown>): ToonLookProduct {
  const look = (sections.get('look/look') as { look: Json }).look;
  return { has: (name: string) => sections.has(name), section: ((name: string) => sections.get(name)) as ToonLookProduct['section'], shardfile: { look } };
}

test('every pin with toon look rows draws its toon look from them, every graph compiling (HA7 delete)', () => {
  const pins = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards;
  for (const pin of pins) {
    const folder = builtFolder(pin.slug), product = productOf(new Map([['look/look', read(join(folder, 'sections/look/look.json'))]]));
    if (!hasToonLook(product)) continue;
    const row = toonLookRow(product), look = product.shardfile.look as { materials: Record<string, { file?: string; graph?: unknown }>; familyLooks: { toon?: ConstructorParameters<typeof ToonLook>[0] } };
    for (const id of [row.ground.materials.ground, row.ground.materials.slab, ...Object.values(row.ground.kit), row.sky.dome.look, row.sky.clouds.look]) {
      const entry = look.materials[id];
      expect(entry, `${pin.slug} ${id}`).toBeDefined();
      const graph = entry?.file === undefined ? entry?.graph : read(join(folder, 'blobs/json', `${entry.file}.json`));
      expect(compileClassicGraph(graph, { toon: new ToonLook(look.familyLooks.toon ?? {}) }).material.fragmentShader.length, `${pin.slug} ${id}`).toBeGreaterThan(0);
    }
  }
});

test('a product with no look rows draws no toon look (HA7 delete)', () => {
  const product = productOf(new Map<string, unknown>([['look/look', { look: { style: { lighting: { preset: 'toon' } } } }]]));
  expect(hasToonLook(product)).toBe(false);
  expect(() => toonLookRow(product)).toThrow(/look\/look rows/u);
});
