import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as v from 'valibot';
import { openArenaOf } from '../src/server/game/boss/openArenaNative';
import { openArenaBrainOf } from '../src/server/game/boss/openArenaBrain';
import { readArenaScriptData } from '../src/shared/game/boss/openArenaFight';
import { admittedResidents } from './fixtures/engine-lift/residents';
import { ProjectedState, ReturnProgram } from '../src/shared/game/population/returnProgram';
import { titanLawBrain, titanLawPoints } from './helpers/titanLawBrain';
import { productWaypoints } from '../src/shared/game/shardfile/waypoints';

// HOST-AUDIT HA18 step 2 (lane titan-11): the open arena stands the Storm Titan's brain from the product's own rows, as
// the room entry does the King's: the `storm-titan` encounter row's brain, its module the `actors/return-scripts` row it
// names, its reward and respawn points the row's. No loan. The products are Nalati plan/titan builds on the 0.114 patches
// (`out/nalati-titan`: `king,titan` on; `out/nalati-titan-off`: off), lane titan-11; main's pin carries neither.
// No pin carries them yet: without them the file skips (lane f114), as eng-113 held the King's until a `king` pin
const TITAN_BUILDS = ['nalati-titan', 'nalati-titan-off'].every(slug => existsSync(`out/${slug}/shard.json`));
const { input, open } = admittedResidents(TITAN_BUILDS ? ['nalati-titan', 'nalati-titan-off'] : []);
const FIGHT = 'combat/titan-fight.json', GEOMETRY = 'combat/titan-geometry.json';

test.skipIf(!TITAN_BUILDS)('HA18 titan product: the open arena stands the brain from the encounter row, its fight naming no attack program', async () => {
  const product = input('nalati-titan').product;
  if (product === undefined) throw new Error('No product');
  const row = product.shardfile.encounters.find(encounter => encounter.id === 'storm-titan');
  expect(row?.brain?.program).toBe('nalati.titan.projection');
  expect(productWaypoints(product).encounterRespawn('storm-titan')).toBeDefined();
  expect(row?.reward).toBeDefined();
  const data = await readArenaScriptData(product, { fight: FIGHT, geometry: GEOMETRY });
  expect(data.programs.attack).toBeUndefined();
  // the row Nalati writes is the engine's reference row (the law the room compare proved), memory and pose order alike
  expect(row?.brain).toEqual(titanLawBrain(data, GEOMETRY, 'nalati.titan.projection'));
  const live = await open('nalati-titan');
  try {
    expect(openArenaOf(live.host)).toBeUndefined();
    const owner = openArenaBrainOf(live.host);
    expect(owner?.encounter.boss.state).toBe('dormant');
  } finally { live.dispose(); }
}, 120_000);

test.skipIf(!TITAN_BUILDS)('HA18 titan product: the off build keeps the old fight and its attack program', async () => {
  const product = input('nalati-titan-off').product;
  if (product === undefined) throw new Error('No product');
  expect(product.shardfile.encounters.some(encounter => encounter.id === 'storm-titan')).toBe(false);
  const data = await readArenaScriptData(product, { fight: FIGHT, geometry: GEOMETRY });
  expect(v.is(v.object({ script: v.object({ module: v.string() }) }), data.programs.attack)).toBe(true);
  const live = await open('nalati-titan-off');
  try {
    expect(openArenaBrainOf(live.host)).toBeUndefined();
    expect(openArenaOf(live.host)).toBeDefined();
  } finally { live.dispose(); }
}, 120_000);

test.skipIf(!TITAN_BUILDS)('HA18 titan product: the respawn post and the row\'s reward are the law\'s own point answers', async () => {
  const on = input('nalati-titan').product, off = input('nalati-titan-off').product;
  if (on === undefined || off === undefined) throw new Error('No product');
  const row = on.shardfile.encounters.find(encounter => encounter.id === 'storm-titan');
  const post = productWaypoints(on).encounterRespawn('storm-titan')?.pose;
  const data = await readArenaScriptData(off, { fight: FIGHT, geometry: GEOMETRY }), attack = data.programs.attack;
  if (post === undefined || row?.reward === undefined || attack === undefined) throw new Error('No rows');
  const live = await open('nalati-titan-off');
  try {
    // the old fight's scratch life, as the arena asked it before step 2b
    const author = ReturnProgram.page(attack, live.host.scope), at = data.arena.anchor, c = data.arena.center, b = data.arena.body;
    const point = (respawn: boolean): Readonly<Record<string, number>> => new ProjectedState(data.script.fight, author)
      .event('point', { x: at.x, z: at.z, cx: c.x, cz: c.z, bodyX: b.x, bodyZ: b.z, amount: Number(respawn) });
    const respawn = point(true), reward = point(false), rows = titanLawPoints(data);
    // the post folds the yaw into one turn (HA29's posts)
    const turn = Math.PI * 2, yaw = respawn['yaw'] ?? Number.NaN, folded = yaw - turn * Math.round(yaw / turn);
    expect([post.x, post.y, post.z, post.yaw]).toEqual([respawn['x'], 0, respawn['z'], Object.is(folded, -0) ? 0 : folded]);
    expect([row.reward.at[0], row.reward.at[2]]).toEqual([reward['x'], reward['z']]);
    expect(rows).toEqual({ respawn: { x: respawn['x'], z: respawn['z'], yaw: respawn['yaw'] }, reward: { x: reward['x'], z: reward['z'] } });
  } finally { live.dispose(); }
}, 120_000);
