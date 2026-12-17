// HOST-AUDIT HA15 (lane ha15-3): an encounter's species (the patrol's riders, the arena guest, the slots, the wind elite)
// comes only from its declared species row's `sim` record (format 0.119) and the row's body dims. HOST-AUDIT HA15 (lane
// ha15-3, the delete): a shard's own species book (`actors/sheep.json`) is no longer read.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readEncounterIntake } from '../src/server/game/population/encounterBook';
import { builtFolder } from '../src/test/game/builtFolder';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const BOOK = 'actors/sheep.json';
type Row = ShardFolder['shardfile']['rows']['species'][number];

// HOST-AUDIT HA15 (lane f114-pins2): the pinned Nalati (r27) is an on build: every species row carries its `sim` record and
// it ships no species book. Each kind's intake is its row's record and dims, and a kind no row carries is refused by name.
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
