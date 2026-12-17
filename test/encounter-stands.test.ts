import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { standingHosts } from '../src/server/game/shardfile/nativeAssembly';
import { admitClientPlan } from '../src/client/game/shardfile/clientPlan';
import { builtFolder } from '../src/test/game/builtFolder';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { PINE_STANDS, standsMoved } from './helpers/standsMoved';

// HOST-AUDIT HA18 (lane enc-home, format 0.120): an encounter row's `stand` is its fight host row. The pinned Nalati with
// its boss and patrol rows moved onto its three fights' encounter rows (and the room fights' page entries onto their
// stands' `page`) stands the same hosts in the same order and admits the same page entries. On pins built with
// `encounters` on (D32: the only kind 0.120 admits) the product already carries its stands and the move is the identity. The
// play itself, tick for tick with saves both ways, is encounter-stands-world.test.ts.
const nalati = () => loadHeadlessFolder(builtFolder('nalati-grasslands'));
// D32 (f114-refit): format 0.121 has no `server/boss` or `server/patrol` section, so there is no sections' side to
// compare: the pin (Nalati r29 on, its fights on their stands) stands them from its encounters alone.
const has = (product: ShardFolder, name: string): boolean => (product as unknown as { has: (row: string) => boolean }).has(name);
const entries = (product: Parameters<typeof admitClientPlan>[1]) =>
  admitClientPlan(product.section('client/plan' as never), product).features.filter(row => row.kind === 'arena-room.entry')
    .map(row => JSON.stringify(row, Object.keys(row).sort())).sort();

test('HA18 stands: the encounters stand the boss and patrol hosts', async () => {
  const product = await nalati();
  expect(has(product, 'server/boss')).toBe(false);
  const hosts = (await standingHosts(product)).map(row => row.host);
  expect(hosts).toEqual(expect.arrayContaining(['boss.open-arena', 'encounter.patrol']));
});

test('HA18 stands: the room fights\' page entries stand from their stands', async () => {
  const product = await nalati();
  const plan = (product.section('client/plan' as never) as { features: readonly { kind: string }[] }).features;
  expect(plan.some(row => row.kind === 'arena-room.entry')).toBe(false);
  expect(entries(product)).toHaveLength(2);
});

// D32: format 0.120 has no server/boss or server/patrol section and no arena-room.entry kind, so a world naming its fights
// twice is refused by the format itself (encounter-stand.test.ts there); the engine's own refusals went with the additive
// state (plan/enc-home cfab9512f).

test('HA18 stands: Pine\'s King stands his ground fight from his encounter as server/boss stood it', async () => {
  const product = await loadHeadlessFolder(builtFolder('pine-hollow')), moved = standsMoved(product, PINE_STANDS);
  const hosts = await standingHosts(moved);
  expect(hosts.map(row => row.host)).toContain('boss.ground');
  expect(hosts).toEqual(await standingHosts(product));
});
