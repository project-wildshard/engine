import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { standingHosts } from '../src/server/game/shardfile/nativeAssembly';
import { admitClientPlan } from '../src/client/game/shardfile/clientPlan';
import { builtFolder } from '../src/test/game/builtFolder';
import { NALATI_STANDS, PINE_STANDS, standsMoved } from './helpers/standsMoved';

// HOST-AUDIT HA18 (lane enc-home, format 0.120): an encounter row's `stand` is its fight host row. The pinned Nalati with
// its boss and patrol rows moved onto its three fights' encounter rows (and the room fights' page entries onto their
// stands' `page`) stands the same hosts in the same order and admits the same page entries; naming both is refused. The
// play itself, tick for tick with saves both ways, is encounter-stands-world.test.ts.
const nalati = () => loadHeadlessFolder(builtFolder('nalati-grasslands'));
const entries = (product: Parameters<typeof admitClientPlan>[1]) =>
  admitClientPlan(product.section('client/plan' as never), product).features.filter(row => row.kind === 'arena-room.entry')
    .map(row => JSON.stringify(row, Object.keys(row).sort())).sort();

test('HA18 stands: the encounters stand the boss and patrol hosts their sections stood', async () => {
  const product = await nalati(), moved = standsMoved(product, NALATI_STANDS);
  expect((moved as unknown as { has: (name: string) => boolean }).has('server/boss')).toBe(false);
  const hosts = await standingHosts(moved);
  expect(hosts.map(row => row.host)).toContain('boss.open-arena');
  expect(hosts).toEqual(await standingHosts(product));
});

test('HA18 stands: the room fights\' page entries stand from their stands', async () => {
  const product = await nalati(), moved = standsMoved(product, NALATI_STANDS);
  const plan = (moved.section('client/plan' as never) as { features: readonly { kind: string }[] }).features;
  expect(plan.some(row => row.kind === 'arena-room.entry')).toBe(false);
  expect(entries(moved)).toHaveLength(2);
  expect(entries(moved)).toEqual(entries(product));
});

test('HA18 stands: a world naming its fights twice is refused', async () => {
  const twice = standsMoved(await nalati(), NALATI_STANDS, true);
  await expect(standingHosts(twice)).rejects.toThrow(/server\/boss and the encounters' stands/u);
  expect(() => admitClientPlan(twice.section('client/plan' as never), twice)).toThrow(/stand and a plan row/u);
});

test('HA18 stands: Pine\'s King stands his ground fight from his encounter as server/boss stood it', async () => {
  const product = await loadHeadlessFolder(builtFolder('pine-hollow')), moved = standsMoved(product, PINE_STANDS);
  const hosts = await standingHosts(moved);
  expect(hosts.map(row => row.host)).toContain('boss.ground');
  expect(hosts).toEqual(await standingHosts(product));
});
