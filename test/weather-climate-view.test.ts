import * as THREE from 'three';
import { expect, test } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import { engineRead, weatherChannel } from '../src/client/engine/ui/engineReads';
import { installClimateView, pageClimateWind, type ClimateViewRow } from '../src/client/game/weather/climateView';
import { WEATHER_ROW } from '../src/shared/game/weather/feed';
import { CLIMATE_ROW } from '../src/shared/game/weather/climate';

// HOST-AUDIT HA9 (G3): the page reads the server's climate rows: channels for graphs, events, curtains.
const calm = { overcast: 0, rain: 0, wet: 0, wind: 0.2, fog: 0 };
const row: ClimateViewRow = { id: 'sky', states: [{ id: 'clear', numbers: calm }, { id: 'storm', numbers: { ...calm, rain: 1 } }],
  climate: { channels: [{ id: 'dust', rest: 0 }], strikes: [{ id: 'bolt', states: ['storm'], every: [1, 2], radius: 10, reach: 2, sheltered: false }],
    cells: [{ id: 'squall', state: 'storm', at: [5, 6], shape: { kind: 'circle', radius: 8 }, edge: 1, curtain: { rings: 2 } }] } };

test('the page view serves channels, raises weather events from the rows and draws a cell curtain', () => {
  const values = new Map<string, number>(), frame = {};
  const rows = { get latest() { return frame as never; }, stateField: (_frame: unknown, name: string) => values.get(name) };
  const root = new THREE.Group(), scope = new Scope('climate-view'), heard: unknown[] = [];
  const step = installClimateView(row, { rows, root, scope, emit: (name, payload) => { heard.push([name, payload]); } });
  try {
    values.set(WEATHER_ROW.phase, 0); values.set(CLIMATE_ROW.strikeSerial, 0); values.set(CLIMATE_ROW.cellState('squall'), -1);
    step(1 / 60);
    expect(heard).toEqual([]);
    values.set(WEATHER_ROW.phase, 1); values.set(WEATHER_ROW.number('rain'), 0.8); values.set(WEATHER_ROW.register('dust'), 0.4);
    // two strikes since the last frame: both are heard, in order
    values.set(CLIMATE_ROW.strikeSerial, 2);
    values.set(CLIMATE_ROW.strikeIndex(1), 0); values.set(CLIMATE_ROW.strikeX(1), 3); values.set(CLIMATE_ROW.strikeZ(1), -2);
    values.set(CLIMATE_ROW.strikeIndex(2), 0); values.set(CLIMATE_ROW.strikeX(2), 5); values.set(CLIMATE_ROW.strikeZ(2), 1);
    values.set(CLIMATE_ROW.cellState('squall'), 1); values.set(CLIMATE_ROW.cellX('squall'), 7); values.set(CLIMATE_ROW.cellZ('squall'), 9);
    step(1 / 60);
    expect(heard).toContainEqual(['weather:state', { row: 'sky', state: 'storm' }]);
    expect(heard.filter(each => (each as unknown[])[0] === 'weather:strike')).toEqual([['weather:strike', { row: 'sky', strike: 'bolt', at: [3, -2] }], ['weather:strike', { row: 'sky', strike: 'bolt', at: [5, 1] }]]);
    expect(heard).toContainEqual(['weather:state', { row: 'sky', state: 'storm', cell: 'squall' }]);
    expect(weatherChannel('rain')).toBeCloseTo(0.8, 5);
    expect(weatherChannel('dust')).toBeCloseTo(0.4, 5);
    const curtain = root.getObjectByName('climate.cell.squall');
    expect(curtain?.visible).toBe(true);
    expect(curtain?.position.toArray()).toEqual([7, 0, 9]);
    expect(curtain?.children.length).toBe(2);
  } finally { scope.dispose(); }
  expect(root.children.length).toBe(0);
  expect(weatherChannel('rain')).toBeUndefined();
});

test('the page serves the channels and state where its camera stands: a cell pulls them toward its own', () => {
  const values = new Map<string, number>(), frame = {}, camera = { x: 100, y: 1, z: 100 };
  const rows = { get latest() { return frame as never; }, stateField: (_frame: unknown, name: string) => values.get(name) };
  const scope = new Scope('climate-local');
  const step = installClimateView(row, { rows, root: new THREE.Group(), scope, emit: () => undefined, at: () => camera });
  try {
    values.set(WEATHER_ROW.phase, 0); values.set(WEATHER_ROW.number('rain'), 0);
    values.set(CLIMATE_ROW.cellState('squall'), 1); values.set(CLIMATE_ROW.cellX('squall'), 5); values.set(CLIMATE_ROW.cellZ('squall'), 6);
    step(1 / 60);
    expect(weatherChannel('rain')).toBeCloseTo(0, 5);
    expect(engineRead('weather.state')).toBe('clear');
    camera.x = 5; camera.z = 6; step(1 / 60); // the cell's middle: its storm
    expect(weatherChannel('rain')).toBeCloseTo(1, 5);
    expect(engineRead('weather.state')).toBe('storm');
    camera.x = 5 + 7.75; step(1 / 60); // a quarter into its 1 m edge
    expect(weatherChannel('rain')).toBeCloseTo(0.25, 5);
    expect(engineRead('weather.state')).toBe('clear');
  } finally { scope.dispose(); }
});

test('the page lends its climate wind to its sails while the view lives, from the wind row it hears', () => {
  const values = new Map<string, number>(), frame = {};
  const rows = { get latest() { return frame as never; }, stateField: (_frame: unknown, name: string) => values.get(name) };
  const scope = new Scope('climate-sail');
  const step = installClimateView({ ...row, climate: { ...row.climate, wind: { direction: 0.5, speed: [1, 9], push: 0 } } }, { rows, root: new THREE.Group(), scope, emit: () => undefined });
  try {
    expect(pageClimateWind()).toBeNull(); // no wind row heard yet
    values.set(WEATHER_ROW.phase, 0); values.set(CLIMATE_ROW.wind, 6);
    step(1 / 60);
    expect(pageClimateWind()).toEqual({ dir: 0.5, speed: 6, top: 9 });
  } finally { scope.dispose(); }
  expect(pageClimateWind()).toBeNull();
});
