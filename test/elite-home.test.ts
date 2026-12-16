// HOST-AUDIT HA18, HA15 (format 0.119, lane pine-elites-5): the rest of `actors/elites` has a home. A fight's program and
// save mapping ride its encounter's `elite` piece, the shared rows the shard's `elites` row. The engine reads that home
// when the shard has it, else the file, and the same elite runtime stands from either: Pine's pinned rows, both ways.
import * as v from 'valibot';
import { readFileSync } from 'node:fs';
import { leadCommands, leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import { expect, test } from 'vitest';
import { EliteSharedSchema, EncounterEliteSchema, eliteFeatureOf, parseEliteFeature } from '@wildshard/format/eliteFeature';
import { readSpeciesPrograms } from '@wildshard/format/speciesPrograms';
import { createSimHost } from '../src/server/engine/sim';
import { installPopulationRoster } from '../src/server/game/population/roster';
import { installNativeEliteFeature, readEliteFeature } from '../src/server/game/quest/eliteFeature';
import { withSectionPopulation } from '../src/server/game/shardfile/nativeAssembly';
import { readPageEliteRows } from '../src/client/game/quest/elitePage';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { DayCycle } from '../src/shared/engine/world/dayCycle';
import { keyedSkyDaySpec } from '../src/shared/game/looks/keyedSkyClock';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { flatPopulationEnvironment } from './fixtures/population-environment';
import PINE_SKY from './fixtures/engine-lift/forest-sky.json' with { type: 'json' };
import { pinePin, pineSpecies } from './fixtures/engine-lift/pins';
import { SIM_LEVEL } from './fixtures/sim-level/level';

const FILE = 'actors/elites.json';
type Fight = { readonly program: unknown; readonly [key: string]: unknown };
const file = await pinePin.product.json(FILE) as { readonly fights: readonly Fight[]; readonly [key: string]: unknown };

/** Pine's pinned file as its 0.119 home: the shared row, and each fight's piece on an encounter row. */
function home(): { readonly elites: v.InferOutput<typeof EliteSharedSchema>; readonly encounters: readonly { readonly id: string; readonly elite: v.InferOutput<typeof EncounterEliteSchema> }[] } {
  const { step, version, streams, ordinary, legacy, view } = file;
  const elites = v.parse(EliteSharedSchema, { step, version, streams, ordinary, legacy, view });
  const encounters = file.fights.map(fight => {
    const { main: _main, spawn: _spawn, ...piece } = fight;
    return { id: `fight.${String((fight['def'] as { id: string }).id)}`, elite: v.parse(EncounterEliteSchema, piece) };
  });
  return { elites, encounters };
}
/** Pine's pinned product with its elites moved home: the file gone, the rows on its shard. */
function homed(): ShardFolder {
  const product = pinePin.product, moved = home();
  return { ...product, shardfile: { ...product.shardfile, elites: moved.elites, encounters: [...product.shardfile.encounters, ...moved.encounters] as never },
    hasFile: (name: string) => name !== FILE && product.hasFile(name),
    file: async (name: string) => { if (name === FILE) throw new Error('No elites file'); return await product.file(name); } } as ShardFolder;
}
const unbounded = <T extends { bounds?: unknown }>(rows: T): Omit<T, 'bounds'> => { const { bounds: _bounds, ...rest } = rows; return rest; };

test('HA18 (0.119): the home makes the file\'s rows, but its bounds (no reader reads them)', () => {
  expect(parseEliteFeature(eliteFeatureOf(home()))).toEqual(unbounded(parseEliteFeature(file)));
  // no shared row, no home: the file stands
  expect(eliteFeatureOf({ encounters: home().encounters })).toBeUndefined();
});

test('HA18 (0.119): every reader takes the home when present, falling back to the file', async () => {
  const product = homed();
  expect(product.hasFile(FILE)).toBe(false);
  expect(await readEliteFeature(product, FILE)).toEqual(unbounded(await readEliteFeature(pinePin.product, FILE)));
  expect(await readPageEliteRows(product, undefined)).toEqual(unbounded(await readPageEliteRows(pinePin.product, FILE)));
  await expect(readPageEliteRows(pinePin.product, undefined)).rejects.toThrow(/elites row or an elites file/u);
  // the population family stands the elites from the home as from the file
  const hosts = async (from: ShardFolder): Promise<unknown[]> => (await withSectionPopulation(from, [])).map(row => row.host);
  expect(await hosts(product)).toEqual(await hosts(pinePin.product));
  expect(await hosts(product)).toContain('population.elites');
});

/** One host with Pine's elites installed from rows, its guests compiled as the pin ships them. */
async function standElites(rows: unknown) {
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const host = createSimHost({ ...SIM_LEVEL, id: 'pine-hollow', seed: 1337, ground: { size: 500, height: 0 }, entities: [] }, { rapier });
  const sample = SIM_LEVEL.entities[0]; if (sample === undefined) throw new Error('Missing recipe');
  const parsed = parseEliteFeature(rows);
  const species = new Map(parsed.fights.flatMap(fight => fight.program.species).map(row => [`${row.kind}.${row.variant}`, row]));
  const parked = [...species.values()].map((row, i) => ({ seed: sample.seed, scale: sample.scale, id: `recipe.${i}`, kind: row.kind, variant: row.variant,
    spec: { ...sample.spec, kind: row.kind, variant: row.variant } }));
  flatPopulationEnvironment(host);
  const population = readSpeciesPrograms(pineSpecies);
  const native = population.native.map(family => ({ ...family, variants: family.variants.filter(variant => species.has(`${family.kind}.${variant.id}`)) }))
    .filter(family => family.variants.length > 0);
  installPopulationRoster(host, { population: { ...population, native }, nav: null, spawnY: 20, bake: { actors: [], parked, herds: [] } }, { version: 1,
    environment: 'fixture.habitat', step: 'pine.roster', seed: 1368, bodyCount: 0, limit: 512, scripted: 'sidestep', encounter: 'test', poseKinds: [],
    spawn: { x: 0, z: 0 }, fauna: [], identities: [], ordinary: {}, reserves: [], homes: [] });
  const day = new DayCycle(keyedSkyDaySpec(PINE_SKY)); await day.set(PINE_SKY.phases.night);
  const admitted = structuredClone(rows) as { fights: { program: { script: { module: string }; bytes: string } }[] };
  for (const fight of admitted.fights) {
    const bytes = pinePin.assets.get(fight.program.script.module.slice('blobs/wasm/'.length, -'.wasm'.length));
    if (bytes === undefined) throw new Error('Missing compiled elite');
    fight.program.bytes = Buffer.from(bytes).toString('base64');
  }
  const feature = installNativeEliteFeature(host, day, admitted); feature.initialize();
  return { host, feature };
}

/** Each fight in turn: the player 8 m off its body, the fight stood, 140 ticks; every body's state after. */
function play(stood: Awaited<ReturnType<typeof standElites>>): unknown[] {
  const { host, feature } = stood;
  for (const script of feature.scripts) {
    const body = script.animal; if (body === null) throw new Error('Missing lair body');
    leadPlayer(host).position.copy(body.position); leadPlayer(host).position.z += 8;
    feature.core.devSpawn(script.def.id);
    for (let tick = 0; tick < 140; tick++) host.step(leadCommands(host, { moveX: 0, moveZ: 0, yaw: 0 }));
  }
  return feature.scripts.map(script => ({ id: script.def.id, at: script.animal?.position.toArray(), failure: script.program.failure,
    program: script.program.snapshot(), spawn: script.spawnStream.snapshot(), phase2: script.isPhase2 }));
}

test('HA18 (0.119): Pine\'s elites run the same from the home as from the file, tick for tick', async () => {
  const fromFile = await standElites(file), fromHome = await standElites(eliteFeatureOf(home()));
  try {
    const played = play(fromFile);
    expect(play(fromHome)).toEqual(played);
    expect(played.map(row => (row as { id: string }).id)).toEqual(['ironhide', 'ghost-stag', 'blackpaw', 'imperial-bull']);
  } finally { fromFile.host.dispose(); fromHome.host.dispose(); }
}, 20_000);
