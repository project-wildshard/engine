// HOST-AUDIT HA15 (lane ha15-5, the delete): the page herd is the camps' alone (`actors/creatures` `herd`, format 0.119),
// stood as the engine's own wildlife row (the `population.wildlife` plan kind is deleted); the patrol's directed row and
// species program come only from the species row and its look book, and the slots' projection only from the row. Any
// kind missing one is refused by name.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readDirectedKind } from '../src/server/game/population/encounterBook';
import { prepareSlots } from '../src/server/game/boss/slotsNative';
import { withPageHerd } from '../src/client/game/shardfile/clientPlan';
import { serverPlan } from '../src/server/game/shardfile/serverPlan';
import { builtFolder } from '../src/test/game/builtFolder';
import { patrolRowFiles } from './fixtures/patrolRowFiles';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import type { PageHerdRow } from '../src/shared/game/shardfile/engineFeatureRow';

const BOOK = 'look/creature-books/grasslands.json';
type Row = ShardFolder['shardfile']['rows']['species'][number];

// HOST-AUDIT HA15 (lane f114-pins2): the pinned Nalati (r27) is an on build: no species book, crowd file or wildlife plan
// row, its herd on the camps and its directed rows, program and projection on its rows and look book. Its herd stands as
// the wildlife row, the patrol reads its rows with no book to open, and a row or book without them is refused by name.
/** The product with its look book edited by `edit`. */
async function withLookBook(product: ShardFolder, edit: (book: Record<string, unknown>) => void): Promise<ShardFolder> {
  const book = structuredClone(await product.json<Record<string, unknown>>(BOOK));
  edit(book);
  const json = (name: string): Promise<unknown> => name === BOOK ? Promise.resolve(structuredClone(book)) : product.json(name);
  return { ...product, json: json as ShardFolder['json'] };
}

test('HA15: the camps\' herd stands as the engine\'s wildlife row after the plan\'s own rows', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), features = serverPlan(product).features;
  const { herd, ...creatures } = product.shardfile.creatures;
  if (herd === undefined) throw new Error('Nalati\'s camps stand no page herd');
  for (const name of ['actors/sheep.json', 'actors/sheep.bin', 'actors/species-looks.json']) expect(product.hasFile(name), name).toBe(false);
  for (const name of [herd.file, herd.crowd.json, herd.crowd.binary]) expect(product.hasFile(name), name).toBe(true);
  const row: PageHerdRow = { kind: 'population.wildlife', ...structuredClone(herd) };
  expect(withPageHerd(features, product.shardfile)).toEqual([...features, row]);
  expect(withPageHerd(features, { creatures })).toBe(features);
});

test('HA15: the patrol\'s directed row and program, and the slots\' projection, from rows with no book shipped', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), files = patrolRowFiles(product);
  expect(files.looks).toBe(BOOK);
  const directed = product.shardfile.rows.species.filter(row => row.directed !== undefined);
  expect(directed.length).toBeGreaterThan(0);
  const { program } = await product.json<{ program?: unknown }>(BOOK);
  expect(program).toBeDefined();
  for (const row of directed) expect(await readDirectedKind(product, row.kind, files)).toEqual({ directed: row.directed, program });
  // a book with no program, or a kind with no directed row, has no species book to fall back on: refused by name
  const kind = directed[0]?.kind ?? '';
  await expect(readDirectedKind(await withLookBook(product, book => { delete book['program']; }), kind, files)).rejects.toThrow(`Look book ${BOOK} has no species program`);
  await expect(readDirectedKind(product, 'unicorn', files)).rejects.toThrow('Species unicorn has no directed row');
  if (!product.hasFile(files.rows)) return;
  const slots = { step: 'nalati.patrol', ...files };
  expect(await prepareSlots(product, slots)).not.toBeNull();
  const bare = { ...product, shardfile: { ...product.shardfile, rows: { ...product.shardfile.rows, species: product.shardfile.rows.species.map(({ projection: _p, ...row }) => row as Row) } } };
  await expect(prepareSlots(bare, slots)).rejects.toThrow('Slots are missing their projection');
});
