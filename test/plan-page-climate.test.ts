import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import { ShardfileClient } from '../src/client/game/shardfile/client';
import { sceneScalar } from '../src/client/game/shardfile/sceneInputs';
import { wirePage } from '../src/client/game/shardfile/wirePage';
import { enterDataCellClimate, planPageClimateRow } from '../src/client/game/grid/dataCellClimate';
import type { RegionalRuntimePage } from '../src/client/game/grid/regionalRuntime';
import { WEATHER_ROW } from '../src/shared/game/weather/feed';
import { emptyShardfile } from '../src/shared/host/author';

// HOST-AUDIT HA9: a client-plan page drew no plain climate (its play stage returned before the data page's install, and a
// grid entry builds no page client at all), so a field moved off a `weather.fields` feature onto a climate channel eased on
// its server and never on its page. A plan page and a grid entry now mount the climate view and write the channel's
// declared field; a plan whose forest weather draws the server's native sky keeps that one, as its server does.
const calm = { overcast: 0, rain: 0, wet: 0, wind: 0, fog: 0 };
const climateRow = { id: 'weather', states: [{ id: 'calm', next: 'calm', length: [86400, 86400], numbers: calm }], initial: calm, soak: 0, dry: 0, modes: [],
  climate: { channels: [{ id: 'glow', rest: 0.2, range: [0, 1], ease: 0.15, easing: 'linear', field: 'shrine.glow' }],
    holds: [{ id: 'glow.lit', while: { all: ['shrine.lit'] }, quest: 'shrine', values: { glow: 1 }, priority: 1 }] } };
const SLUG = 'climate-page';

/** The wire's rows, as a frame from the server whose climate holds `glow` at `value`. */
function wire(value: number): void {
  const values = new Map<string, number>([[WEATHER_ROW.phase, 0], [WEATHER_ROW.register('glow'), value]]);
  vi.spyOn(wirePage.climateRows, 'latest', 'get').mockImplementation(() => ({}) as never);
  vi.spyOn(wirePage.climateRows, 'stateField').mockImplementation((_frame, name) => values.get(name));
}

function page(options: { readonly plan: boolean; readonly features: readonly { readonly kind: string }[] }): { systems: Map<string, (dt: number) => void>; scope: Scope } {
  const source = emptyShardfile({ slug: SLUG, name: 'Climate page', author: 'Test', seed: 1, revision: 1 });
  Reflect.set(source.rows, 'weather', [climateRow]);
  const client = new ShardfileClient(source, { releaseTransport: () => undefined } as never, {
    instance: SLUG, recipes: new Map(), items: new Map(), catalogue: [], voices: () => new Map(),
    icon: () => { throw new Error('No fixture items'); } } as never);
  Reflect.set(client, 'nativeFeatures', options.plan);
  Reflect.set(client, 'plan', { features: options.features });
  const scope = new Scope('climate-page'), systems = new Map<string, (dt: number) => void>();
  const ctx = { scope, root: new THREE.Group(), app: { events: { emit: () => undefined } }, system: (row: { id: string; run: (dt: number) => void }) => { systems.set(row.id, row.run); },
    product: { slug: SLUG, has: () => false, section: () => undefined } };
  (Reflect.get(client, 'installPageClimate') as (ctx: unknown, at: () => THREE.Vector3, movers: () => null) => void).call(client, ctx, () => new THREE.Vector3(), () => null);
  return { systems, scope };
}

test('a plan page draws its plain climate unless its forest weather draws the native sky', () => {
  const source = { rows: { weather: [climateRow] } } as never;
  expect(planPageClimateRow(source, [{ kind: 'light.emitters' }])?.id).toBe('weather');
  expect(planPageClimateRow(source, [{ kind: 'weather.forest' }])).toBeNull();
  expect(planPageClimateRow({ rows: { weather: [] } } as never, [])).toBeNull();
});

test('a client-plan page writes the climate channel to its declared field, as a data page does', () => {
  for (const plan of [false, true]) {
    const { systems, scope } = page({ plan, features: [{ kind: 'light.emitters' }] });
    try {
      expect([...systems.keys()]).toEqual(['game.weather.climate']);
      wire(0.625);
      systems.get('game.weather.climate')?.(1 / 60);
      expect(sceneScalar(SLUG, 'shrine.glow').value).toBe(0.625);
    } finally { scope.dispose(); vi.restoreAllMocks(); }
    // the view owns the field: its page value goes back to the channel's rest when the page leaves
    expect(sceneScalar(SLUG, 'shrine.glow').value).toBe(0.2);
  }
  const forest = page({ plan: true, features: [{ kind: 'weather.forest' }] });
  expect(forest.systems.size).toBe(0);
  forest.scope.dispose();
});

test('a grid entry\'s climate stay writes the channel to the cell\'s declared field', () => {
  const scene = new THREE.Scene(), stay = new Scope('grid.plan-climate');
  const grid = { world: { game: { rootScene: scene, camera: new THREE.PerspectiveCamera() } },
    context: { root: new THREE.Group(), app: { events: { emit: () => undefined } } } } as unknown as Pick<RegionalRuntimePage, 'world' | 'context'>;
  wire(0.75);
  const step = enterDataCellClimate({ id: climateRow.id, states: climateRow.states, climate: climateRow.climate } as never, grid, stay, 'cell.a', null, () => true, undefined,
    name => sceneScalar('grid-cell', name));
  try {
    step(1 / 60);
    expect(sceneScalar('grid-cell', 'shrine.glow').value).toBe(0.75);
  } finally { stay.dispose(); vi.restoreAllMocks(); }
  expect(sceneScalar('grid-cell', 'shrine.glow').value).toBe(0.2);
});
