// oxlint-disable-next-line import/no-nodejs-modules -- The workflow is a file.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { builtFolder } from '../src/test/game/builtFolder';
import { saveCycle } from './fixtures/bench/saveCycle';
import { rapier, resident, run } from './fixtures/netBots';

// ENGINE-BENCHMARKS EB17: a room's save, after its bots have moved the world, restores to a host whose own save is the same
// string: the digests are equal, so the save lost nothing the bench's digest sees.
test('a room saved after 60 ticks restores to the same save', async () => {
  const live = await resident('sunscar-dunes');
  try {
    run(live, { warm: 10, ticks: 60 });
    const save = await saveCycle(live, builtFolder('sunscar-dunes'), rapier);
    expect(save.digest).toMatch(/^[0-9a-f]{64}$/u);
    expect(save.restoredDigest).toBe(save.digest);
    expect(save.chars).toBeGreaterThan(0);
    for (const ms of [save.snapshotMs, save.serializeMs, save.decodeMs, save.restoreMs]) expect(ms).toBeGreaterThanOrEqual(0);
  } finally { live.dispose(); }
}, 30_000);

test('budgets.yml judges each room\'s save length, and a failed read fails the judge', () => {
  const budgets = readFileSync('.github/workflows/budgets.yml', 'utf8');
  expect(budgets).toMatch(/node src\/scripts\/bench\/tick\.mjs "\$slug" --runs 1 --measures "tmp\/budgets\/save-\$slug\.json"/u);
  expect(budgets).toMatch(/tmp\/budgets\/save-\*\.json; do/u);
  expect(budgets).toMatch(/SAVE_UNREAD:-\}" == 1 \]\]; then status=1/u);
});
