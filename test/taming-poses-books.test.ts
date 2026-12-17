// HOST-AUDIT HA17 (lane ha17-2): a native world's tamed bodies take their contact joints from the admitted look book
// (`actors/sheep.json`'s packed skeletons, `actors/species-looks.json`'s gait and stance), where a shard wrote them out
// as its own `sim/taming-poses.json`. HOST-AUDIT HA15 (lane f114-pins2): the pinned Nalati (r27) ships neither its own
// poses file nor those books, so the file-equals-books reference is retired; its tamed kinds' joints are the bones of the
// skeleton their look row names in the look book their species row names (`look/creature-books/<id>`), in parent order.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readTamingPoses } from '../src/server/game/population/encounterBook';
import { builtFolder } from '../src/test/game/builtFolder';

const POSES = 'sim/taming-poses.json', TAMING = 'server/taming.json';
interface LookBook { rows: { kind: string; skeleton: string; gait?: unknown; stance?: unknown }[];
  skeletons: Record<string, { name: string; parent: string | null; pos: [number, number, number] }[]> }

test('HA17: the tamed kinds\' joints are their look book\'s bones, with no poses file shipped', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  expect(product.hasFile(POSES)).toBe(false);
  const { kinds } = await product.json<{ kinds: string[] }>(TAMING), derived = await readTamingPoses(product, kinds);
  expect(derived.map(row => `${row.kind}/${row.variant}`)).toContain('argymaq/stallion');
  for (const kind of kinds) {
    const row = product.shardfile.rows.species.find(entry => entry.kind === kind);
    if (row?.sim === undefined || row.book === undefined) throw new Error(`${kind} has no species row naming its look book`);
    const book = await product.json<LookBook>(row.book), look = book.rows.find(entry => entry.kind === kind), bones = look === undefined ? undefined : book.skeletons[look.skeleton];
    if (look === undefined || bones === undefined) throw new Error(`${kind} has no look skeleton`);
    const own = derived.filter(entry => entry.kind === kind);
    expect(own.map(entry => entry.variant)).toEqual([...row.sim.variants, ...row.sim.spawnOnly ?? []].map(variant => variant.id));
    for (const { pose } of own) {
      expect(pose).toMatchObject({ custom: false, ...look.gait === undefined ? {} : { gait: look.gait }, ...look.stance === undefined ? {} : { pose: look.stance } });
      expect(pose.joints.map(joint => joint.name)).toEqual(bones.map(bone => bone.name));
      expect(pose.joints.map(joint => joint.parent)).toEqual(bones.map(bone => bone.parent === null ? -1 : bones.findIndex(entry => entry.name === bone.parent)));
    }
  }
});

test('HA17: a kind the look book draws as a custom rig, or does not hold, is refused by name', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  await expect(readTamingPoses(product, ['golden-king'])).rejects.toThrow('A tamed golden-king needs its native rig');
  await expect(readTamingPoses(product, ['unicorn'])).rejects.toThrow('Species unicorn names no look book and sim record');
});
