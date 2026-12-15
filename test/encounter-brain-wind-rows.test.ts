import { expect, test } from 'vitest';
import { serverPlanFeatures } from '../src/server/game/shardfile/serverPlan';
import { windPlanRows } from '../src/server/game/boss/windEliteNative';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { builtFolder } from '../src/test/game/builtFolder';

// HOST-AUDIT HA18 (lane elites-3): the wind host's rows (its lair, spec and offset, its strikes, its rock) ride in
// game/elites, the elite roster's own rows (riding.elites' `wind`), as the plan's `elite.construct` and `elite.entry`
// carried them. Given them, the host reads no plan; without them (a product built before), it reads its plan's.
test('HA18 wind rows: game/elites\' rows stand the wind host as the plan\'s did, with no plan at all', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), features = serverPlanFeatures(product);
  const construct = features.find(row => row.kind === 'elite.construct') as unknown as { rows: { profiles: { value: { pattern: string } }[]; strikes: unknown[] } };
  const entry = features.find(row => row.kind === 'elite.entry') as unknown as { rock: unknown };
  const wind = { profile: construct.rows.profiles.find(row => row.value.pattern === 'wind')?.value, strikes: construct.rows.strikes, rock: entry.rock };
  const planless = { has: () => false, section: () => { throw new Error('The wind host read its plan'); } };
  expect(windPlanRows(planless as never, { wind })).toEqual(windPlanRows(product));
  expect(windPlanRows(planless as never, { kernels: [] })).toBeNull();
});
