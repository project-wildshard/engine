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

// J295 (lane f114): the save after tick 2200, the line still riding, played on through the dawn (the strikes' half
// is -saved). the saved half of encounter-brain-timed-world-as: the AS law's world saved mid-line plays on as the
// unbroken one.
test('HA18 timed: the room patrol run by its AS law, saved and stood again mid-line, plays on as the unbroken one, through the dawn', async () => {
  // the law's module is lent to a scope of its own under the host's (the host's scope holds the product's loan)
  const story = await timedWorld(() => host => {
    const scope = host.scope.child('timed-law');
    AS.lend(scope);
    return ReturnProgram.native({ scope, groundHeightAt: (x: number, z: number) => host.groundHeightAt(x, z) } as unknown as SimHost, AS.row);
  }, 'saved', { saveAfter: 2200, stop: 3000 });
  expect(story.kills).toBe(2);
  console.info(JSON.stringify({ story: 'nal-fights timed world AS saved dawn', ...story }));
}, 600_000);
