/**
 * HOST-AUDIT HA9 (G3): a plain weather row's `climate` on the server, which owns it. Each step after the chain's own it
 * reads the holds' flags, steps the climate (`shared/game/weather/climate.ts`), raises `weather:state` and
 * `weather:strike`, lands strikes (a `rows.strikes` row's damage and a push), pushes players with the wind and lifts
 * them in rising air, and publishes cells, wind and the last few strikes as `climate` rows the page reads. Its wind is
 * lent to the host's other bodies (`hostClimateWind`: a vehicle's sail). Like the chain
 * it is no part of a save: a world starts its climate where the shard authored it.
 */
import { Vector3 } from 'three';
import type { ShardRows } from '@wildshard/format/rows';
import type { WeatherClimate, WeatherCondition } from '@wildshard/format/weatherClimate';
import type { Rng } from '@wildshard/format/seededRng';
import type { SimHost } from '@wildshard/engine/sim';
import { publishWorldState, type StateNetRow } from '@wildshard/engine/sim/shardRows';
import { questBooks } from '@wildshard/engine/quest/players';
import type { Weather } from '@wildshard/engine/world/weather';
import { CLIMATE_ROW, STRIKE_RING, ClimateModel, climateCellWeight, climateConditionHolds, type ClimateCondition, type ClimateCoverPorts, type ClimatePoint, type ClimateWindNow } from '../../../shared/game/weather/climate';

type SimPlayer = SimHost['players'] extends Map<string, infer P> ? P : never;

/** What the climate reads beyond its row: declared state for its flags, the cover's volumes and shelter, strike rows. */
export interface ClimateHostPorts {
  /** A declared public field: `shared` reads the world's, `player` the named present player's. */
  readonly field?: (scope: 'shared' | 'player', name: string, player: string | undefined) => number | undefined;
  readonly cover?: ClimateCoverPorts;
  readonly strikes?: ShardRows['strikes'];
}

/** A hold's condition on `host`, read against one flag book at a time: a quest hold the world's flags (alone, the lead's
 *  book) or one present player's own; a field hold the world's shared fields, or one present player's with them. */
export function climateHostCondition(host: Pick<SimHost, 'flags' | 'quests' | 'players' | 'parked' | 'level' | 'questStore'>, field: ClimateHostPorts['field']): ClimateCondition {
  let book: { has: (flag: string) => boolean } = host.flags, player: string | undefined;
  const inBook = (flag: string): boolean => book.has(flag);
  const inFields = (flag: string): boolean => {
    const dot = flag.indexOf('.'), scope = flag.slice(0, dot), name = flag.slice(dot + 1);
    return (scope === 'shared' || (scope === 'player' && player !== undefined)) && field?.(scope, name, player) === 1;
  };
  /** Whether a condition names a player's own field, so it reads only against present players (cached per row). */
  const perPlayer = new WeakMap<WeatherCondition, boolean>();
  const namesPlayer = (condition: WeatherCondition): boolean => {
    let names = perPlayer.get(condition);
    if (names === undefined) {
      names = [condition.all, condition.any, condition.none, condition.count?.of].some(list => list?.some(flag => flag.startsWith('player.')) === true);
      perPlayer.set(condition, names);
    }
    return names;
  };
  return (condition, quest) => {
    if (quest !== undefined) {
      // alone (or with no one standing), the world's flags are the lead's book; in a room each standing player's own book
      // is read whole, and a parked seat's book does not count
      let active = 0;
      for (const id of host.players.keys()) if (!host.parked.has(id)) active++;
      if (active === 0 || host.players.size <= 1) { book = host.flags; return climateConditionHolds(condition, inBook); }
      for (const each of questBooks(host).each()) {
        if (host.parked.has(each.player)) continue;
        book = each.flags; if (climateConditionHolds(condition, inBook)) return true;
      }
      return false;
    }
    if (!namesPlayer(condition)) { player = undefined; return climateConditionHolds(condition, inFields); }
    for (const id of host.players.keys()) { if (host.parked.has(id)) continue; player = id; if (climateConditionHolds(condition, inFields)) return true; }
    return false;
  };
}

/** Each host's running climate wind, read by the bodies that sail on it (`hostClimateWind`). */
const hostWinds = new WeakMap<SimHost, { readonly model: ClimateModel; readonly now: { dir: number; speed: number; top: number } }>();
/** The wind of the climate running on `host` now (one held object, refreshed on each read), or null: no climate, or one
 *  that declares no wind. Bodies that read a declared wind (a vehicle's sail) follow it while it blows. */
export function hostClimateWind(host: SimHost): ClimateWindNow | null {
  const held = hostWinds.get(host);
  if (held === undefined) return null;
  held.now.dir = held.model.windDir; held.now.speed = held.model.windSpeed;
  return held.now;
}

/** `row`'s climate over its chain on `host`, published; its owner calls `step` after the chain's each step. Null for a row without one. */
export function installClimate(host: SimHost, row: { readonly id: string; readonly climate?: WeatherClimate; readonly states: readonly { readonly id: string; readonly numbers: Readonly<Record<string, number>> }[] },
  weather: Weather, rng: Rng, ports: ClimateHostPorts = {}): { readonly model: ClimateModel; readonly hold: () => void; readonly step: (dt: number) => void } | null {
  const climate = row.climate;
  if (climate === undefined) return null;
  const model = new ClimateModel({ id: row.id, climate, states: row.states }, weather, rng, ports.cover ?? {});
  if (climate.wind !== undefined) hostWinds.set(host, { model, now: { dir: model.windDir, speed: 0, top: climate.wind.speed[1] } });
  const condition = climateHostCondition(host, ports.field), strikeRows = new Map((ports.strikes ?? []).map(strike => [strike.id, strike]));
  const impulse = new Vector3(), points: ClimatePoint[] = [], standing: SimPlayer[] = [];
  let serialNow = 0;
  const ring = Array.from({ length: STRIKE_RING }, (_, slot) => ({ index: { name: CLIMATE_ROW.strikeIndex(slot), value: -1 },
    x: { name: CLIMATE_ROW.strikeX(slot), value: 0 }, z: { name: CLIMATE_ROW.strikeZ(slot), value: 0 } }));
  const step = (dt: number): void => {
    points.length = 0; standing.length = 0;
    for (const player of host.players.values()) if (!host.parked.has(player.id)) { standing.push(player); points.push(player.position); }
    const out = model.step(dt, points);
    for (const change of out.changes) {
      // a cell's turn names the players standing in it (a quest's `weather` trigger with a `cell` raises its flag on them)
      const cell = change.cell === undefined ? undefined : model.cells.find(now => now.row.id === change.cell);
      host.events.emit('weather:state', { row: row.id, state: change.state, ...(change.cell === undefined ? {} : { cell: change.cell,
        players: cell === undefined ? [] : standing.filter(player => climateCellWeight(cell, player.position) > 0).map(player => player.id) }) });
    }
    for (const fall of out.strikes) {
      serialNow++;
      const slot = ring[serialNow % STRIKE_RING];
      if (slot !== undefined) { slot.index.value = (climate.strikes ?? []).indexOf(fall.strike); slot.x.value = fall.x; slot.z.value = fall.z; }
      // the players it lands on: in reach, and out of cover when the strike is `sheltered` (a quest's `weather.strike` trigger)
      const landed = standing.filter(({ position }) => Math.hypot(position.x - fall.x, position.z - fall.z) <= fall.strike.reach
        && !(fall.strike.sheltered && model.cover.at(position.x, position.y, position.z) >= 0.5));
      host.events.emit('weather:strike', { row: row.id, strike: fall.strike.id, at: [fall.x, fall.z], players: landed.map(player => player.id) });
      const hit = fall.strike.hit === undefined ? undefined : strikeRows.get(fall.strike.hit);
      for (const player of landed) {
        const { position } = player, dx = position.x - fall.x, dz = position.z - fall.z, d = Math.hypot(dx, dz);
        if (hit !== undefined && hit.damage > 0) host.combat.hit({ source: 'env', sourceTags: [`weather.${fall.strike.id}`, ...hit.tags], target: player.health, amount: hit.damage,
          point: new Vector3(fall.x, position.y, fall.z), dir: new Vector3() });
        const push = fall.strike.push;
        if (!host.embedded && push !== undefined && (push.speed > 0 || (push.up ?? 0) > 0)) {
          const along = d > 1e-6 ? push.speed / d : 0;
          player.addImpulse(impulse.set(dx * along, push.up ?? 0, dz * along));
        }
      }
    }
    // the wind's push and the lifts are steady: each step tops the player's impulse up to their speed along them, so it
    // holds there (another shove adds on top), and a borrowed player keeps its own impulse
    if (host.embedded) return;
    const wind = climate.wind;
    if (wind !== undefined && wind.push > 0 && model.windSpeed > 0) {
      const dirX = -Math.sin(model.windDir), dirZ = -Math.cos(model.windDir), speed = model.windSpeed * wind.push;
      for (const player of standing) {
        const along = player.impulse.x * dirX + player.impulse.z * dirZ;
        if (along < speed) player.addImpulse(impulse.set(dirX * (speed - along), 0, dirZ * (speed - along)));
      }
    }
    // a lift's air also holds the fall: gravity (walking or a board's flight) would spend the rise in a second or two,
    // so a lifted player's falling speed is cancelled each step and the lift carries them up at its speed
    if (climate.lifts !== undefined) for (const player of standing) {
      const rise = model.liftAt(player.position);
      if (rise <= 0) continue;
      const before = player.impulse.y;
      if (rise > before) player.addImpulse(impulse.set(0, rise - before, 0));
      if (player.impulse.y >= rise && player.velocity.y < 0) player.velocity.y = 0; // a ridden or carried player keeps its own
    }
  };
  const cellRows = model.cells.map(cell => ({ cell, x: { name: CLIMATE_ROW.cellX(cell.row.id), value: 0 }, z: { name: CLIMATE_ROW.cellZ(cell.row.id), value: 0 }, s: { name: CLIMATE_ROW.cellState(cell.row.id), value: -1 } }));
  const windRow = { name: CLIMATE_ROW.wind, value: 0 }, serial = { name: CLIMATE_ROW.strikeSerial, value: 0 };
  const rows: readonly StateNetRow[] = [windRow, serial, ...ring.flatMap(slot => [slot.index, slot.x, slot.z]), ...cellRows.flatMap(cell => [cell.x, cell.z, cell.s])];
  const states = row.states.map(state => state.id);
  publishWorldState(host, 'climate', () => {
    // gust included: the page shows the gusts the push uses
    windRow.value = model.windSpeed; serial.value = serialNow;
    for (const { cell, x, z, s } of cellRows) { x.value = cell.x; z.value = cell.z; s.value = cell.active ? states.indexOf(cell.state) : -1; }
    return rows;
  });
  return { model, hold: () => { model.hold(condition); }, step };
}
