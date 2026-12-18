import { expect, test } from 'vitest';
import type { SimHost } from '@wildshard/engine/sim';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { timedLawModule } from './helpers/timedLawModule';
import { timedBrain } from './helpers/timedLawReference';
import { productRows, timedWorld } from './helpers/timedWorld';

// HOST-AUDIT HA18 (lane nal-fights): Nalati's night patrol in a room, from its product, run by its own brain (the night's law) and by the
// law as Nalati writes it (behaviour/timedBrain.as, test/helpers/timedLawModule.ts), compiled over the product's own
// patrol rows and lent beside the product's modules: tick for tick from the night's first rider to the dawn, two kills,
// saved mid-line and stood again (test/helpers/timedWorld.ts). The product cannot ship it yet: its return modules are
// format's eight already (project/journal/2026-12-13-nal-fights-timed-room.md).
const rows = await productRows(), brain = timedBrain(rows.patrol, rows.motion, 'combat/timed-encounters.json');
const AS = await timedLawModule(rows.patrol, rows.motion, brain, { phases: rows.phases.patrol, aim: rows.ride.aim });

// J295 (lane f114): with its save the run was 69 s on CI, over the 60 s a file; the saved half is its own file (-saved).
test('HA18 timed: the room patrol run by its AS law plays the product\'s own brain tick for tick, from the first rider to the dawn', async () => {
  // the law's module is lent to a scope of its own under the host's (the host's scope holds the product's loan)
  const story = await timedWorld(() => host => {
    const scope = host.scope.child('timed-law');
    AS.lend(scope);
    return ReturnProgram.native({ scope, groundHeightAt: (x: number, z: number) => host.groundHeightAt(x, z) } as unknown as SimHost, AS.row);
  }, 'unbroken');
  expect(story.kills).toBe(2);
  console.info(JSON.stringify({ story: 'nal-fights timed world AS', ...story }));
}, 600_000);
