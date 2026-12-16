// HOST-AUDIT HA17 (lane ha17-2): a native world's tamed bodies take their contact joints from the admitted look book
// (`actors/sheep.json`'s packed skeletons, `actors/species-looks.json`'s gait and stance), where a shard wrote them out
// as its own `sim/taming-poses.json`. The built Nalati's file is the reference: the books give the same rows.
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { readTamingPoses } from '../src/server/game/population/encounterBook';
import { builtFolder } from '../src/test/game/builtFolder';

const POSES = 'sim/taming-poses.json', TAMING = 'server/taming.json';

test('HA17: the tamed kinds\' joints from the look book are the shard\'s own taming poses', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  const { poses } = await product.json<{ poses: unknown[] }>(POSES), { kinds } = await product.json<{ kinds: string[] }>(TAMING);
  const derived = await readTamingPoses(product, kinds);
  expect(derived).toEqual(poses);
  expect(derived.map(row => `${row.kind}/${row.variant}`)).toContain('argymaq/stallion');
});

test('HA17: a kind the look book draws as a custom rig, or does not hold, is refused by name', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  await expect(readTamingPoses(product, ['golden-king'])).rejects.toThrow('A tamed golden-king needs its native rig');
  await expect(readTamingPoses(product, ['unicorn'])).rejects.toThrow('A tamed unicorn needs its native rig');
});
