import { expect, test } from 'vitest';
import { compare, lendKingLaw, play } from './helpers/groundLawSides';

// HOST-AUDIT HA18 (lane pine-boss-2): the Antler King's AssemblyScript law (`kingLaw.as`, Pine's `behaviour/kingLaw.as`)
// on the ground brain plays the old ground host's pilot line for line to the win and out of the clearing, and again
// saved and restored in phase II and III; a deliberate break (a faster lane) turns the compare red.

test('HA18 pine: the AS law plays the old fight line for line, saved and restored in phase II and III alike', async () => {
  const old = await play(), back = await lendKingLaw();
  try {
    compare(old, await play());
    compare(old, await play({ saveAt: 1500 }));
    compare(old, await play({ saveAt: 2300 }));
  } finally { back(); }
}, 300_000);

test('HA18 pine: a deliberate break in the AS law turns the compare red', async () => {
  const old = await play({ ticks: 2600 }), back = await lendKingLaw({ breakLane: true });
  try {
    const broken = await play({ ticks: 2600 });
    expect(old.findIndex((line, i) => line !== broken[i])).toBeGreaterThan(0);
  } finally { back(); }
}, 300_000);
