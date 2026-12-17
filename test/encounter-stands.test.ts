import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { standingHosts } from '../src/server/game/shardfile/nativeAssembly';
import { admitClientPlan } from '../src/client/game/shardfile/clientPlan';
import { builtFolder } from '../src/test/game/builtFolder';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { NALATI_STANDS, PINE_STANDS, standsMoved, standsReturned } from './helpers/standsMoved';

// HOST-AUDIT HA18 (lane enc-home, format 0.120): an encounter row's `stand` is its fight host row. The pinned Nalati with
// its boss and patrol rows moved onto its three fights' encounter rows (and the room fights' page entries onto their
// stands' `page`) stands the same hosts in the same order and admits the same page entries; naming both is refused. The
// play itself, tick for tick with saves both ways, is encounter-stands-world.test.ts.
const nalati = () => loadHeadlessFolder(builtFolder('nalati-grasslands'));
// HOST-AUDIT HA18 (lane f114-pins2): from Nalati r29 (`encounters` on) the pin ships its fights on their stands, so the
// sections' side is the pin with its stands returned to the sections; before, the stands' side is the pin's rows moved.
const has = (product: ShardFolder, name: string): boolean => (product as unknown as { has: (row: string) => boolean }).has(name);
const sides = (product: ShardFolder): { readonly sections: ShardFolder; readonly stands: ShardFolder } =>
  has(product, 'server/boss') ? { sections: product, stands: standsMoved(product, NALATI_STANDS) } : { sections: standsReturned(product), stands: product };
const twice = (product: ShardFolder): ShardFolder => has(product, 'server/boss') ? standsMoved(product, NALATI_STANDS, true) : standsReturned(product, true);
const entries = (product: Parameters<typeof admitClientPlan>[1]) =>
  admitClientPlan(product.section('client/plan' as never), product).features.filter(row => row.kind === 'arena-room.entry')
    .map(row => JSON.stringify(row, Object.keys(row).sort())).sort();

test('HA18 stands: the encounters stand the boss and patrol hosts their sections stood', async () => {
  const { sections, stands } = sides(await nalati());
  expect(has(stands, 'server/boss')).toBe(false);
  expect(has(sections, 'server/boss')).toBe(true);
  const hosts = await standingHosts(stands);
  expect(hosts.map(row => row.host)).toContain('boss.open-arena');
  expect(hosts).toEqual(await standingHosts(sections));
});

test('HA18 stands: the room fights\' page entries stand from their stands', async () => {
  const { sections, stands } = sides(await nalati());
  const plan = (stands.section('client/plan' as never) as { features: readonly { kind: string }[] }).features;
  expect(plan.some(row => row.kind === 'arena-room.entry')).toBe(false);
  expect(entries(stands)).toHaveLength(2);
  expect(entries(stands)).toEqual(entries(sections));
});

test('HA18 stands: a world naming its fights twice is refused', async () => {
  const both = twice(await nalati());
  await expect(standingHosts(both)).rejects.toThrow(/server\/boss and the encounters' stands/u);
  expect(() => admitClientPlan(both.section('client/plan' as never), both)).toThrow(/stand and a plan row/u);
});

test('HA18 stands: Pine\'s King stands his ground fight from his encounter as server/boss stood it', async () => {
  const product = await loadHeadlessFolder(builtFolder('pine-hollow')), moved = standsMoved(product, PINE_STANDS);
  const hosts = await standingHosts(moved);
  expect(hosts.map(row => row.host)).toContain('boss.ground');
  expect(hosts).toEqual(await standingHosts(product));
});
