import { test } from 'vitest';
import { timedReference } from './helpers/timedLawReference';
import { timedWorld } from './helpers/timedWorld';

// HOST-AUDIT HA18 (lane nal-fights): Nalati's night patrol in a room, from its product, run by its own brain (the night's law) and by the
// same law as a lent brain (test/helpers/timedLawReference.ts), tick for tick from the night's first rider to the
// dawn: every body (the riders' places, memory and life), each arrow in flight, the shots and hits, the player and the
// world's streams. The brain's world, saved while the line rides and stood again, plays on alike (test/helpers/timedWorld.ts).
// J295 (lane f114): the run with its save was 66-69 s on CI, over the 60 s a file; the saved half is its own file (-saved).
test('HA18 timed: the room patrol run by its brain plays the product\'s own brain tick for tick, from the first rider to the dawn', async () => {
  const story = await timedWorld(rows => (_host, projections) => timedReference(rows.patrol, rows.motion, projections, { phases: rows.phases.patrol, aim: rows.ride.aim }), 'unbroken');
  console.info(JSON.stringify({ story: 'nal-fights timed world', ...story }));
}, 600_000);
