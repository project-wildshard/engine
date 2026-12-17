import { expect, test } from 'vitest';
import { openArenaBrainOf } from '../src/server/game/boss/openArenaBrain';
import { readArenaScriptData } from '../src/shared/game/boss/openArenaFight';
import { admittedResidents } from './fixtures/engine-lift/residents';
import { titanLawBrain } from './helpers/titanLawBrain';
import { productWaypoints } from '../src/shared/game/shardfile/waypoints';
import { fightFile, liveFights } from './fixtures/fightRows';
// HOST-AUDIT HA18 (lane f114-pins2): the Titan's files as his fight row names them (Nalati r29 renames them and stands the
// row from his encounter)
const FIGHTS = liveFights('nalati-grasslands'), TITAN_FIGHT = fightFile(FIGHTS, 'nalati.titan', 'fight'), TITAN_GEOMETRY = fightFile(FIGHTS, 'nalati.titan', 'geometry');

// HOST-AUDIT HA18 step 2 (lane titan-11): the open arena stands the Storm Titan's brain from the product's own rows, as
// the room entry does the King's: the `storm-titan` encounter row's brain, its module the `actors/return-scripts` row it
// names, its reward and respawn points the row's. Since step 4 the pinned product is Nalati's `king,titan` build.
const { input, open } = admittedResidents(['nalati-grasslands']);
const FIGHT = TITAN_FIGHT, GEOMETRY = TITAN_GEOMETRY;

test('HA18 titan product: the open arena stands the brain from the encounter row, its fight naming no attack program', async () => {
  const product = input('nalati-grasslands').product;
  if (product === undefined) throw new Error('No product');
  const row = product.shardfile.encounters.find(encounter => encounter.id === 'storm-titan');
  expect(row?.brain?.program).toBe('nalati.titan.projection');
  // format 0.113 moved an encounter's respawn to the `world/waypoints` post naming it (HA29)
  expect(productWaypoints(product).encounterRespawn('storm-titan')?.pose).toBeDefined();
  expect(row?.reward).toBeDefined();
  const data = await readArenaScriptData(product, { fight: FIGHT, geometry: GEOMETRY });
  expect(data.programs.attack).toBeUndefined();
  // the row Nalati writes is the engine's reference row (the law the room compare proved), memory and pose order alike
  expect(row?.brain).toEqual(titanLawBrain(data, GEOMETRY, 'nalati.titan.projection'));
  const live = await open('nalati-grasslands');
  try {
    const owner = openArenaBrainOf(live.host);
    expect(owner?.encounter.boss.state).toBe('dormant');
  } finally { live.dispose(); }
}, 120_000);
