// HOST-AUDIT HA15 (lane ha15-5): the page herd is the camps' (`actors/creatures` `herd`, format 0.119: its wildlife rows,
// its crowd body under `look/crowd-bodies/<id>`, its frame), where a shard declared a `population.wildlife` plan row over
// `actors/sheep.json` and `.bin`; and the last things read from that species book come from rows: the patrol's directed
// row (the species row's `directed`) and species program (the look book's `program`), and the slots' projection (the
// species row's). An off build was the reference: its rows moved give the same plan and owners with the book closed.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readDirectedKind } from '../src/server/game/population/encounterBook';
import { prepareSlots } from '../src/server/game/boss/slotsNative';
import { withPageHerd } from '../src/client/game/shardfile/clientPlan';
import { serverPlan } from '../src/server/game/shardfile/serverPlan';
import { builtFolder } from '../src/test/game/builtFolder';
import { patrolRowFiles } from './fixtures/patrolRowFiles';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const ACTORS = 'actors/sheep.json', LOOKS = 'actors/species-looks.json', BOOK = 'look/creature-books/grasslands.json';
const SLOTS = { step: 'nalati.patrol', rows: 'combat/timed-encounters.json', actors: ACTORS, looks: LOOKS };
interface Book { species: { lookBook: { program?: unknown; rows: { family: string; metadata: { kind: string; variants: { id: string }[] };
  variants: Record<string, { body: string }>; directed?: unknown; projection?: unknown }[] };
  packedBodies: { rows: { kind: string; variant: string; skeleton: number }[]; skeletons: { bones: unknown }[] } } }
type Row = ShardFolder['shardfile']['rows']['species'][number];

// HOST-AUDIT HA15 (lane f114-pins2): the pinned Nalati (r27) is an on build: no species book, crowd file or wildlife plan
// row, its herd on the camps and its directed rows, program and projection on its rows and look book. So the moved-rows-
// equal-the-book reference (and a row or book without them falling back to the book) has no pinned reference left and is
// retired; the env-gated test below still checks it against a local off build. What r27 reaches: its herd stands as the
// wildlife row, the patrol reads its rows with no book to open, and a row or book without them is refused by name.
/** The product with its look book edited by `edit`. */
async function withLookBook(product: ShardFolder, edit: (book: Record<string, unknown>) => void): Promise<ShardFolder> {
  const book = structuredClone(await product.json<Record<string, unknown>>(BOOK));
  edit(book);
  const json = (name: string): Promise<unknown> => name === BOOK ? Promise.resolve(structuredClone(book)) : product.json(name);
  return { ...product, json: json as ShardFolder['json'] };
}

test('HA15: the camps\' herd stands as the wildlife row; a plan naming both is refused', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), features = serverPlan(product).features;
  const { herd, ...creatures } = product.shardfile.creatures;
  if (herd === undefined) throw new Error('Nalati\'s camps stand no page herd');
  for (const name of [ACTORS, 'actors/sheep.bin', LOOKS]) expect(product.hasFile(name), name).toBe(false);
  for (const name of [herd.file, herd.crowd.json, herd.crowd.binary]) expect(product.hasFile(name), name).toBe(true);
  expect(features.some(feature => feature.kind === 'population.wildlife')).toBe(false);
  const row = { kind: 'population.wildlife', ...structuredClone(herd) } as typeof features[number];
  expect(withPageHerd(features, product.shardfile)).toEqual([...features, row]);
  expect(withPageHerd(features, { creatures })).toBe(features);
  expect(() => withPageHerd([...features, row], product.shardfile)).toThrow('A page herd and a wildlife row both stand the page population');
});

test('HA15: the patrol\'s directed row and program, and the slots\' projection, from rows with no book shipped', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), files = patrolRowFiles(product);
  expect(files.actors).toBeUndefined();
  expect(files.looks).toBe(BOOK);
  const directed = product.shardfile.rows.species.filter(row => row.directed !== undefined);
  expect(directed.length).toBeGreaterThan(0);
  const { program } = await product.json<{ program?: unknown }>(BOOK);
  expect(program).toBeDefined();
  for (const row of directed) expect(await readDirectedKind(product, row.kind, files)).toEqual({ directed: row.directed, program });
  // a book with no program, or a kind with no directed row, has no species book to fall back on: refused by name
  const kind = directed[0]?.kind ?? '';
  await expect(readDirectedKind(await withLookBook(product, book => { delete book['program']; }), kind, files)).rejects.toThrow('names no species book');
  await expect(readDirectedKind(product, 'unicorn', files)).rejects.toThrow('names no species book');
  if (!product.hasFile(files.rows)) return;
  const slots = { step: SLOTS.step, ...files };
  expect(await prepareSlots(product, slots)).not.toBeNull();
  const bare = { ...product, shardfile: { ...product.shardfile, rows: { ...product.shardfile.rows, species: product.shardfile.rows.species.map(({ projection: _p, ...row }) => row as Row) } } };
  await expect(prepareSlots(bare, slots)).rejects.toThrow('names no species book');
});

// A local `creatures`-on build (WS_HA15_ON names its folder, WS_HA15_OFF the off build): no species book, crowd file or
// wildlife plan row; the camps' herd stands the off build's row over a crowd body equal to the off book's, and the
// patrol's directed row and program are the off build's.
test.skipIf(process.env['WS_HA15_ON'] === undefined || process.env['WS_HA15_OFF'] === undefined)('HA15: a creatures-on build\'s herd and rows are the off build\'s', async () => {
  const on = await loadHeadlessFolder(process.env['WS_HA15_ON'] ?? ''), off = await loadHeadlessFolder(process.env['WS_HA15_OFF'] ?? '');
  for (const name of [ACTORS, 'actors/sheep.bin', LOOKS]) expect(on.hasFile(name), name).toBe(false);
  const herd = on.shardfile.creatures.herd, offRow = serverPlan(off).features.find(feature => feature.kind === 'population.wildlife');
  expect(serverPlan(on).features.some(feature => feature.kind === 'population.wildlife')).toBe(false);
  expect(herd).toBeDefined();
  const { kind: _kind, crowd, ...rest } = offRow as Extract<NonNullable<typeof offRow>, { kind: 'population.wildlife' }>;
  expect({ ...herd, crowd: undefined }).toEqual({ ...rest, crowd: undefined });
  const { species: _species, ...body } = await off.json<Record<string, unknown>>(crowd.json);
  expect(await on.json(herd?.crowd.json ?? '')).toEqual({ ...body, draws: expect.any(Array) as unknown });
  expect(Buffer.from(await on.file(herd?.crowd.binary ?? '')).equals(Buffer.from(await off.file(crowd.binary)))).toBe(true);
  const kinds = (await off.json<Book>(ACTORS)).species.lookBook.rows.filter(row => row.directed !== undefined).map(row => row.metadata.kind);
  for (const kind of kinds) expect(await readDirectedKind(on, kind, { actors: ACTORS, looks: BOOK })).toEqual(await readDirectedKind(off, kind, { actors: ACTORS, looks: LOOKS }));
  if (off.hasFile(SLOTS.rows)) expect(await prepareSlots(on, { ...SLOTS, looks: BOOK })).not.toBeNull();
});
