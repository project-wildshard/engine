import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { admitClientPlan } from '../src/client/game/shardfile/clientPlan';
import { prepareSlots } from '../src/server/game/boss/slotsNative';
import { builtFolder } from '../src/test/game/builtFolder';

// HOST-AUDIT HA18 (format 0.122.2; lane last-names): a patrol stand's `page` is the engine's `patrol.page` row, and its
// `elites` the `patrol.elites` and `patrol.elites.entry` rows. The pinned Nalati (r33 on, its night and elites on its night
// patrol's page) admits the three rows from the page alone, and its slots stand from it.
const nalati = () => loadHeadlessFolder(builtFolder('nalati-grasslands'));
const KINDS = ['patrol.page', 'patrol.elites', 'patrol.elites.entry'];

test('HA18 patrol page: the night and its elites stand from the patrol\'s page, never the plan', async () => {
  const product = await nalati();
  const plan = product.section('client/plan' as never) as { features: readonly { kind: string }[] };
  expect(plan.features.some(row => KINDS.includes(row.kind))).toBe(false);
  const rows = admitClientPlan(plan as never, product).features.filter(row => KINDS.includes(row.kind));
  expect(rows.map(row => row.kind).sort()).toEqual([...KINDS].sort());
  const night = rows.find(row => row.kind === 'patrol.page'), construct = rows.find(row => row.kind === 'patrol.elites');
  expect(construct).toMatchObject({ night: (night as { owner: string }).owner, weather: (night as { weather: string }).weather });
});

test('HA18 patrol page: the slots stand from the page', async () => {
  const product = await nalati(), patrol = product.shardfile.encounters.find(row => row.stand?.kind === 'patrol')?.stand;
  if (patrol?.kind !== 'patrol') throw new Error('No patrol');
  expect(await prepareSlots(product, patrol)).not.toBeNull();
});
