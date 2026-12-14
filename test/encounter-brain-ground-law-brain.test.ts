import { test } from 'vitest';
import { compare, lendReference, play } from './helpers/groundLawSides';

// HOST-AUDIT HA18 (lane pine-boss-2, the delete): the old `boss.ground` host is gone, and the pinned Pine's King runs his
// encounter row's brain, his own `behaviour/kingLaw.as` module. The engine's reference law (groundLawReference, which the
// old host was proven against tick for tick before the delete) lent in its place plays the module's pilot line for
// line to the win and out of the clearing, and again saved and restored in phase II and III.

test('HA18 pine: the reference law plays Pine\'s own module line for line, saved and restored in phase II and III alike', async () => {
  const old = await play(), back = lendReference();
  try {
    compare(old, await play());
    compare(old, await play({ saveAt: 1500 }));
    compare(old, await play({ saveAt: 2300 }));
  } finally { back(); }
}, 300_000);
