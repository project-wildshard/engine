import { test } from 'vitest';
import { timedReference } from './helpers/timedLawReference';
import { timedWorld } from './helpers/timedWorld';

// HOST-AUDIT HA18 (lane nal-fights): Nalati's night patrol in a room, from its product, run by its own brain (the night's law) and by the
// same law as a lent brain (test/helpers/timedLawReference.ts), tick for tick from the night's first rider to the
// dawn: every body (the riders' places, memory and life), each arrow in flight, the shots and hits, the player and the
// world's streams. The brain's world, saved while the line rides and stood again, plays on alike (test/helpers/timedWorld.ts).
// J295 (lane f114): the save after tick 2200, the line still riding, played on through the dawn (the strikes' half
// is -saved). this file is the saved half: the brain's world saved while the line rides and stood again plays on
// as the unbroken brain's (the product's own brain against the lent one is encounter-brain-timed-world.test.ts).
test('HA18 timed: the brain\'s room patrol, saved and stood again mid-line, plays on as the unbroken one, through the dawn', async () => {
  const story = await timedWorld(rows => (_host, projections) => timedReference(rows.patrol, rows.motion, projections, { phases: rows.phases.patrol, aim: rows.ride.aim }), 'saved', { saveAfter: 2200, stop: 3000 });
  console.info(JSON.stringify({ story: 'nal-fights timed world saved dawn', ...story }));
}, 600_000);
