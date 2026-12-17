// HOST-AUDIT HA15 (lane ha15-3): an encounter's species (the patrol's riders, the arena guest, the slots, the wind elite)
// comes from its declared species row's `sim` record (format 0.119) and the row's body dims, where a shard shipped it in
// its own species book (`actors/sheep.json`). An off build's book was the reference: the rows give the same intake.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readEncounterIntake } from '../src/server/game/population/encounterBook';
import { builtFolder } from '../src/test/game/builtFolder';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const BOOK = 'actors/sheep.json';
interface Book { species: { lookBook: { rows: { metadata: { kind: string } }[] } } }
type Row = ShardFolder['shardfile']['rows']['species'][number];

// HOST-AUDIT HA15 (lane f114-pins2): the pinned Nalati (r27) is an on build: every species row carries its `sim` record and
// it ships no species book, so the book-to-rows equivalence (and a row-less kind falling back to the book) has no pinned
// reference left and is retired; the env-gated test below still checks it against a local off build. What r27 reaches:
// each kind's intake is its row's record and dims, with no book to open, and a kind no row carries is refused by name.
test('HA15: every encounter kind\'s intake is its species row\'s record and body dims, with no book shipped', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), rows = product.shardfile.rows.species;
  expect(product.hasFile(BOOK)).toBe(false);
  expect(rows.map(row => row.kind)).toEqual(expect.arrayContaining(['ghost-rider', 'golden-king', 'eagle', 'argymaq']));
  for (const row of rows) {
    const { sim } = row;
    if (sim === undefined) throw new Error(`${row.kind} carries no sim record`);
    if (sim.flight !== undefined) { await expect(readEncounterIntake(product, [row.kind])).rejects.toThrow('Arena has no admitted grounded species'); continue; }
    const intake = await readEncounterIntake(product, [row.kind]);
    expect(intake.species).toEqual([sim]);
    expect(intake.recipes.map(recipe => recipe.variant)).toEqual([...sim.variants, ...sim.spawnOnly ?? []].map(variant => variant.id));
    for (const recipe of intake.recipes) expect(recipe).toMatchObject({ kind: row.kind, dims: row.dims });
  }
  const pair = await readEncounterIntake(product, ['ghost-rider', 'horse']);
  expect(pair.species.map(row => row.kind)).toEqual(['ghost-rider', 'horse']);
});

test('HA15: a kind no species row carries is refused by name when the shard ships no book', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  await expect(readEncounterIntake(product, ['unicorn'])).rejects.toThrow('Arena has no admitted grounded species');
  const bare = { ...product, shardfile: { ...product.shardfile, rows: { ...product.shardfile.rows,
    species: product.shardfile.rows.species.map(({ sim: _sim, ...row }) => row as Row) } } };
  await expect(readEncounterIntake(bare, ['wolf'])).rejects.toThrow('Arena has no admitted grounded species');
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
