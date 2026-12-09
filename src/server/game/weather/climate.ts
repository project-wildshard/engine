/**
 * HOST-AUDIT HA9 (G3): a plain weather row's `climate` on the server, which owns it. Each step after the chain's own it
 * reads the holds' flags, steps the climate (`shared/game/weather/climate.ts`), raises `weather:state` and
 * `weather:strike`, lands strikes (a `rows.strikes` row's damage and a push), pushes players with the wind and lifts
 * them in rising air, and publishes cells, wind and the last strike as `climate` rows the page reads. Like the chain
 * it is no part of a save: a world starts its climate where the shard authored it.
 */
import { Vector3 } from 'three';
import type { ShardRows } from '@wildshard/format/rows';
import type { WeatherClimate } from '@wildshard/format/weatherClimate';
import type { Rng } from '@wildshard/format/seededRng';
import type { SimHost } from '@wildshard/engine/sim';
import { publishWorldState, type StateNetRow } from '@wildshard/engine/sim/shardRows';
import { questBooks } from '@wildshard/engine/quest/players';
import { IMPULSE_DECAY_RATE } from '@wildshard/engine/player/impulse';
import type { Weather } from '@wildshard/engine/world/weather';
import { CLIMATE_ROW, ClimateModel, type ClimateCoverPorts, type ClimateFlag, type ClimatePoint } from '../../../shared/game/weather/climate';

type SimPlayer = SimHost['players'] extends Map<string, infer P> ? P : never;

/** What the climate reads beyond its row: declared state for its flags, the cover's volumes and shelter, strike rows. */
export interface ClimateHostPorts {
  /** A declared public field: `shared` reads the world's, `player` any present player's. */
  readonly field?: (scope: 'shared' | 'player', name: string) => number | undefined;
  readonly cover?: ClimateCoverPorts;
  readonly strikes?: ShardRows['strikes'];
}

/** A hold's flag on `host`: a quest's flag (the world's, or any present player's own), else a declared bool field. */
export function climateHostFlag(host: Pick<SimHost, 'flags' | 'quests' | 'players' | 'level' | 'questStore'>, field: ClimateHostPorts['field']): ClimateFlag {
  return (flag, quest) => {
    if (quest !== undefined) return host.flags.has(flag) || (host.players.size > 1 && questBooks(host).each().some(book => book.flags.has(flag)));
    const dot = flag.indexOf('.'), scope = flag.slice(0, dot), name = flag.slice(dot + 1);
    return (scope === 'shared' || scope === 'player') && field?.(scope, name) === 1;
  };
}

/** `row`'s climate over its chain on `host`, published; its owner calls `step` after the chain's each step. Null for a row without one. */
export function installClimate(host: SimHost, row: { readonly id: string; readonly climate?: WeatherClimate; readonly states: readonly { readonly id: string; readonly numbers: Readonly<Record<string, number>> }[] },
  weather: Weather, rng: Rng, ports: ClimateHostPorts = {}): { readonly model: ClimateModel; readonly step: (dt: number) => void } | null {
  const climate = row.climate;
  if (climate === undefined) return null;
  const model = new ClimateModel({ id: row.id, climate, states: row.states }, weather, rng, ports.cover ?? {});
  const flag = climateHostFlag(host, ports.field), strikeRows = new Map((ports.strikes ?? []).map(strike => [strike.id, strike]));
  const impulse = new Vector3(), points: ClimatePoint[] = [], standing: SimPlayer[] = [];
  const last = { serial: 0, index: -1, x: 0, z: 0 };
  const step = (dt: number): void => {
    points.length = 0; standing.length = 0;
    for (const player of host.players.values()) if (!host.parked.has(player.id)) { standing.push(player); points.push(player.position); }
    const out = model.step(dt, flag, points);
    for (const change of out.changes) host.events.emit('weather:state', { row: row.id, state: change.state, ...(change.cell === undefined ? {} : { cell: change.cell }) });
    for (const fall of out.strikes) {
      last.serial++; last.index = (climate.strikes ?? []).indexOf(fall.strike); last.x = fall.x; last.z = fall.z;
      host.events.emit('weather:strike', { row: row.id, strike: fall.strike.id, at: [fall.x, fall.z] });
      const hit = fall.strike.hit === undefined ? undefined : strikeRows.get(fall.strike.hit);
      for (const player of standing) {
        const { position } = player, dx = position.x - fall.x, dz = position.z - fall.z, d = Math.hypot(dx, dz);
        if (d > fall.strike.reach || (fall.strike.sheltered && model.cover.at(position.x, position.y, position.z) >= 0.5)) continue;
        if (hit !== undefined && hit.damage > 0) host.combat.hit({ source: 'env', sourceTags: [`weather.${fall.strike.id}`, ...hit.tags], target: player.health, amount: hit.damage,
          point: new Vector3(fall.x, position.y, fall.z), dir: new Vector3() });
        const push = fall.strike.push;
        if (push !== undefined && (push.speed > 0 || (push.up ?? 0) > 0)) {
          const along = d > 1e-6 ? push.speed / d : 0;
          player.addImpulse(impulse.set(dx * along, push.up ?? 0, dz * along));
        }
      }
    }
    // the wind's push and the lifts are steady: an impulse fed at the decay rate holds at the target speed
    const wind = climate.wind, feed = IMPULSE_DECAY_RATE * dt;
    if (wind !== undefined && wind.push > 0 && model.windSpeed > 0) {
      const { x, z } = model.windVector();
      for (const player of standing) if (model.cover.at(player.position.x, player.position.y, player.position.z) < 0.5) player.addImpulse(impulse.set(x * wind.push * feed, 0, z * wind.push * feed));
    }
    if (climate.lifts !== undefined) for (const player of standing) {
      const rise = model.liftAt(player.position);
      if (rise > 0) player.addImpulse(impulse.set(0, rise * feed, 0));
    }
  };
  const cellRows = model.cells.map(cell => ({ cell, x: { name: CLIMATE_ROW.cellX(cell.row.id), value: 0 }, z: { name: CLIMATE_ROW.cellZ(cell.row.id), value: 0 }, s: { name: CLIMATE_ROW.cellState(cell.row.id), value: -1 } }));
  const windRow = { name: CLIMATE_ROW.wind, value: 0 }, serial = { name: CLIMATE_ROW.strikeSerial, value: 0 }, strikeIndex = { name: CLIMATE_ROW.strikeIndex, value: -1 },
    strikeX = { name: CLIMATE_ROW.strikeX, value: 0 }, strikeZ = { name: CLIMATE_ROW.strikeZ, value: 0 };
  const rows: readonly StateNetRow[] = [windRow, serial, strikeIndex, strikeX, strikeZ, ...cellRows.flatMap(cell => [cell.x, cell.z, cell.s])];
  const states = row.states.map(state => state.id);
  publishWorldState(host, 'climate', () => {
    windRow.value = model.windSpeed; serial.value = last.serial; strikeIndex.value = last.index; strikeX.value = last.x; strikeZ.value = last.z;
    for (const { cell, x, z, s } of cellRows) { x.value = cell.x; z.value = cell.z; s.value = cell.active ? states.indexOf(cell.state) : -1; }
    return rows;
  });
  return { model, step };
}
