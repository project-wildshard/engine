// HOST-AUDIT HA15 (lane ha15-4): a kind's look and contact bones come from the look book its species row names (`book`,
// format 0.119: `look/creature-books/<id>` with each skeleton's bones), beside the row's `sim` record, where a shard
// shipped them in its own books (`actors/species-looks.json`, and `actors/sheep.json`'s packed bodies). The arena guest,
// the taming joints, the patrol's riders and the section taming pose read it. An off build's books were the reference:
// the look book built from them gives the same poses with both books closed.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readEncounterPoses, readTamingPoses } from '../src/server/game/population/encounterBook';
import { readPatrolPoses } from '../src/server/game/boss/patrolNative';
import { builtFolder } from '../src/test/game/builtFolder';
import { patrolRowFiles } from './fixtures/patrolRowFiles';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const ACTORS = 'actors/sheep.json', LOOKS = 'actors/species-looks.json', BOOK = 'look/creature-books/grasslands.json';
interface Book { species: { lookBook: { rows: { family: string; metadata: { kind: string; variants: { id: string }[] };
  variants: Record<string, { body: string }> }[] }; packedBodies: { rows: { kind: string; variant: string; skeleton: number }[];
  skeletons: { bones: unknown }[] } } }
interface Looks { rows: { kind: string; skeleton: string; rig?: string }[] }

/** An off build's books as one look book: the packed looks with each look row's skeleton's bones. */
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

// HOST-AUDIT HA15 (lane f114-pins2): the pinned Nalati (r27) is an on build: its rows name the look book and it ships
// neither old book, so the books-equal-look-book reference (and a row with no book falling back to the books) has no
// pinned reference left and is retired; the env-gated test below still checks it against a local off build. What r27
// reaches: each kind's poses are the bones of the skeleton its look row names in the look book its species row names.
type Bones = { name: string; parent: string | null }[];
async function bonesOf(product: ShardFolder, kind: string): Promise<Bones> {
  const name = product.shardfile.rows.species.find(row => row.kind === kind)?.book;
  if (name === undefined) throw new Error(`${kind} names no look book`);
  const book = await product.json<Looks & { skeletons: Record<string, Bones> }>(name), skeleton = book.rows.find(row => row.kind === kind)?.skeleton;
  const bones = skeleton === undefined ? undefined : book.skeletons[skeleton];
  if (bones === undefined) throw new Error(`${kind} has no look skeleton`);
  return bones;
}
async function expectBones(product: ShardFolder, rows: readonly { kind: string; pose: { joints: readonly { name: string; parent: number }[] } }[]): Promise<void> {
  expect(rows.length).toBeGreaterThan(0);
  for (const { kind, pose } of rows) {
    const bones = await bonesOf(product, kind);
    expect(pose.joints.map(joint => joint.name), kind).toEqual(bones.map(bone => bone.name));
    expect(pose.joints.map(joint => joint.parent), kind).toEqual(bones.map(bone => bone.parent === null ? -1 : bones.findIndex(entry => entry.name === bone.parent)));
  }
}
/** The product with its look book edited by `edit`. */
async function withLookBook(product: ShardFolder, edit: (book: Looks & { skeletons: Record<string, unknown> }) => void): Promise<ShardFolder> {
  const book = structuredClone(await product.json<Looks & { skeletons: Record<string, unknown> }>(BOOK));
  edit(book);
  const json = (name: string): Promise<unknown> => name === BOOK ? Promise.resolve(structuredClone(book)) : product.json(name);
  return { ...product, json: json as ShardFolder['json'] };
}

test('HA15: the arena, taming and patrol poses are the bones of the look book the rows name', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  for (const name of [ACTORS, LOOKS]) expect(product.hasFile(name), name).toBe(false);
  for (const row of product.shardfile.rows.species) expect(row.book, row.kind).toBe(BOOK);
  const looks = await product.json<Looks>(BOOK);
  const custom = looks.rows.filter(row => row.rig === 'custom').map(row => row.kind), native = looks.rows.filter(row => row.rig !== 'custom').map(row => row.kind);
  expect(native).toEqual(expect.arrayContaining(['horse', 'argymaq', 'ghost-rider']));
  let drawn = 0;
  for (const kind of custom) {
    const poses = await readEncounterPoses(product, [kind]).catch((error: unknown) => error);
    if (poses instanceof Error) { expect(poses.message).toBe('Arena requires its original custom pose'); continue; }
    const { rows, animations } = poses as Awaited<ReturnType<typeof readEncounterPoses>>;
    await expectBones(product, rows);
    expect([...animations(() => 0).keys()]).toEqual([kind]);
    drawn++;
  }
  expect(drawn).toBeGreaterThan(0);
  await expectBones(product, await readTamingPoses(product, native));
  const files = patrolRowFiles(product);
  if (product.hasFile(files.rows)) await expectBones(product, (await readPatrolPoses(product, files)).rows);
});

test('HA15: a book without the skeleton, or without the kind, is refused by name', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  const lost = await withLookBook(product, book => { book.skeletons = {}; });
  await expect(readTamingPoses(lost, ['horse'])).rejects.toThrow(`Look book ${BOOK} has no horse.v1 skeleton for horse`);
  await expect(readTamingPoses(product, ['unicorn'])).rejects.toThrow('A tamed unicorn needs its native rig in the look book');
  const gone = await withLookBook(product, book => { book.rows = book.rows.filter(row => row.kind !== 'horse'); });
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
