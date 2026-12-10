import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import type { ModelLibrary } from '@wildshard/format/modelLibrary';
import { parseRows } from '@wildshard/format/rows';
import type { WeatherClimate } from '@wildshard/format/weatherClimate';
import { Scope } from '../src/shared/engine/app/scope';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { emptyShardfile } from '../src/shared/host/author';
import { createShardfileSim } from '../src/server/game/shard/simulation';
import { installDeclaredClimate } from '../src/server/game/shardfile/declaredClimate';
import { weatherChannel } from '../src/client/engine/ui/engineReads';
import { installClimateView } from '../src/client/game/weather/climateView';
import { WEATHER_ROW } from '../src/shared/game/weather/feed';
import { ClimateCover } from '../src/shared/game/weather/climate';
import { climateCoverPorts, climateShelters, climateVolumeCover, moverAnchors, type ClimateAnchorRead } from '../src/shared/game/weather/climateCover';

// HOST-AUDIT HA9 (G3) leftovers: what a climate's cover reads. Tag volumes (one riding a mover moves the cover with it),
// the shelter of placed library rows, and the page's rain stopping under them.
const tags = { tags: [{ id: 'roof', meaning: 'keeps rain off' }, { id: 'lamp', meaning: 'a light' }],
  volumes: [
    { id: 'hall', shape: { kind: 'box', at: [0, 2, 0], half: [4, 2, 4] }, tags: ['roof'] },
    { id: 'lit', shape: { kind: 'sphere', at: [20, 0, 0], radius: 3 }, tags: ['lamp'] },
    { id: 'deck', shape: { kind: 'cylinder', at: [0, 0, 0], radius: 2, height: 3 }, tags: ['roof'], on: { mover: 'raft' } },
    { id: 'shed', shape: { kind: 'box', at: [0, 0, 0], half: [1, 1, 1] }, tags: ['roof'], on: { piece: 'shed' } },
  ] };
const cover = (models: boolean, volumes: string[] = ['roof']): NonNullable<WeatherClimate['cover']> => ({ cell: 1, models, volumes });

test('tag volumes cover by their tags; a volume riding a mover covers where the mover stands, and moving it starts the map over', () => {
  const raft = { position: { x: 50, y: 0, z: 0 }, euler: { y: 0 } };
  let reads = 0;
  const anchor = moverAnchors(id => { reads++; return id === 'raft' ? raft : null; });
  const ports = climateVolumeCover(tags, ['roof'], anchor);
  expect(ports.inVolume?.('roof', 1, 1, 1)).toBe(true);
  expect(ports.inVolume?.('roof', 20, 0, 0)).toBe(false); // a lamp's sphere carries no cover tag
  expect(ports.inVolume?.('roof', 50.5, 1, 0)).toBe(true); // the deck on the raft
  expect(ports.inVolume?.('roof', 0, 0.5, 0)).toBe(true); // inside the hall, not the shed: a piece with no reader is not there
  const map = new ClimateCover(cover(false), ports);
  expect(map.at(50.5, 1.5, 0.5)).toBe(1);
  raft.position.x = 80;
  expect(map.at(50.5, 1.5, 0.5)).toBe(0); // the raft sailed off: the kept cell was stale
  expect(map.at(80.5, 1.5, 0.5)).toBe(1);
  reads = 0;
  expect(map.at(80.5, 1.5, 0.5)).toBe(1);
  expect(reads).toBe(1); // a still anchor is read once to see that it is still; the kept cell answers
  // no anchored volumes: nothing to watch
  expect(climateVolumeCover({ tags: tags.tags, volumes: [tags.volumes[0]] }, ['roof']).moved).toBeUndefined();
});

test('placed library rows with shelter are discs of their footprint, a crown by its contact shadow, scaled by the pose', () => {
  const library = { models: [
    { id: 'pavilion', file: 'p.glb', colliders: [{ kind: 'box', centre: [0, 2, 0], half: [3, 0.2, 4] }], shelter: { kind: 'roof', share: 1 } },
    { id: 'oak', file: 'o.glb', colliders: [{ kind: 'capsule', from: [0, 0, 0], to: [0, 4, 0], radius: 0.4 }], contact: { radius: 5, strength: 0.5 }, shelter: { kind: 'crown', share: 0.6 } },
    { id: 'rock', file: 'r.glb', colliders: [{ kind: 'sphere', centre: [0, 0, 0], radius: 2 }] },
  ] } as unknown as ModelLibrary;
  const placements = [
    { id: 'a', model: 'pavilion', draw: 'single', poses: [{ x: 10, y: 0, z: 0, yxz: { yaw: 0, scale: 2 } }] },
    { id: 'b', model: 'oak', draw: 'instanced', poses: [{ x: -5, y: 0, z: 5, matrix: [0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, -5, 0, 5, 1] }] },
    { id: 'c', model: 'rock', draw: 'single', poses: [{ x: 0, y: 0, z: 0, yxz: { yaw: 0, scale: 1 } }] },
    { id: 'd', file: 'scene.glb' },
  ];
  const discs = climateShelters(library, placements);
  expect(discs).toHaveLength(2);
  expect(discs[0]).toEqual({ x: 10, z: 0, radius: 10, share: 1, kind: 'roof' }); // hypot(3, 4) × 2
  expect(discs[1]?.radius).toBeCloseTo(2.5, 9); // the crown's 5 m shadow at half scale
  expect(discs[1]?.share).toBe(0.6);
  // the climate reads them only with `cover.models`
  const read = (name: string): unknown => ({ 'world/tags': tags, 'models/library': library, 'world/scenes': { placements } })[name];
  const climate = (models: boolean): WeatherClimate => ({ cover: cover(models) });
  expect(climateCoverPorts(climate(false), read).shelters).toBeUndefined();
  const both = new ClimateCover(cover(true), climateCoverPorts(climate(true), read));
  expect(both.at(10, 0, 8)).toBe(1);
  expect(both.at(-5, 0, 6)).toBe(0.6);
  expect(both.at(1, 1, 1)).toBe(1); // the hall's volume
  expect(both.at(30, 0, 30)).toBe(0);
  expect(climateCoverPorts({}, read)).toEqual({});
});

test('the page serves no rain where its camera stands under cover', () => {
  const values = new Map<string, number>(), frame = {}, camera = { x: 1, y: 1, z: 1 };
  const rows = { get latest() { return frame as never; }, stateField: (_frame: unknown, name: string) => values.get(name) };
  const calm = { overcast: 0, rain: 0, wet: 0, wind: 0, fog: 0 };
  const scope = new Scope('climate-cover');
  const still: ClimateAnchorRead = () => false;
  const step = installClimateView({ id: 'sky', states: [{ id: 'rain', numbers: { ...calm, rain: 1 } }], climate: { cover: cover(false) } },
    { rows, root: new THREE.Group(), scope, emit: () => undefined, at: () => camera, cover: climateVolumeCover(tags, ['roof'], still) });
  try {
    values.set(WEATHER_ROW.phase, 0); values.set(WEATHER_ROW.number('rain'), 0.8);
    step(1 / 60);
    expect(weatherChannel('rain')).toBe(0); // in the hall
    camera.x = 30; step(1 / 60);
    expect(weatherChannel('rain')).toBeCloseTo(0.8, 5);
  } finally { scope.dispose(); }
});

const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
test('the server reads its cover from the shard\'s sections: a sheltered strike spares a player under a roof that rides a mover', () => {
  const calm = { overcast: 0, rain: 1, wet: 0, wind: 0, fog: 0 };
  const climate: WeatherClimate = { cover: cover(false), strikes: [{ id: 'bolt', states: ['storm'], every: [0.2, 0.2], radius: 0, reach: 3, hit: 'zap', sheltered: true }] };
  const rows = parseRows({ weather: [{ id: 'sky', initial: calm, soak: 0.1, dry: 0.1, modes: [{ id: 'live', hold: null, at: 0, dry: false }],
    states: [{ id: 'storm', next: 'storm', length: [30, 30], numbers: calm }], climate }], days: [], compendiums: [], loot: [], looks: [], species: [],
    strikes: [{ id: 'zap', shape: { kind: 'sphere', radius: 1 }, windup: 0, active: 0, recover: 0, cooldown: 0, range: 1, damage: 7, tags: [], weight: 1, speed: 0 }] });
  const sim = createShardfileSim({ ...emptyShardfile({ slug: 'climate-cover', name: 'Climate cover', author: 'Test', revision: 1, seed: 9 }), rows }, new Map(), { rapier });
  try {
    const player = sim.host.focusedPlayer, raft = { position: { x: player.position.x, y: player.position.y - 0.5, z: player.position.z }, euler: { y: 0 } };
    // an endless column on the raft (the player may stand or fall): no other roof in the way
    const deck = { tags: tags.tags, volumes: [{ id: 'deck', shape: { kind: 'cylinder', at: [0, 0, 0], radius: 2 }, tags: ['roof'], on: { mover: 'raft' } }] };
    installDeclaredClimate(sim.host, rows, { sections: name => (name === 'world/tags' ? deck : undefined), movers: id => (id === 'raft' ? raft : null) });
    for (let i = 0; i < 60; i++) sim.host.step();
    expect(player.health.attributes.health).toBe(100); // under the deck the raft carries
    raft.position.x += 40; // the raft sails off: the next bolt lands
    for (let i = 0; i < 60; i++) sim.host.step();
    expect(player.health.attributes.health).toBeLessThan(100);
  } finally { sim.dispose(); }
});
