import * as v from 'valibot';
import { declaredWaterBody } from '@wildshard/engine/world/water/declared';
import type { WaterBody } from '@wildshard/engine/world/water/body';
import { stepWaterClock, type WaterClock } from '@wildshard/engine/world/water/levelDriver';
import { waveClock } from '@wildshard/engine/world/waves';
import type { ShardRows } from '@wildshard/format/rows';
import { WaterSchema } from '@wildshard/format/water';
import { worldDaySeconds } from '../../../shared/game/looks/worldDay';

/** HOST-AUDIT HA10 (G4): the page's water clock, the server's law (`stepWaterClock`): the fixed-step seconds of its
 *  player's tick (the server's tick once the predictor adopts a frame), else the drawn swell's, and the shard's day. */
export function pageWaterClock(rows: Pick<ShardRows, 'days'>): WaterClock {
  return stepWaterClock(() => waveClock.stepped ?? waveClock.t, worldDaySeconds(rows));
}

/** Validate untrusted declarations and return fresh motor-compatible bodies for one level instance, driven levels on `clock`. */
export function shardfileWater(input: unknown, clock?: WaterClock): WaterBody[] { return v.parse(WaterSchema, input).map(row => declaredWaterBody(row, clock)); }
