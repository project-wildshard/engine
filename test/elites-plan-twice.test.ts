import { expect, test } from 'vitest';
import { nalati } from './helpers/elitesWorld';

// HOST-AUDIT HA17 (lane ha17-9): a world that names its elites twice, as the `riding.elites` rows and as the plan's
// `elites`, is refused (test/helpers/elitesWorld.ts). J295 (lane stack-polish): split from elites-plan-saves.
test('HA17 elites: a world naming its elites twice is refused', async () => {
  await expect(nalati('twice')).rejects.toThrow(/names its elites twice/);
}, 60_000);
