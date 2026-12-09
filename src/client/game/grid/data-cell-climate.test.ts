// @vitest-environment node
// HOST-AUDIT HA9 (G3): a grid data cell's climate. Its cell server runs the climate on every data stay (`cellWorld`), but a
// grid cell has no data client, so the page never mounted the view. While the feet stand in the cell it does: the wire's
// rows only while they are this cell's, the curtains and the camera in the cell's frame, and all of it leaves with the stay.
import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { Scope } from '@wildshard/engine/app/scope';
import { weatherChannel } from '@wildshard/engine/ui/engineReads';
import { WEATHER_ROW } from '../../../shared/game/weather/feed';
import { CLIMATE_ROW } from '../../../shared/game/weather/climate';
import { wirePage } from '../shardfile/wirePage';
import { cellClimateRow, cellClimateRows, enterDataCellClimate } from './dataCellClimate';
import type { RegionalRuntimePage } from './regionalRuntime';

const calm = { overcast: 0, rain: 0, wet: 0, wind: 0, fog: 0 };
const states = [{ id: 'clear', numbers: calm }, { id: 'storm', numbers: { ...calm, rain: 1 } }];
const climate = { cells: [{ id: 'squall', state: 'storm', at: [0, 0] as [number, number], shape: { kind: 'circle' as const, radius: 10 }, edge: 0, curtain: { rings: 1 } }] };
const source = (weather: unknown[]): Pick<Shardfile, 'rows'> => ({ rows: { weather } }) as unknown as Pick<Shardfile, 'rows'>;

test('a cell runs the one plain weather row with a climate; a program row or a plain one without stays unmounted', () => {
  expect(cellClimateRow(source([{ id: 'sky', states, next: {} }]))).toBeNull();
  expect(cellClimateRow(source([{ id: 'storm', program: 'world/weather.json' }]))).toBeNull();
  expect(cellClimateRow(source([{ id: 'sky', states }, { id: 'air', states, climate }]))).toEqual({ id: 'air', states, climate });
});

test('the rows are read only while the wire is this cell\'s', () => {
  const frame = {}, rows = { latest: frame as never, stateField: () => 1 };
  let here = true;
  const gated = cellClimateRows(() => here, rows);
  expect(gated.latest).toBe(frame);
  here = false;
  expect(gated.latest).toBeNull();
});

test('a road-entered cell hangs its curtains at its offset and reads the camera in its own frame', () => {
  const values = new Map<string, number>(), frame = {}, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), heard: unknown[] = [];
  let here = true;
  vi.spyOn(wirePage.climateRows, 'latest', 'get').mockImplementation(() => frame as never);
  vi.spyOn(wirePage.climateRows, 'stateField').mockImplementation((_frame, name) => values.get(name));
  const page = { world: { game: { rootScene: scene, camera } },
    context: { root: new THREE.Group(), app: { events: { emit: (...args: unknown[]) => { heard.push(args); } } } } } as unknown as Pick<RegionalRuntimePage, 'world' | 'context'>;
  const stay = new Scope('grid.data-climate.fixture');
  const step = enterDataCellClimate({ id: 'sky', states, climate }, page, stay, 'cell.b', { name: 'cell.b', x: 500, z: 0 }, () => here);
  try {
    const root = scene.getObjectByName('grid-data-plan:cell.b');
    expect(root?.position.toArray()).toEqual([500, 0, 0]);
    values.set(WEATHER_ROW.phase, 0); values.set(WEATHER_ROW.number('rain'), 0);
    values.set(CLIMATE_ROW.cellState('squall'), 1); values.set(CLIMATE_ROW.cellX('squall'), 0); values.set(CLIMATE_ROW.cellZ('squall'), 0);
    camera.position.set(0, 1, 0); step(1 / 60); // the page's origin is 500 m short of the cell's: outside the squall
    expect(weatherChannel('rain')).toBeCloseTo(0, 5);
    expect(root?.getObjectByName('climate.cell.squall')?.visible).toBe(true);
    camera.position.set(500, 1, 0); step(1 / 60); // the cell's origin: the squall's middle
    expect(weatherChannel('rain')).toBeCloseTo(1, 5);
    here = false; values.set(CLIMATE_ROW.cellState('squall'), -1); camera.position.set(0, 1, 0); step(1 / 60);
    expect(weatherChannel('rain')).toBeCloseTo(1, 5); // another cell's frames: nothing read
    expect(heard).toEqual([]);
  } finally { stay.dispose(); vi.restoreAllMocks(); }
  expect(scene.getObjectByName('grid-data-plan:cell.b')).toBeUndefined();
  expect(weatherChannel('rain')).toBeUndefined();
});
