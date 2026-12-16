import { describe, expect, test } from 'vitest';
import { loadScaledMs } from './fixtures/loadBudget';
import { PINE_ELITE_PLAYS } from './helpers/scriptElitePlays';
import { pineElitesModule } from './helpers/scriptElitesFold';
import { folderProduct, paramsOf, playBoth } from './helpers/scriptEliteWorld';

// HOST-AUDIT HA18, HA15 (lane pine-elites-4): Pine's own build with `elites` on, no lent law. Its four encounter rows
// carry each law's brain over the `pine.elites` module and its spawn-script rows name no guest; the guest's room plays on
// Pine's build with `elites` off. Every play is the -world-as one, tick for tick, and the off room's save (an old save)
// and the on room's both stand on the on build. The two builds are candidates, not pins, so the file runs when
// WS_PINE_ELITES_BUILDS names them (`<off folder>:<on folder>`) until a Pine build with `elites` on is pinned.
const [off, on] = (process.env['WS_PINE_ELITES_BUILDS'] ?? '').split(':');
describe.skipIf(off === undefined || on === undefined || off === '' || on === '')('Pine\'s own elite brains (elites on)', () => {
  const products = async () => ({ old: await folderProduct(off ?? ''), brain: await folderProduct(on ?? '') });
  test('Pine\'s pine.elites module is the fold compiled here over its own params, and no guest row stands', async () => {
    const { old, brain: built } = await products(), module = await pineElitesModule(id => paramsOf(old, id));
    const rows = built.product.section('actors/return-scripts') as readonly { readonly id: string; readonly module: string }[];
    expect(rows.find(row => row.id === 'pine.elites')?.module).toBe(module.moduleRow.module);
    const steps = (built.product.section('actors/spawn-scripts') as readonly { readonly step: string }[]).map(row => row.step);
    expect(steps.filter(step => step.startsWith('pine.elite.'))).toEqual([]);
  }, loadScaledMs(60_000));
  for (const [name, play] of Object.entries(PINE_ELITE_PLAYS)) {
    test(`${name}: the product's own brain plays the guest, and both saves stand under it`, async () => {
      await playBoth(play, undefined, await products());
    }, loadScaledMs(120_000));
  }
});
