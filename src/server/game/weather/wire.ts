import type { SimHost } from '@wildshard/engine/sim';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { publishWorldState, type StateNetRow } from '@wildshard/engine/sim/shardRows';
import type { WeatherContinuation } from '@wildshard/engine/world/weatherContinuation';
import { WEATHER_ROW } from '../../../shared/game/weather/feed';
import type { WeatherReactions } from './reactions';

interface Row { readonly name: string; value: number }

type Sky = Pick<WeatherContinuation, 'n' | 'state' | 'phaseLeft' | 'setMode' | 'force'> & { readonly registers?: Readonly<Record<string, number>>; readonly profile: Pick<WeatherContinuation['profile'], 'states' | 'modes'> };
const skies = new WeakMap<SimHost, Sky>();
/** HOST-AUDIT HA15: a weather channel's value on `host` (its sky's number or register), 0 when it has no sky or channel. */
export function hostWeatherChannel(host: SimHost, channel: string): number {
  const air = skies.get(host);
  return air === undefined ? 0 : air.n[channel] ?? air.registers?.[channel] ?? 0;
}
/** HOST-AUDIT HA9: whether a sky is published on `host` (a native plan's weather host, or the declared climate). */
export function hostHasWeather(host: SimHost): boolean { return skies.has(host); }
/** HOST-AUDIT HA18: how much of a declared weather holds on `host` now, 0 to 1: the sky's state is it, or it is not. */
export function hostWeatherShare(host: SimHost, weather: string): number { return skies.get(host)?.state === weather ? 1 : 0; }
/** HOST-AUDIT HA9: whether a weather owner already publishes `host`'s sky. */
export function hostSkyPublished(host: SimHost): boolean { return skies.has(host); }
/** Publish a sky as `state` rows, read only when a room samples them. A client's `netClimate` reads them back, and its setting and a dev's jump come back as an act. */
export function publishWeather(host: SimHost, air: Sky): void {
  skies.set(host, air);
  const phase: Row = { name: WEATHER_ROW.phase, value: 0 }, left: Row = { name: WEATHER_ROW.left, value: 0 };
  const numbers = Object.keys(air.n).map(id => ({ id, row: { name: WEATHER_ROW.number(id), value: 0 } }));
  const registers = Object.keys(air.registers ?? {}).map(id => ({ id, row: { name: WEATHER_ROW.register(id), value: 0 } }));
  const rows: readonly StateNetRow[] = [phase, left, ...numbers.map(({ row }) => row), ...registers.map(({ row }) => row)];
  publishWorldState(host, 'weather', () => {
    phase.value = air.profile.states.indexOf(air.state); left.value = Math.ceil(air.phaseLeft); // the HUD counts whole seconds, and a whole second is a row a second
    for (const { id, row } of numbers) row.value = air.n[id] ?? 0;
    for (const { id, row } of registers) row.value = air.registers?.[id] ?? 0;
    return rows;
  });
  actRoutes(host).climate = ({ op, name, at }) => {
    if (host.players.size > 1) return; // a room shares one sky, and no player's setting is everyone's weather
    if (op === 'mode') { if (Object.hasOwn(air.profile.modes, name)) air.setMode(name, at < 0 ? undefined : at); }
    else if (air.profile.states.includes(name)) air.force(name, at < 0 ? undefined : at);
  };
}

/** Publish a storm's events: each one's last fields and a serial that says it was raised again. */
export function publishStorm(host: SimHost, storm: WeatherReactions): void {
  const events = [...new Set(storm.rows.steps.flatMap(step => step.emit.map(row => row.event)))].map(event => {
    const serial: Row = { name: WEATHER_ROW.serial(event), value: 0 }, fields = Object.keys(storm.record(event)).filter(field => field !== 'age').map(field => ({ field, row: { name: WEATHER_ROW.field(event, field), value: 0 } }));
    storm.on(event, () => { serial.value++; });
    return { event, serial, fields };
  });
  const rows: readonly StateNetRow[] = events.flatMap(({ serial, fields }) => [serial, ...fields.map(({ row }) => row)]);
  publishWorldState(host, 'storm', () => {
    for (const { event, fields } of events) { const record = storm.record(event); for (const { field, row } of fields) row.value = record[field] ?? 0; }
    return rows;
  });
}
