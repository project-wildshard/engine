// HOST-AUDIT HA15 (lane ha15-3): an encounter's species (the patrol's riders, the arena guest, the slots, the wind elite)
// comes from its declared species row's `sim` record (format 0.119) and the row's body dims, where a shard shipped it in
// its own species book (`actors/sheep.json`). The pinned Nalati's book is the reference: the rows give the same intake.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readEncounterIntake } from '../src/server/game/population/encounterBook';
import { builtFolder } from '../src/test/game/builtFolder';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const BOOK = 'actors/sheep.json';
interface Book { species: { lookBook: { rows: { metadata: { kind: string } }[] } } }

/** The product with each species row carrying its book record as `sim`, and the book unreadable when `closed`. */
async function withSimRows(product: ShardFolder, closed: boolean, only?: readonly string[]): Promise<ShardFolder> {
  const book = await product.json<Book>(BOOK), shardfile = product.shardfile;
  const species = shardfile.rows.species.map(row => {
    const metadata = book.species.lookBook.rows.find(entry => entry.metadata.kind === row.kind)?.metadata;
    return metadata === undefined || (only !== undefined && !only.includes(row.kind)) ? row : { ...row, sim: structuredClone(metadata) };
  });
  return { ...product, shardfile: { ...shardfile, rows: { ...shardfile.rows, species } } as typeof shardfile,
    json: ((name: string) => closed && name === BOOK ? Promise.reject(new Error(`read ${BOOK}`)) : product.json(name)) as ShardFolder['json'] };
}

test('HA15: every encounter kind\'s intake from its species row equals the book\'s', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  const kinds = (await product.json<Book>(BOOK)).species.lookBook.rows.map(row => row.metadata.kind);
  expect(kinds).toEqual(expect.arrayContaining(['ghost-rider', 'golden-king', 'eagle', 'argymaq']));
  const rows = await withSimRows(product, true);
  for (const kind of kinds) expect(await readEncounterIntake(rows, [kind])).toEqual(await readEncounterIntake(product, [kind]));
  expect(await readEncounterIntake(rows, ['ghost-rider', 'horse'])).toEqual(await readEncounterIntake(product, ['ghost-rider', 'horse']));
});

test('HA15: a kind with no sim row still reads the book; an unknown kind is refused', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  const mixed = await withSimRows(product, false, ['ghost-rider']);
  expect(await readEncounterIntake(mixed, ['ghost-rider', 'wolf'])).toEqual(await readEncounterIntake(product, ['ghost-rider', 'wolf']));
  await expect(readEncounterIntake(await withSimRows(product, true, ['ghost-rider']), ['wolf'])).rejects.toThrow(`read ${BOOK}`);
  await expect(readEncounterIntake(await withSimRows(product, true), ['unicorn'])).rejects.toThrow(`read ${BOOK}`);
  await expect(readEncounterIntake(await withSimRows(product, false), ['unicorn'])).rejects.toThrow('Arena has no admitted grounded species');
});

// A local `creatures`-on build (WS_HA15_ON names its folder): every row carries its book record, and the intake the
// engine takes from the rows (the book closed) equals the book's own, kind by kind.
test.skipIf(process.env['WS_HA15_ON'] === undefined)('HA15: a creatures-on build\'s rows carry the book\'s records', async () => {
  const product = await loadHeadlessFolder(process.env['WS_HA15_ON'] ?? '');
  // HOST-AUDIT HA15 (lane ha15-5): an on build ships no species book; the off build's (WS_HA15_OFF) is the reference
  const reference = process.env['WS_HA15_OFF'] === undefined ? product : await loadHeadlessFolder(process.env['WS_HA15_OFF']);
  const book = (await reference.json<Book>(BOOK)).species.lookBook.rows;
  for (const row of product.shardfile.rows.species) expect(row.sim).toEqual(book.find(entry => entry.metadata.kind === row.kind)?.metadata);
  const closed = { ...product, json: ((name: string) => name === BOOK ? Promise.reject(new Error(`read ${BOOK}`)) : product.json(name)) as ShardFolder['json'] };
  const bare = { ...reference, shardfile: { ...reference.shardfile, rows: { ...reference.shardfile.rows, species: [] } } };
  for (const { metadata } of book) expect(await readEncounterIntake(closed, [metadata.kind])).toEqual(await readEncounterIntake(bare, [metadata.kind]));
});
