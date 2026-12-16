// HOST-AUDIT HA15 (lane ha15-5): the page herd is the camps' (`actors/creatures` `herd`, format 0.119: its wildlife rows,
// its crowd body under `look/crowd-bodies/<id>`, its frame), where a shard declared a `population.wildlife` plan row over
// `actors/sheep.json` and `.bin`; and the last things read from that species book come from rows: the patrol's directed
// row (the species row's `directed`) and species program (the look book's `program`), and the slots' projection (the
// species row's). The pinned Nalati is the reference: its rows moved give the same plan and owners with the book closed.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readDirectedKind } from '../src/server/game/population/encounterBook';
import { prepareSlots } from '../src/server/game/boss/slotsNative';
import { withPageHerd } from '../src/client/game/shardfile/clientPlan';
import { serverPlan } from '../src/server/game/shardfile/serverPlan';
import { builtFolder } from '../src/test/game/builtFolder';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const ACTORS = 'actors/sheep.json', LOOKS = 'actors/species-looks.json', BOOK = 'look/creature-books/grasslands.json';
const SLOTS = { step: 'nalati.patrol', rows: 'combat/timed-encounters.json', actors: ACTORS, looks: LOOKS };
interface Book { species: { lookBook: { program?: unknown; rows: { family: string; metadata: { kind: string; variants: { id: string }[] };
  variants: Record<string, { body: string }>; directed?: unknown; projection?: unknown }[] };
  packedBodies: { rows: { kind: string; variant: string; skeleton: number }[]; skeletons: { bones: unknown }[] } } }
interface Looks { rows: { kind: string; skeleton: string }[] }
type Row = ShardFolder['shardfile']['rows']['species'][number];

/** The product with each species row carrying its book's `directed` (and `projection`, when `projection`), a look book
 *  holding the species program, and the species book unreadable. */
async function moved(product: ShardFolder, options: { readonly projection: boolean; readonly program: boolean }): Promise<ShardFolder> {
  const actors = await product.json<Book>(ACTORS), looks = await product.json<Looks>(LOOKS), shardfile = product.shardfile;
  // the look book as lane ha15-4 built it (each look row's skeleton's bones), with the species program when `program`
  const skeletons: Record<string, unknown> = {};
  for (const look of looks.rows) {
    const row = actors.species.lookBook.rows.find(entry => entry.metadata.kind === look.kind), first = row?.metadata.variants[0]?.id;
    const mapping = first === undefined ? undefined : row?.variants[first];
    const packed = actors.species.packedBodies.rows.find(body => body.kind === row?.family && body.variant === mapping?.body);
    if (packed !== undefined) skeletons[look.skeleton] = actors.species.packedBodies.skeletons[packed.skeleton]?.bones;
  }
  const book = { ...structuredClone(looks), skeletons, ...options.program ? { program: structuredClone(actors.species.lookBook.program) } : {} };
  const species = shardfile.rows.species.map((row): Row => {
    const entry = actors.species.lookBook.rows.find(candidate => candidate.metadata.kind === row.kind);
    return { ...row, book: BOOK, ...entry === undefined ? {} : { sim: structuredClone(entry.metadata) }, ...entry?.directed === undefined ? {} : { directed: structuredClone(entry.directed) },
      ...!options.projection || entry?.projection === undefined || row.projection !== undefined ? {} : { projection: structuredClone(entry.projection) } } as Row;
  });
  const json = (name: string): Promise<unknown> => name === BOOK ? Promise.resolve(structuredClone(book))
    : name === ACTORS ? Promise.reject(new Error(`read ${name}`)) : product.json(name);
  return { ...product, shardfile: { ...shardfile, rows: { ...shardfile.rows, species } } as typeof shardfile, json: json as ShardFolder['json'] };
}

test('HA15: the camps\' herd stands as the wildlife row; a plan naming both is refused', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), features = serverPlan(product).features;
  const row = features.find(feature => feature.kind === 'population.wildlife');
  expect(row).toBeDefined();
  const { kind: _kind, ...herd } = row as Extract<typeof features[number], { kind: 'population.wildlife' }>;
  const rest = features.filter(feature => feature !== row), shard = { creatures: { ...product.shardfile.creatures, herd } };
  expect(withPageHerd(rest, shard)).toEqual([...rest, row]);
  expect(withPageHerd(features, product.shardfile)).toBe(features);
  expect(() => withPageHerd(features, shard)).toThrow('A page herd and a wildlife row both stand the page population');
});

test('HA15: the patrol\'s directed row and program, and the slots\' projection, from rows with the book closed', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), actors = await product.json<Book>(ACTORS);
  const directed = actors.species.lookBook.rows.filter(row => row.directed !== undefined).map(row => row.metadata.kind);
  expect(directed.length).toBeGreaterThan(0);
  const rows = await moved(product, { projection: true, program: true }), files = { actors: ACTORS, looks: LOOKS };
  for (const kind of directed) expect(await readDirectedKind(rows, kind, files)).toEqual(await readDirectedKind(product, kind, files));
  expect((await readDirectedKind(product, directed[0] ?? '', files)).program).toEqual(actors.species.lookBook.program);
  // a book with no program, or a row with no directed row, still reads the species book
  await expect(readDirectedKind(await moved(product, { projection: true, program: false }), directed[0] ?? '', files)).rejects.toThrow(`read ${ACTORS}`);
  await expect(readDirectedKind(rows, 'unicorn', files)).rejects.toThrow(`read ${ACTORS}`);
  if (!product.hasFile(SLOTS.rows)) return;
  expect(await prepareSlots(rows, SLOTS)).not.toBeNull();
  const bare = { ...rows, shardfile: { ...rows.shardfile, rows: { ...rows.shardfile.rows, species: rows.shardfile.rows.species.map(({ projection: _p, ...row }) => row as Row) } } };
  await expect(prepareSlots(bare, SLOTS)).rejects.toThrow(`read ${ACTORS}`);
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
