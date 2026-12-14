import { expect, test } from 'vitest';
import { FIGHT, compare, play, pineProduct, world } from './helpers/groundLawSides';
import { groundBrainOf } from '../src/server/game/boss/groundBrain';

// HOST-AUDIT HA18 (lane pine-boss-2): Pine built with `boss` on (WS_HA_PORTS=boss, format 0.115) against Pine built with
// it off: the on build's King runs his encounter row's brain (his `behaviour/kingLaw.as` module, `pine.king.law`), the
// off build's the old `boss.ground` host. The pilot plays both line for line to the win and out of the clearing, and the
// on build again saved and restored in phase II and III. It runs where the on build is named (WS_PINE_BOSS_ON, and
// WS_PINE_BOSS_OFF for the off build, else CI's product): until Pine uploads with `boss` on, CI has no such build.
const ON = process.env['WS_PINE_BOSS_ON'], OFF = process.env['WS_PINE_BOSS_OFF'];

test.skipIf(ON === undefined)('HA18 pine: the boss-on build plays the boss-off build line for line, saved in phase II and III', async () => {
  const on = await pineProduct(ON), off = await pineProduct(OFF);
  expect(on.shard.encounters[0]?.brain?.program).toBe('pine.life.projection');
  expect(off.shard.encounters[0]?.brain).toBeUndefined();
  // the on build's King runs the product's brain, the off build's the old host
  for (const [product, brain] of [[on, true], [off, false]] as const) {
    const live = await world(undefined, product);
    try { expect(groundBrainOf(live.host, FIGHT) !== undefined).toBe(brain); } finally { live.dispose(); }
  }
  const old = await play({ product: off });
  compare(old, await play({ product: on }));
  compare(old, await play({ product: on, saveAt: 1500 }));
  compare(old, await play({ product: on, saveAt: 2300 }));
}, 300_000);
