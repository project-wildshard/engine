import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseRows } from '@wildshard/format/rows';
import { Rng } from '@wildshard/format/seededRng';
import type { WeatherClimate } from '@wildshard/format/weatherClimate';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { emptyShardfile } from '../src/shared/host/author';
import { createShardfileSim } from '../src/server/game/shard/simulation';
import { installDeclaredClimate } from '../src/server/game/shardfile/declaredClimate';
import { hostWeatherChannel } from '../src/server/game/weather/wire';
import { shardRows } from '../src/shared/engine/sim/shardRows';
import { declaredWeather, type PlainWeatherRow } from '../src/shared/game/shard/declaredRows';
import { CLIMATE_ROW, ClimateModel, climateCellWeight, climateConditionHolds, climateHandling, climateSail, type ClimateCondition } from '../src/shared/game/weather/climate';
import { hostClimateWind } from '../src/server/game/weather/climate';
import { stepVehicle, vehicleAt, type VehicleState, type VehicleWorld } from '../src/shared/engine/sim/vehicle';
import type { VehicleHandling } from '@wildshard/format/vehicles';

// HOST-AUDIT HA9 (G3): a plain weather row's climate, run over its chain (shared/game/weather/climate.ts) and on the
// server (server/game/weather/climate.ts).
const calm = { overcast: 0, rain: 0, wet: 0, wind: 0.5, fog: 0 };
const storm = { overcast: 1, rain: 1, wet: 1, wind: 1, fog: 0.2 };
function weatherRow(climate: WeatherClimate, lengths: readonly [number, number] = [2, 2]) {
  const rows = parseRows({ weather: [{ id: 'sky', initial: calm, soak: 0.1, dry: 0.1, modes: [{ id: 'live', hold: null, at: 0, dry: false }],
    states: [{ id: 'clear', next: 'cloudy', length: lengths, numbers: calm }, { id: 'cloudy', next: 'clear', length: [30, 30], numbers: { ...calm, overcast: 0.5 } },
      { id: 'storm', next: 'clear', length: [30, 30], numbers: storm }], climate }], days: [], compendiums: [], loot: [], strikes: [], looks: [], species: [] });
  const row = rows.weather[0];
  if (row === undefined || 'program' in row) throw new Error('fixture row');
  return row;
}
function model(climate: WeatherClimate, ports: ConstructorParameters<typeof ClimateModel>[3] = {}, lengths?: readonly [number, number]): { climate: ClimateModel; chain: ReturnType<typeof declaredWeather>; row: PlainWeatherRow } {
  const row = weatherRow(climate, lengths), chain = declaredWeather(row, new Rng(5));
  if (row.climate === undefined) throw new Error('fixture climate');
  return { climate: new ClimateModel({ id: row.id, climate: row.climate, states: row.states }, chain, new Rng(7), ports), chain, row };
}
const none: ClimateCondition = () => false;
const flagged = (set: (flag: string) => boolean): ClimateCondition => condition => climateConditionHolds(condition, set);
const run = (m: ReturnType<typeof model>, seconds: number, condition: ClimateCondition = none, players = [{ x: 0, y: 0, z: 0 }]): void => {
  for (let t = 0; t < seconds * 60; t++) { m.climate.hold(condition); m.chain.update(1 / 60); m.climate.step(1 / 60, players); }
};

test('odds draw the next state; a state with no odds takes its own next', () => {
  const m = model({ odds: [{ from: 'clear', to: 'storm', weight: 1 }] });
  run(m, 2.5);
  expect(m.chain.state).toBe('storm');
  const plain = model({});
  run(plain, 2.5);
  expect(plain.chain.state).toBe('cloudy');
});

test('a hold forces the state while its flags hold, the higher priority wins, and the chain runs on after', () => {
  const m = model({ holds: [{ id: 'low', while: { all: ['shared.alarm'] }, state: 'cloudy', priority: 1 }, { id: 'high', while: { all: ['shared.alarm', 'shared.boss'] }, state: 'storm', priority: 5 }] }, {}, [1, 1]);
  const flags = new Set(['shared.alarm', 'shared.boss']), flag = flagged(name => flags.has(name));
  run(m, 3, flag);
  expect(m.chain.state).toBe('storm'); expect(m.chain.climateHold).toBe(true); expect(m.chain.hold).toBe(false);
  flags.delete('shared.boss'); run(m, 0.1, flag);
  expect(m.chain.state).toBe('cloudy');
  flags.clear(); run(m, 0.1, flag);
  expect(m.chain.climateHold).toBe(false);
  expect(climateConditionHolds({ count: { of: ['a', 'b', 'c'], atLeast: 2 }, none: ['d'] }, name => name === 'a' || name === 'c')).toBe(true);
  expect(climateConditionHolds({ any: ['x'] }, () => false)).toBe(false);
});

test('a declared channel eases to its state value, a hold sets it, and a built-in channel can be held', () => {
  const m = model({ channels: [{ id: 'dust', rest: 0, ease: 2 }], values: { storm: { dust: 1 } },
    holds: [{ id: 'calm', while: { all: ['shared.calm'] }, values: { dust: 0.25, rain: 0 }, priority: 1 }] });
  m.chain.force('storm', 0); m.chain.hold = true;
  run(m, 1);
  expect(m.climate.channel('dust')).toBeCloseTo(1 - Math.exp(-2), 2);
  run(m, 5, flagged(name => name === 'shared.calm'));
  expect(m.climate.channel('dust')).toBeCloseTo(0.25, 3);
  expect(m.climate.channel('rain')).toBe(0);
  // a climate's value for a built-in channel overrides the state's number
  const over = model({ values: { storm: { rain: 0.3 } } });
  over.chain.force('storm', 0); over.chain.hold = true;
  run(over, 0.1);
  expect(over.chain.n['rain']).toBeCloseTo(0.3, 5);
  // a state named like an object's own member reads its declared values, never the member
  const odd = model({ channels: [{ id: 'name', rest: 0.3 }], values: { clear: { name: 1 } } });
  expect(odd.climate.channel('name')).toBe(1);
});

test('a hold that starts mid-phase draws nothing from the chain, and a mode hold is kept apart', () => {
  const held = model({ holds: [{ id: 'h', while: { all: ['shared.on'] }, state: 'clear', priority: 1 }] }, {}, [1, 1]);
  held.chain.hold = true; // a mode's hold
  run(held, 0.5, flagged(() => true));
  run(held, 0.5, none);
  expect(held.chain.hold).toBe(true); expect(held.chain.climateHold).toBe(false);
  // a mode pinned `cloudy`; a hold took it to `storm`; letting go hands `cloudy` back
  const pinned = model({ holds: [{ id: 'h', while: { all: ['shared.on'] }, state: 'storm', priority: 1 }] });
  pinned.chain.force('cloudy', 0); pinned.chain.hold = true;
  run(pinned, 0.2, flagged(() => true));
  expect(pinned.chain.state).toBe('storm');
  run(pinned, 0.2, none);
  expect(pinned.chain.state).toBe('cloudy');
  // and the phase it stood at, not a fresh one
  pinned.chain.phaseT = 7; const len = pinned.chain.phaseLen;
  run(pinned, 0.2, flagged(() => true));
  run(pinned, 1 / 60, none);
  expect(pinned.chain.state).toBe('cloudy'); expect(pinned.chain.phaseLen).toBe(len); expect(pinned.chain.phaseT).toBeCloseTo(7, 5);
});

test('a strike on a built-in channel flashes the chain number the wire sends, then fades', () => {
  const m = model({ strikes: [{ id: 'bolt', states: ['clear'], every: [0.2, 0.2], radius: 1, reach: 1, flash: 'fog', sheltered: false }] });
  m.chain.hold = true;
  run(m, 0.3);
  expect(m.chain.n['fog']).toBeGreaterThan(0.3);
  const fallen = m.chain.n['fog'] ?? 0;
  for (let t = 0; t < 30; t++) { m.chain.update(1 / 60); m.climate.step(1 / 60, []); }
  expect(m.chain.n['fog']).toBeLessThan(fallen);
});

test('cells stand in their states, drift inside their bound, fade over their edge and name the state inside', () => {
  const m = model({ cells: [{ id: 'squall', state: 'storm', at: [100, 0], shape: { kind: 'circle', radius: 20 }, edge: 10, states: ['clear'], drift: { velocity: [5, 0], bound: 10 } }] });
  run(m, 1 / 60);
  const cell = m.climate.cells[0];
  if (cell === undefined) throw new Error('cell');
  expect(cell.active).toBe(true);
  run(m, 1);
  expect(cell.x).toBeCloseTo(105, 0);
  run(m, 0.95); // 10 m out at 2 s, then back
  expect(cell.x).toBeLessThanOrEqual(110);
  expect(climateCellWeight(cell, { x: cell.x, y: 0, z: 0 })).toBe(1);
  expect(climateCellWeight(cell, { x: cell.x + 15, y: 0, z: 0 })).toBeCloseTo(0.5, 5);
  expect(m.climate.stateAt({ x: cell.x, y: 0, z: 0 })).toBe('storm');
  expect(m.climate.stateAt({ x: 0, y: 0, z: 0 })).toBe('clear');
  expect(m.climate.channelAt('rain', { x: cell.x + 15, y: 0, z: 0 })).toBeCloseTo(0.5, 5);
  const box = { row: { id: 'b', state: 'storm', at: [0, 0] as [number, number], shape: { kind: 'box' as const, half: [4, 2] as [number, number], yaw: Math.PI / 2 }, edge: 0, height: [0, 5] as [number, number] }, x: 0, z: 0, active: true, state: 'storm' };
  expect(climateCellWeight(box, { x: 1.5, y: 1, z: 3.5 })).toBe(1); // turned a quarter: the long side runs along x... now z
  expect(climateCellWeight(box, { x: 3, y: 1, z: 0 })).toBe(0);
  expect(climateCellWeight(box, { x: 0, y: 9, z: 0 })).toBe(0);
});

test('strikes fall round a player standing in their states and flash their channel; cover reads tag volumes', () => {
  const m = model({ channels: [{ id: 'flash', rest: 0, ease: 4 }], strikes: [{ id: 'bolt', states: ['storm'], every: [0.5, 0.5], radius: 30, reach: 3, flash: 'flash', sheltered: true }],
    cover: { cell: 1, models: false, volumes: ['roof'] } }, { inVolume: (tag, x) => tag === 'roof' && x > 50 });
  m.chain.force('storm', 0); m.chain.hold = true;
  const fallen: { x: number; z: number }[] = [];
  for (let t = 0; t < 120; t++) { m.chain.update(1 / 60); for (const fall of m.climate.step(1 / 60, [{ x: 10, y: 0, z: -4 }]).strikes) fallen.push({ x: fall.x, z: fall.z }); }
  expect(fallen.length).toBeGreaterThanOrEqual(3); // one every half second over two
  expect(fallen.length).toBeLessThanOrEqual(4);
  for (const at of fallen) expect(Math.hypot(at.x - 10, at.z + 4)).toBeLessThanOrEqual(30);
  expect(m.climate.channel('flash')).toBeGreaterThan(0);
  expect(m.climate.cover.at(60, 0, 0)).toBe(1);
  expect(m.climate.cover.at(0, 0, 0)).toBe(0);
  const calmSky = model({ strikes: [{ id: 'bolt', states: ['storm'], every: [0.5, 0.5], radius: 30, reach: 3, sheltered: false }] });
  let quiet = 0;
  for (let t = 0; t < 120; t++) { calmSky.chain.update(1 / 60); quiet += calmSky.climate.step(1 / 60, [{ x: 0, y: 0, z: 0 }]).strikes.length; }
  expect(quiet).toBe(0);
});

test('wind speed follows its channel and gusts; lifts rise inside their column in their states', () => {
  const m = model({ wind: { direction: 0, speed: [2, 10], gust: { every: [1, 1], strength: 0.5 }, push: 0.3 },
    lifts: [{ id: 'thermal', at: [0, 0], radius: 5, height: [0, 40], speed: 6, states: ['clear'] }] });
  m.chain.hold = true; // stays clear
  run(m, 0.5);
  expect(m.climate.windSpeed).toBeCloseTo(6, 5); // wind channel 0.5 of 2..10, no gust yet
  const gusts: number[] = [];
  for (let t = 0; t < 180; t++) { m.chain.update(1 / 60); m.climate.step(1 / 60, []); gusts.push(m.climate.windSpeed); }
  expect(Math.max(...gusts)).toBeGreaterThan(6.5);
  expect(m.climate.windVector().z).toBeLessThan(0);
  expect(m.climate.liftAt({ x: 1, y: 10, z: 1 })).toBe(6);
  expect(m.climate.liftAt({ x: 9, y: 10, z: 1 })).toBe(0);
  expect(m.climate.liftAt({ x: 1, y: 50, z: 1 })).toBe(0);
});

const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
test('the server runs the climate: weather:state, weather:strike with its hit, declared channels and climate rows', () => {
  const climate: WeatherClimate = { channels: [{ id: 'dust', rest: 0.2 }], values: { storm: { dust: 0.9 } }, odds: [{ from: 'clear', to: 'storm', weight: 1 }],
    strikes: [{ id: 'bolt', states: ['storm'], every: [0.5, 0.5], radius: 0, reach: 5, hit: 'zap', push: { speed: 4, up: 2 }, sheltered: false }],
    cells: [{ id: 'squall', state: 'storm', at: [40, 0], shape: { kind: 'circle', radius: 10 }, edge: 2 }],
    wind: { direction: Math.PI / 2, speed: [4, 4], push: 0.5 } };
  const row = weatherRow(climate);
  const base = emptyShardfile({ slug: 'climate-run', name: 'Climate run', author: 'Test', revision: 1, seed: 9 });
  const rows = parseRows({ weather: [row], days: [], compendiums: [], loot: [], looks: [], species: [],
    strikes: [{ id: 'zap', shape: { kind: 'sphere', radius: 1 }, windup: 0, active: 0, recover: 0, cooldown: 0, range: 1, damage: 7, tags: ['dmg.shock'], weight: 1, speed: 0 }] });
  const sim = createShardfileSim({ ...base, rows }, new Map(), { rapier });
  try {
    const states: unknown[] = [], strikes: unknown[] = [];
    sim.host.events.on('weather:state', change => { states.push(change); }, sim.host.scope);
    sim.host.events.on('weather:strike', fall => { strikes.push(fall); }, sim.host.scope);
    installDeclaredClimate(sim.host, rows);
    expect(hostWeatherChannel(sim.host, 'dust')).toBeCloseTo(0.2, 5);
    for (let i = 0; i < 60 * 3; i++) sim.host.step();
    expect(states).toContainEqual({ row: 'sky', state: 'storm' });
    expect(states).toContainEqual({ row: 'sky', state: 'storm', cell: 'squall', players: [] });
    expect(hostWeatherChannel(sim.host, 'dust')).toBeCloseTo(0.9, 5);
    expect(strikes.length).toBeGreaterThan(0);
    expect(strikes[0]).toMatchObject({ row: 'sky', strike: 'bolt' });
    // the bolt falls on the player (radius 0) and lands its strike row's damage
    expect(sim.host.focusedPlayer.health.attributes.health).toBeLessThan(100);
    // the wind holds the player's impulse at its push along it: toward −x at 2 m/s
    expect(sim.host.focusedPlayer.impulse.x).toBeLessThan(-1.5);
    const published = new Map((shardRows(sim.host).world.get('climate')?.() ?? []).map(r => [r.name, r.value]));
    expect(published.get(CLIMATE_ROW.strikeSerial)).toBe(strikes.length);
    expect(published.get(CLIMATE_ROW.cellState('squall'))).toBe(2);
    expect(published.get(CLIMATE_ROW.cellX('squall'))).toBe(40);
  } finally { sim.dispose(); }
});

test('a lift carries a standing player up its column, not a metre and back', () => {
  const climate: WeatherClimate = { lifts: [{ id: 'thermal', at: [0, 0], radius: 50, height: [-50, 200], speed: 4 }] };
  const rows = parseRows({ weather: [weatherRow(climate)], days: [], compendiums: [], loot: [], looks: [], species: [], strikes: [] });
  const sim = createShardfileSim({ ...emptyShardfile({ slug: 'climate-lift', name: 'Climate lift', author: 'Test', revision: 1, seed: 9 }), rows }, new Map(), { rapier });
  try {
    installDeclaredClimate(sim.host, rows);
    const player = sim.host.focusedPlayer, start = player.position.y;
    for (let i = 0; i < 60 * 3; i++) sim.host.step();
    expect(player.position.y - start).toBeGreaterThan(8);
  } finally { sim.dispose(); }
});

// HA9 leftovers: a body that reads a declared wind (a vehicle's sail) follows the climate's while it blows
const SAILER: VehicleHandling = { speed: 10, reverse: 4, accel: 50, brake: 18, turn: 1.6, grip: 0.8, drift: 0.4, boost: 1.5, mass: 600, ground: false,
  wind: { toward: [1, 0], push: 4 } };
const sailWorld: VehicleWorld = { floor: () => 0, bow: 1.7, stern: 1.7, side: 0.95 };
const sailTop = (handling: VehicleHandling, yaw: number): number => {
  let state: VehicleState = vehicleAt({ x: 0, y: 0, z: 0 }, yaw);
  for (let i = 0; i < 120; i++) state = stepVehicle(state, { throttle: 1, turn: 0, boost: false }, handling, sailWorld, 1 / 60);
  return state.forward;
};

test('a sail takes the climate\'s heading and its share of the top speed; without a climate it is the declared wind', () => {
  let now: { dir: number; speed: number; top: number } | null = null;
  const sail = climateSail({ toward: [1, 0], push: 4 }, () => now);
  expect(sail.toward).toEqual([1, 0]);
  expect(sail.push).toBe(4);
  now = { dir: 0, speed: 5, top: 10 }; // blowing toward −z at half its top
  const toward = sail.toward;
  expect(toward[0]).toBeCloseTo(0, 9); expect(toward[1]).toBeCloseTo(-1, 9);
  expect(sail.push).toBeCloseTo(2, 9);
  now = { dir: Math.PI / 2, speed: 10, top: 10 };
  expect(sail.toward).toBe(toward); // one tuple, refilled: no allocation per read
  expect(sail.toward[0]).toBeCloseTo(-1, 9);
  expect(sail.push).toBeCloseTo(4, 9);
  const still: VehicleHandling = { ...SAILER }; delete still.wind;
  expect(climateHandling(still, () => now)).toBe(still); // no sail: the same handling
  // a sailing vehicle heading down the climate's wind (toward −z: yaw 0) runs faster than across it; calm, its own speed
  now = { dir: 0, speed: 10, top: 10 };
  const sailed = climateHandling(SAILER, () => now);
  expect(sailTop(sailed, 0)).toBeCloseTo(14, 1);
  expect(sailTop(sailed, Math.PI / 2)).toBeCloseTo(10, 1);
  now = { dir: 0, speed: 0, top: 10 };
  expect(sailTop(sailed, 0)).toBeCloseTo(10, 1);
  now = null; // no climate: the declared wind (toward +x: yaw −π/2 is down it)
  expect(sailTop(sailed, -Math.PI / 2)).toBeCloseTo(sailTop(SAILER, -Math.PI / 2), 9);
});

test('the server lends its climate wind to the host\'s bodies; a host with none lends nothing', () => {
  const climate: WeatherClimate = { wind: { direction: 1, speed: [2, 8], push: 0 } };
  const rows = parseRows({ weather: [weatherRow(climate)], days: [], compendiums: [], loot: [], looks: [], species: [], strikes: [] });
  const sim = createShardfileSim({ ...emptyShardfile({ slug: 'climate-sail', name: 'Climate sail', author: 'Test', revision: 1, seed: 9 }), rows }, new Map(), { rapier });
  try {
    expect(hostClimateWind(sim.host)).toBeNull();
    installDeclaredClimate(sim.host, rows);
    for (let i = 0; i < 10; i++) sim.host.step();
    expect(hostClimateWind(sim.host)).toEqual({ dir: 1, speed: 5, top: 8 }); // the wind channel's 0.5 across 2..8
  } finally { sim.dispose(); }
});
