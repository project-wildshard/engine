import type { ShardRows } from '@wildshard/format/rows';
import { fnv1a32, Rng } from '@wildshard/format/seededRng';
import type { SimHost } from '@wildshard/engine/sim';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { publishDay } from '@wildshard/engine/sim/shardRows';
import { declaredDay, declaredWeather } from '../../../shared/game/shard/declaredRows';
import { hostHasWeather, publishWeather } from '../weather/wire';
import { installClimate, type ClimateHostPorts } from '../weather/climate';
import { climateCoverPorts, moverAnchors } from '../../../shared/game/weather/climateCover';
import { stepWaterClock, type WaterClock } from '@wildshard/engine/world/water/levelDriver';
import { FIXED_STEP } from '@wildshard/engine/core/fixedStep';
import { worldDaySeconds } from '../../../shared/game/looks/worldDay';

const climateDays = new WeakMap<SimHost, Pick<ReturnType<typeof declaredDay>, 'dayPhase' | 'nightPhases'>>();
/** HOST-AUDIT HA10: the clock a driven water level reads on this host, the page's own law (`stepWaterClock`): its tick's
 *  fixed-step seconds, and days of the shard's `world/days` length (none without a row, so a tide by days stands still). */
export function hostWaterClock(host: SimHost, rows: Pick<ShardRows, 'days'>): WaterClock {
  // HOST-AUDIT HA16: a states driver's `when` reads the world's flags here; one player's own flags never move a shared body
  return { ...stepWaterClock(() => host.state.tick * FIXED_STEP, worldDaySeconds(rows)), flags: flag => host.flags.has(flag) };
}
/** The day `host` runs: its own clock, else the shard's authored `world/days` row this installed (OF29a's `time` reads it). */
export function hostDay(host: SimHost): Pick<ReturnType<typeof declaredDay>, 'dayPhase' | 'nightPhases'> | undefined { return host.dayClock ?? climateDays.get(host); }

/**
 * A shard's authored day and weather on the server, which steps them and publishes them as rows. Like the page's own they
 * are no part of a save, so a world starts its sky where the shard authored it. A host with a director's clock keeps that one.
 * Weather draws from its own seed: the host's streams are in a save, and this may not change what one holds.
 */
export function installDeclaredClimate(host: SimHost, rows: Pick<ShardRows, 'days' | 'weather'> & Partial<Pick<ShardRows, 'strikes'>>,
  climate: Pick<ClimateHostPorts, 'field'> & { readonly sections?: (name: string) => unknown; readonly movers?: Parameters<typeof moverAnchors>[0] } = {}): void {
  const borrowed = host.dayClock, authored = rows.days[0], own = borrowed === undefined && authored !== undefined ? declaredDay(authored) : undefined, day = borrowed ?? own ?? null;
  if (own !== undefined) climateDays.set(host, own);
  // OF23e3: a row that names its program runs in its native assembly (`withProgramWeather`), not here
  const plain = rows.weather.flatMap(row => 'program' in row ? [] : [row]);
  const weathers = plain.map(row => declaredWeather(row, new Rng(fnv1a32(`${String(host.level.seed)}:${row.id}`))));
  if (own !== undefined) { publishDay(host, own); actRoutes(host).day = phase => { if (host.players.size === 1 && !own.paused) own.phase = phase; }; }
  const [sky] = weathers;
  // HOST-AUDIT HA9: the one row with a climate runs it over its chain (after the chain steps), on its own stream
  const climateAt = plain.findIndex(row => row.climate !== undefined), climateRow = plain[climateAt], chain = weathers[climateAt];
  const climateRun = climateRow === undefined || chain === undefined ? null
    : installClimate(host, climateRow, chain, new Rng(fnv1a32(`${String(host.level.seed)}:${climateRow.id}:climate`)), {
      ...(climate.field === undefined ? {} : { field: climate.field }), ...(rows.strikes === undefined ? {} : { strikes: rows.strikes }),
      // HOST-AUDIT HA9: cover reads the shard's tag volumes (anchored ones where their anchors stand) and placed shelter
      ...(climate.sections === undefined || climateRow.climate === undefined ? {} : { cover: climateCoverPorts(climateRow.climate, climate.sections, climate.movers === undefined ? undefined : moverAnchors(climate.movers)) }) });
  // the sky the page reads is the climate's chain when a row has one (it may not be the first), else the first row's
  const model = climateRun?.model;
  if (model !== undefined && chain !== undefined) publishWeather(host, { get n() { return chain.n; }, get state() { return chain.state; }, get phaseLeft() { return chain.phaseLeft; },
    setMode: (mode, at) => { chain.setMode(mode, at); }, force: (state, at) => { chain.force(state, at); }, profile: chain.profile, registers: model.values });
  else if (sky !== undefined) publishWeather(host, sky);
  if (own === undefined && weathers.length === 0) return;
  host.onStep('climate.declared', dt => { own?.update(dt); climateRun?.hold(); for (const weather of weathers) weather.update(dt, day); climateRun?.step(dt); });
}

/** HOST-AUDIT HA9: a native world whose plan publishes no weather runs a plain row's climate (an eased field moved onto the
 *  one weather), on the plan's own day; its quest holds read the world's flags. */
export function installNativeClimate(host: SimHost, rows: Pick<ShardRows, 'weather'> & Partial<Pick<ShardRows, 'strikes'>>): void {
  const climates = rows.weather.filter(row => !('program' in row) && row.climate !== undefined);
  if (climates.length > 0 && !hostHasWeather(host)) installDeclaredClimate(host, { days: [], weather: climates, ...(rows.strikes === undefined ? {} : { strikes: rows.strikes }) });
}
