import { expect, test } from 'vitest';
import { environmentReference, NALATI_ENVIRONMENT } from './helpers/environmentLawReference';
import { environmentWorld } from './helpers/environmentWorld';

// HOST-AUDIT HA17 (lane ha17-5): a brain a trillionth off the host's law is caught at once (test/helpers/environmentWorld.ts).
// J295: one play a file; split from environment-brain-saves.test.ts (lane int-polish, 0.118).
test('HA17 environment: a brain a trillionth off the host\'s flatten is caught', async () => {
  await expect(environmentWorld(() => environmentReference({ ...NALATI_ENVIRONMENT, flatten: NALATI_ENVIRONMENT.flatten + 1e-12 }), {}, { ticks: 20, savedAt: 1000 }))
    .rejects.toThrow(/tick \d+/u);
}, 60_000);
