import type { ShardRows } from '@wildshard/format/rows';
import { fnv1a32, Rng } from '@wildshard/format/seededRng';
import type { SimHost } from '@wildshard/engine/sim';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { publishDay } from '@wildshard/engine/sim/shardRows';
import { declaredDay, declaredWeather, declaredWeatherProfile, type PlainWeatherRow } from '../../../shared/game/shard/declaredRows';
import { hostHasWeather, hostSkyPublished, publishWeather } from '../weather/wire';
import { installClimateProgram, ProgramWeather } from '../weather/climateProgram';
import { climateProgramOf, weatherSeedOf } from '../../../shared/game/weather/climateProgramRows';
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
/** HOST-AUDIT HA9: the program file of the one plain row whose climate runs a program, if any. */
export function climateProgramFile(rows: Pick<ShardRows, 'weather'>): string | undefined {
  const files = rows.weather.flatMap(row => { const program = 'program' in row ? undefined : climateProgramOf(row); return program === undefined ? [] : [program.file]; });
  if (files.length > 1) throw new Error('A world runs one climate program');
  return files[0];
}
export function hostDay(host: SimHost): Pick<ReturnType<typeof declaredDay>, 'dayPhase' | 'nightPhases'> | undefined { return host.dayClock ?? climateDays.get(host); }

/**
 * A shard's authored day and weather on the server, which steps them and publishes them as rows. Like the page's own they
 * are no part of a save, so a world starts its sky where the shard authored it. A host with a director's clock keeps that one.
 * Weather draws from its own seed: the host's streams are in a save, and this may not change what one holds.
 */
export function installDeclaredClimate(host: SimHost, rows: Pick<ShardRows, 'days' | 'weather'> & Partial<Pick<ShardRows, 'strikes'>>,
  climate: Pick<ClimateHostPorts, 'field'> & { readonly sections?: (name: string) => unknown; readonly movers?: Parameters<typeof moverAnchors>[0];
    /** HOST-AUDIT HA9: the climate's program file, read (a climate with a `program` needs it). */
    readonly program?: unknown } = {}): void {
  const borrowed = host.dayClock, authored = rows.days[0], own = borrowed === undefined && authored !== undefined ? declaredDay(authored) : undefined, day = borrowed ?? own ?? null;
  if (own !== undefined) climateDays.set(host, own);
  // OF23e3: a row that names its program runs in its native assembly (`withProgramWeather`), not here
  const plain = rows.weather.flatMap(row => 'program' in row ? [] : [row]);
  // HOST-AUDIT HA9: a row's `seed` mixes the world seed into its own stream (else the row id's); a climate's program runs
  // over a chain whose moments it hears
  const streamOf = (row: PlainWeatherRow): Rng => new Rng(weatherSeedOf(row) === undefined ? fnv1a32(`${String(host.level.seed)}:${row.id}`) : host.level.seed ^ (weatherSeedOf(row) ?? 0));
  const weathers = plain.map(row => climateProgramOf(row) === undefined ? declaredWeather(row, streamOf(row)) : new ProgramWeather(declaredWeatherProfile(row), streamOf(row)));
  if (own !== undefined) { publishDay(host, own); actRoutes(host).day = phase => { if (host.players.size === 1 && !own.paused) own.phase = phase; }; }
  const [sky] = weathers;
  // HOST-AUDIT HA9: the one row with a climate runs it over its chain (after the chain steps), on its own stream
  const climateAt = plain.findIndex(row => row.climate !== undefined), climateRow = plain[climateAt], chain = weathers[climateAt];
  const climateRun = climateRow === undefined || chain === undefined ? null
    : installClimate(host, climateRow, chain, new Rng(fnv1a32(`${String(host.level.seed)}:${climateRow.id}:climate`)), {
      ...(climate.field === undefined ? {} : { field: climate.field }), ...(rows.strikes === undefined ? {} : { strikes: rows.strikes }),
      // HOST-AUDIT HA9: cover reads the shard's tag volumes (anchored ones where their anchors stand) and placed shelter
      ...(climate.sections === undefined || climateRow.climate === undefined ? {} : { cover: climateCoverPorts(climateRow.climate, climate.sections, climate.movers === undefined ? undefined : moverAnchors(climate.movers)) }) });
  const program = climateProgramOf(climateRow), programRun = program === undefined || climateRun === null || !(chain instanceof ProgramWeather) ? null
    : installClimateProgram(host, climateRow ?? { id: '' }, program, climate.program ?? (() => { throw new Error('A climate program needs its file'); })(), chain, climateRun.model);
  // the sky the page reads is the climate's chain when a row has one (it may not be the first), else the first row's; a
  // host whose sky another weather owner already publishes keeps that one
  const model = climateRun?.model, published = hostSkyPublished(host);
  if (published) { /* the other owner's sky stays */ }
  else if (model !== undefined && chain !== undefined) publishWeather(host, { get n() { return chain.n; }, get state() { return chain.state; }, get phaseLeft() { return chain.phaseLeft; },
    setMode: (mode, at) => { chain.setMode(mode, at); }, force: (state, at) => { chain.force(state, at); }, profile: chain.profile, registers: model.values });
  else if (sky !== undefined) publishWeather(host, sky);
  if (own === undefined && weathers.length === 0) return;
  host.onStep('climate.declared', dt => { own?.update(dt); climateRun?.hold(); for (const weather of weathers) weather.update(dt, day); programRun?.beat(dt); climateRun?.step(dt); });
}

/** HOST-AUDIT HA9: a native world whose plan publishes no weather runs a plain row's climate (an eased field moved onto the
 *  one weather), on the plan's own day; its quest holds read the world's flags. */
export function installNativeClimate(host: SimHost, rows: Pick<ShardRows, 'weather'> & Partial<Pick<ShardRows, 'strikes'>>): void {
  const climates = rows.weather.filter(row => !('program' in row) && row.climate !== undefined);
  if (climates.length > 0 && !hostHasWeather(host)) installDeclaredClimate(host, { days: [], weather: climates, ...(rows.strikes === undefined ? {} : { strikes: rows.strikes }) });
}
