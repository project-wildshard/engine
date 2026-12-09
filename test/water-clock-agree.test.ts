// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is shipped bytes.
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { Group } from 'three';
import * as v from 'valibot';
import { WaterSchema } from '@wildshard/format/water';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { createSimHost } from '../src/server/engine/sim';
import { FIXED_STEP } from '../src/shared/engine/core/fixedStep';
import { waveClock } from '../src/shared/engine/world/waves';
import { stepWaterClock } from '../src/shared/engine/world/water/levelDriver';
import { declaredWaterBody } from '../src/shared/engine/world/water/declared';
import { hostWaterClock } from '../src/server/game/shardfile/declaredClimate';
import { pageWaterClock, shardfileWater } from '../src/client/game/shardfile/water';
import { installClientWater } from '../src/client/game/shardfile/clientWater';
import { Scope } from '../src/shared/engine/app/scope';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA10 (G4): a driven water level reads one clock on both sides, the fixed step's (tick × FIXED_STEP), so the
// server's body, the page's predicted body and the page's drawn surface stand at the same level at the same tick.

let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });
afterEach(() => { waveClock.t = 0; waveClock.stepped = null; });

const TIDE = v.parse(WaterSchema, [{ id: 'bay', kind: 'pool', level: 1, shape: { kind: 'circle', x: 0, z: 0, radius: 20 }, driver: { kind: 'tide', low: 0, high: 2, period: 7, per: 'seconds' } }]);
const NO_DAYS = { days: [] };

test('the server and the page read a tide at the same level at the same tick', () => {
  const host = createSimHost(SIM_LEVEL, { rapier }), server = declaredWaterBody(TIDE[0] ?? (() => { throw new Error('No row'); })(), hostWaterClock(host, NO_DAYS));
  const [page] = shardfileWater(TIDE, pageWaterClock(NO_DAYS));
  if (page === undefined) throw new Error('No page body');
  const levels: number[] = [];
  for (let tick = 0; tick < 600; tick++) {
    waveClock.stepped = host.state.tick * FIXED_STEP; // the page's player tick, adopted from the server's frame
    expect(page.restAt(0, 0), `tick ${host.state.tick}`).toBe(server.restAt(0, 0));
    levels.push(server.restAt(0, 0) ?? 0);
    host.step();
  }
  expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(1); // it moved
  host.dispose();
});

test('the drawn surface stands at the driven level on the same clock', () => {
  const scope = new Scope('tide'), root = new Group(), frames: ((dt: number) => void)[] = [];
  const clock = stepWaterClock(() => waveClock.stepped ?? 0, undefined), [body] = shardfileWater(TIDE, clock);
  const [mesh] = installClientWater(TIDE, { root, scope, frame: run => { frames.push(run); }, clock });
  if (mesh === undefined || body === undefined) throw new Error('No mesh');
  for (const seconds of [0, 1.75, 3.5, 5.25]) {
    waveClock.stepped = seconds;
    for (const run of frames) run(FIXED_STEP);
    expect(mesh.position.y + 1).toBeCloseTo(body.restAt(0, 0) ?? NaN, 9);
  }
  scope.dispose();
});

test('a day-driven level counts the shard day on seconds', () => {
  let seconds = 0;
  const clock = stepWaterClock(() => seconds, 600);
  seconds = 900;
  expect(clock.days?.()).toBe(1.5);
  expect(stepWaterClock(() => seconds, undefined).days?.()).toBe(0);
});

test('a graph-drawn surface follows its driven level', async () => {
  const { MeshBasicMaterial, PlaneGeometry } = await import('three');
  const { WaterSurface } = await import('../src/client/game/systems/looks/waterSurface');
  const surface = new WaterSurface({ look: 'ocean-look', name: 'ocean', renderOrder: 4 }, { material: new MeshBasicMaterial() }).draw(new PlaneGeometry(1, 1), { level: 2 });
  let level = 2;
  surface.follow(() => level);
  level = 2.75; surface.update(FIXED_STEP);
  expect(surface.mesh.position.y).toBe(2.75);
  expect(surface.level).toBe(2.75);
});
