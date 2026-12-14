import { test } from 'vitest';
import { compare, lendReference, play } from './helpers/groundLawSides';

// HOST-AUDIT HA18 (lane pine-boss-2): Pine's Antler King on the ground brain (groundBrain.ts running groundLawReference,
// the law Pine's AssemblyScript module twins) plays the old ground host's pilot line for line to the win and out of the
// clearing, and again saved and restored mid-fight: in phase II (lanterns burning, thralls charging) and phase III (his
// lane charges). The old host's own restore says its room again (its view latches were not saved); the brain's are its
// memory, so a restored brain plays on as the unbroken old fight.

test('HA18 pine: the ground brain plays the old fight line for line, saved and restored in phase II and III alike', async () => {
  const old = await play(), back = lendReference();
  try {
    compare(old, await play());
    compare(old, await play({ saveAt: 1500 }));
    compare(old, await play({ saveAt: 2300 }));
  } finally { back(); }
}, 300_000);
