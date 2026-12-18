import { expect, test } from 'vitest';
import { windPlanRows } from '../src/server/game/boss/windEliteNative';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { standPageRows } from '../src/shared/game/shardfile/encounterStands';
import { builtFolder } from '../src/test/game/builtFolder';

// HOST-AUDIT HA18 (lane elites-3): the wind host's rows (its lair, spec and offset, its strikes, its rock) ride in
// game/elites, the elite roster's own rows (riding.elites' `wind`), as the patrol page's elites carry them (no plan row
// carries them). Given them, the host reads no plan; without them, a plan stands no wind.
test('HA18 wind rows: game/elites\' rows stand the wind host with no plan at all; without them, none', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), rows = standPageRows(product.shardfile.encounters);
  const construct = rows.find(row => row.kind === 'patrol.elites'), patrol = product.shardfile.encounters.find(row => row.stand?.kind === 'patrol')?.stand;
  if (construct?.kind !== 'patrol.elites' || patrol?.kind !== 'patrol' || patrol.page?.elites === undefined) throw new Error('No patrol page elites');
  const profile = construct.rows.profiles.map(row => row.value as { pattern?: unknown }).find(value => value.pattern === 'wind'), rock = patrol.page.elites.rock;
  const wind = { profile, strikes: construct.rows.strikes, rock };
  const planless = { has: () => false, section: () => { throw new Error('The wind host read its plan'); } };
  expect(windPlanRows(planless as never, { wind })).toMatchObject({ rock });
  expect(windPlanRows(product)).toBeNull();
  expect(windPlanRows(planless as never, { kernels: [] })).toBeNull();
});
