import * as v from 'valibot';
import { declaredWaterBody } from '@wildshard/engine/world/water/declared';
import type { WaterBody } from '@wildshard/engine/world/water/body';
import { stepWaterClock, type WaterClock } from '@wildshard/engine/world/water/levelDriver';
import { waveClock } from '@wildshard/engine/world/waves';
import type { ShardRows } from '@wildshard/format/rows';
import { WaterSchema } from '@wildshard/format/water';
import { worldDaySeconds } from '../../../shared/game/looks/worldDay';
import type { Scope } from '@wildshard/engine/app/scope';

/** HOST-AUDIT HA16: the flags a page's driven water reads (its player's quest flags, the world's among them), set by the
 *  entered page's quests for as long as its scope lives; none before. One page plays at a time. */
let pageFlags: ((flag: string) => boolean) | null = null;
export function setPageWaterFlags(scope: Scope, read: (flag: string) => boolean): void {
  pageFlags = read;
  scope.onDispose(() => { if (pageFlags === read) pageFlags = null; });
}

/** HOST-AUDIT HA10 (G4): the page's water clock, the server's law (`stepWaterClock`): the fixed-step seconds of its
 *  player's tick (the server's tick once the predictor adopts a frame), else the drawn swell's, and the shard's day. */
export function pageWaterClock(rows: Partial<Pick<ShardRows, 'days'>> | undefined): WaterClock {
  // the day's length is read once, when a driven level first asks for days
  let clock: WaterClock | undefined;
  const seconds = (): number => waveClock.stepped ?? waveClock.t;
  return { seconds, days: () => (clock ??= stepWaterClock(seconds, worldDaySeconds(rows))).days?.() ?? 0, flags: flag => pageFlags?.(flag) ?? false };
}


/** Validate untrusted declarations and return fresh motor-compatible bodies for one level instance, driven levels on `clock`. */
export function shardfileWater(input: unknown, clock?: WaterClock): WaterBody[] { return v.parse(WaterSchema, input).map(row => declaredWaterBody(row, clock)); }
