// HOST-AUDIT HA15 (lane ha15-4, the delete): a kind's look and contact bones come only from the look book its species
// row names (`book`, format 0.119: `look/creature-books/<id>` with each skeleton's bones), beside the row's `sim` record.
// No shard's own books (`actors/species-looks.json`, `actors/sheep.json`'s packed bodies) are read. The look book was
// proven equal to those books on plan/ha15-4 (d84e72af6); this test needs a `creatures` pin.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readEncounterPoses, readTamingPoses } from '../src/server/game/population/encounterBook';
import { readPatrolPoses } from '../src/server/game/boss/patrolNative';
import { builtFolder } from '../src/test/game/builtFolder';
import { patrolRowFiles } from './fixtures/patrolRowFiles';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';

const BOOK = 'look/creature-books/grasslands.json';
interface Looks { rows: { kind: string; skeleton: string; rig?: string }[]; skeletons?: Record<string, unknown> }

// HOST-AUDIT HA15 (lane f114-pins2): the pinned Nalati (r27) is an on build: its rows name the look book and it ships
// neither old book. Each kind's poses are the bones of the skeleton its look row names in the look book its row names.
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
  for (const name of ['actors/sheep.json', 'actors/species-looks.json']) expect(product.hasFile(name), name).toBe(false);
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
  const gone = await withLookBook(product, book => { book.rows = book.rows.filter(row => row.kind !== 'horse'); });
  await expect(readTamingPoses(gone, ['horse'])).rejects.toThrow('A tamed horse needs its native rig in the look book');
});

test('HA15: a row naming no look book, or a book without the skeleton, is refused by name', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  const rows = (edit: (row: ShardFolder['shardfile']['rows']['species'][number]) => object): ShardFolder => ({ ...product,
    shardfile: { ...product.shardfile, rows: { ...product.shardfile.rows, species: product.shardfile.rows.species.map(edit) } } } as ShardFolder);
  const bare = rows(({ book: _book, ...row }) => row);
  await expect(readTamingPoses(bare, ['horse'])).rejects.toThrow('Species horse names no look book and sim record');
  const book = await product.json<Looks>(BOOK);
  const lost = { ...product, json: ((name: string) => name === BOOK ? Promise.resolve({ ...book, skeletons: {} }) : product.json(name)) as ShardFolder['json'] };
  await expect(readTamingPoses(lost, ['horse'])).rejects.toThrow(`Look book ${BOOK} has no`);
  await expect(readTamingPoses(product, ['unicorn'])).rejects.toThrow('Species unicorn names no look book and sim record');
});
