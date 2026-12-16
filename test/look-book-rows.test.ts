// HOST-AUDIT HA15 (lane ha15-4): a kind's look and contact bones come from the look book its species row names (`book`,
// format 0.119: `look/creature-books/<id>` with each skeleton's bones), beside the row's `sim` record, where a shard
// shipped them in its own books (`actors/species-looks.json`, and `actors/sheep.json`'s packed bodies). The arena guest,
// the taming joints, the patrol's riders and the section taming pose read it. The pinned Nalati's books are the
// reference: the look book built from them gives the same poses with both books closed.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readEncounterPoses, readTamingPoses } from '../src/server/game/population/encounterBook';
import { readPatrolPoses } from '../src/server/game/boss/patrolNative';
import { builtFolder } from '../src/test/game/builtFolder';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const ACTORS = 'actors/sheep.json', LOOKS = 'actors/species-looks.json', BOOK = 'look/creature-books/grasslands.json';
interface Book { species: { lookBook: { rows: { family: string; metadata: { kind: string; variants: { id: string }[] };
  variants: Record<string, { body: string }> }[] }; packedBodies: { rows: { kind: string; variant: string; skeleton: number }[];
  skeletons: { bones: unknown }[] } } }
interface Looks { rows: { kind: string; skeleton: string; rig?: string }[] }

/** The pinned books as one look book: the packed looks with each look row's skeleton's bones. */
async function lookBook(product: ShardFolder): Promise<Looks & { skeletons: Record<string, unknown> }> {
  const [actors, looks] = await Promise.all([product.json<Book>(ACTORS), product.json<Looks>(LOOKS)]);
  const skeletons: Record<string, unknown> = {};
  for (const look of looks.rows) {
    const row = actors.species.lookBook.rows.find(entry => entry.metadata.kind === look.kind), first = row?.metadata.variants[0]?.id;
    const mapping = first === undefined ? undefined : row?.variants[first];
    const packed = actors.species.packedBodies.rows.find(body => body.kind === row?.family && body.variant === mapping?.body);
    if (packed !== undefined) skeletons[look.skeleton] = actors.species.packedBodies.skeletons[packed.skeleton]?.bones;
  }
  return { ...structuredClone(looks), skeletons };
}

/** The product with each species row carrying its book record as `sim` and naming the look book, and the old books
 *  unreadable when `closed`; `edit` changes the look book. */
async function withLookBook(product: ShardFolder, closed: boolean, edit?: (book: Awaited<ReturnType<typeof lookBook>>) => void): Promise<ShardFolder> {
  const actors = await product.json<Book>(ACTORS), book = await lookBook(product), shardfile = product.shardfile;
  edit?.(book);
  const species = shardfile.rows.species.map(row => {
    const metadata = actors.species.lookBook.rows.find(entry => entry.metadata.kind === row.kind)?.metadata;
    return metadata === undefined ? row : { ...row, sim: structuredClone(metadata), book: BOOK };
  });
  const json = (name: string): Promise<unknown> => name === BOOK ? Promise.resolve(structuredClone(book))
    : closed && (name === ACTORS || name === LOOKS) ? Promise.reject(new Error(`read ${name}`)) : product.json(name);
  return { ...product, shardfile: { ...shardfile, rows: { ...shardfile.rows, species } } as typeof shardfile, json: json as ShardFolder['json'] };
}

test('HA15: the arena, taming and patrol poses from the look book equal the books\'', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), rows = await withLookBook(product, true);
  const looks = await product.json<Looks>(LOOKS);
  const custom = looks.rows.filter(row => row.rig === 'custom').map(row => row.kind), native = looks.rows.filter(row => row.rig !== 'custom').map(row => row.kind);
  expect(native).toEqual(expect.arrayContaining(['horse', 'argymaq', 'ghost-rider']));
  for (const kind of custom) {
    const own = await readEncounterPoses(product, [kind]).catch((error: unknown) => error), moved = await readEncounterPoses(rows, [kind]).catch((error: unknown) => error);
    if (own instanceof Error) { expect(moved).toEqual(own); continue; }
    expect(moved).toMatchObject({ rows: (own as Awaited<ReturnType<typeof readEncounterPoses>>).rows });
    expect([...(moved as typeof own & { animations: (g: () => number) => Map<string, unknown> }).animations(() => 0).keys()]).toEqual([kind]);
  }
  expect(await readTamingPoses(rows, native)).toEqual(await readTamingPoses(product, native));
  const files = { rows: 'combat/timed-encounters.json', actors: ACTORS, looks: LOOKS };
  if (product.hasFile(files.rows)) expect((await readPatrolPoses(rows, files)).rows).toEqual((await readPatrolPoses(product, files)).rows);
});

test('HA15: a row with no book still reads the books; a book without the skeleton is refused by name', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  const open = await withLookBook(product, false), closed = await withLookBook(product, true);
  const bare = { ...open, shardfile: { ...open.shardfile, rows: { ...open.shardfile.rows, species: product.shardfile.rows.species } } };
  expect(await readTamingPoses(bare, ['horse'])).toEqual(await readTamingPoses(product, ['horse']));
  await expect(readTamingPoses({ ...closed, shardfile: bare.shardfile }, ['horse'])).rejects.toThrow(`read ${ACTORS}`);
  const lost = await withLookBook(product, true, book => { book.skeletons = {}; });
  await expect(readTamingPoses(lost, ['horse'])).rejects.toThrow(`Look book ${BOOK} has no horse.v1 skeleton for horse`);
  await expect(readTamingPoses(closed, ['unicorn'])).rejects.toThrow(`read ${ACTORS}`);
  const gone = await withLookBook(product, true, book => { book.rows = book.rows.filter(row => row.kind !== 'horse'); });
  await expect(readTamingPoses(gone, ['horse'])).rejects.toThrow('A tamed horse needs its native rig in the look book');
});

// A local `creatures`-on build (WS_HA15_ON names its folder): its rows name the look book, which holds the books' looks
// and bones, and the poses the engine takes from it (the old books closed) equal the off build's (WS_HA15_OFF).
test.skipIf(process.env['WS_HA15_ON'] === undefined || process.env['WS_HA15_OFF'] === undefined)('HA15: a creatures-on build\'s look book gives the off build\'s poses', async () => {
  const on = await loadHeadlessFolder(process.env['WS_HA15_ON'] ?? ''), off = await loadHeadlessFolder(process.env['WS_HA15_OFF'] ?? '');
  expect(on.hasFile(LOOKS)).toBe(false);
  for (const row of on.shardfile.rows.species) expect(row.book).toBe(BOOK);
  const own = await lookBook(off), book = await on.json<typeof own & { program?: unknown }>(BOOK);
  // HOST-AUDIT HA15 (lane ha15-5): the book also carries the species program (format 0.119 `program`)
  const { program: _program, ...looks } = book;
  expect(looks).toEqual(own);
  const native = own.rows.filter(row => row.rig !== 'custom').map(row => row.kind);
  expect(await readTamingPoses(on, native)).toEqual(await readTamingPoses(off, native));
  for (const kind of ['balbal', 'golden-king']) expect((await readEncounterPoses(on, [kind])).rows).toEqual((await readEncounterPoses(off, [kind])).rows);
});
