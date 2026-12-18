import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { admitClientPlan } from '../src/client/game/shardfile/clientPlan';
import { prepareSlots } from '../src/server/game/boss/slotsNative';
import { builtFolder } from '../src/test/game/builtFolder';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { patrolPageMoved } from './helpers/patrolPageMoved';

// HOST-AUDIT HA18 (lane nalati-r4, format 0.122.2): a patrol stand's `page` holds what the plan's `timed.encounters`
// row held, and its `elites` what `elite.construct` and `elite.entry` held. The pinned Nalati with the three rows moved
// onto its night patrol's page admits the same three rows (less the fields no engine reads) and its slots stand from
// the page; the play, tick for tick with saves both ways, is encounter-stands-patrol-page-world.test.ts.
const nalati = () => loadHeadlessFolder(builtFolder('nalati-grasslands'));
const KINDS = ['timed.encounters', 'elite.construct', 'elite.entry'];
const DROPPED: Readonly<Record<string, readonly string[]>> = { 'timed.encounters': ['species'], 'elite.construct': ['fight'], 'elite.entry': [] };
const rows = (product: ShardFolder) => admitClientPlan(product.section('client/plan' as never), product).features
  .filter(row => KINDS.includes(row.kind)).map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !(DROPPED[row.kind] ?? []).includes(key))))
  .sort((a, b) => String(a['kind']).localeCompare(String(b['kind'])));

test('HA18 patrol page: the night and its elites stand from the patrol\'s page as the plan rows stood them', async () => {
  const product = await nalati(), moved = patrolPageMoved(product);
  const plan = (moved.section('client/plan' as never) as { features: readonly { kind: string }[] }).features;
  expect(plan.some(row => KINDS.includes(row.kind))).toBe(false);
  expect(rows(moved)).toEqual(rows(product));
  expect(rows(moved)).toHaveLength(3);
});

test('HA18 patrol page: a plan that also names a row the page stands is refused', async () => {
  const product = await nalati(), moved = patrolPageMoved(product);
  const plan = product.section('client/plan' as never) as { features: readonly { kind: string }[] };
  const night = plan.features.find(row => row.kind === 'timed.encounters');
  expect(() => admitClientPlan({ ...plan, features: [...(moved.section('client/plan' as never) as typeof plan).features, night] }, moved))
    .toThrow('timed.encounters row is named by both');
});

test('HA18 patrol page: the slots stand from the page with no plan row', async () => {
  const moved = patrolPageMoved(await nalati()), patrol = moved.shardfile.encounters.find(row => row.stand?.kind === 'patrol')?.stand;
  if (patrol?.kind !== 'patrol') throw new Error('No patrol');
  expect(await prepareSlots(moved, patrol)).not.toBeNull();
});
