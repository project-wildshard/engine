// oxlint-disable-next-line import/no-nodejs-modules -- The population journey runs the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as v from 'valibot';
import { Vector3 } from 'three';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { runHeadlessJourney } from '../src/shared/host/headlessJourney';
import { serializeSimSnapshot, snapshotSimHost, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { populationCensus, type PopulationCensus } from '../src/shared/game/population/census';
import { hasNativeAssembly } from '../src/server/game/shardfile/nativeAssembly';
import { canonicalSimDigest } from '../src/test/engine/simState';
import { builtFolder } from '../src/test/game/builtFolder';
import { jumpOwnerClock } from './fixtures/ownerClock';

// P1-E3.1b: Nalati Grasslands' population on the shipped headless host, from its built product alone. The world's every
// server input is a server-class file (J91); no test fixture lends a row. The worker case is headless-worker.test.ts.

const SLUG = 'nalati-grasslands', Roster = v.looseObject({ roster: v.looseObject({ adoption: v.array(v.looseObject({ id: v.string() })) }) });
// Since Nalati r5 (OF24, shard c054096) the boot document holds the baked roster: adoption streams by id, kinds and variants
// in the physics bake's ordered placements. The census's ids must be the roster's; its kinds are counted below.

async function shipped(): Promise<{ directory: string; product: Awaited<ReturnType<typeof loadHeadlessFolder>>; assets: Map<string, Uint8Array>; rapier: Rapier; resident: (snapshot?: string) => Promise<NativeHeadlessResident> }> {
  const directory = builtFolder(SLUG), product = await loadHeadlessFolder(directory), shard = product.shardfile;
  const descriptor = outputDescriptor(shard);
  if (descriptor === undefined) throw new Error(`Missing admitted ${SLUG} output`);
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  return { directory, product, assets, rapier, resident: snapshot => createNativeHeadlessResident({ shard, assets, rapier, product }, snapshot) };
}
const Raid = v.looseObject({ state: v.looseObject({ raidT: v.number(), spawned: v.number() }) });
const steps = (resident: NativeHeadlessResident, ticks: number): void => { for (let i = 0; i < ticks; i++) resident.step([]); };
const byId = (census: PopulationCensus, id: string): PopulationCensus['bodies'][number] => {
  const body = census.bodies.find(row => row.id === id); if (body === undefined) throw new Error(`Missing census body ${id}`); return body;
};
const kill = (resident: NativeHeadlessResident, id: string): void => {
  const actor = resident.host.entities.get(id);
  if (actor === undefined || !actor.alive) throw new Error(`No live creature ${id}`);
  const dealt = resident.host.combat.hit({ source: 'env', sourceTags: ['dmg.legacy', 'cover.checked'], target: actor.combatActor(),
    amount: actor.maxHp * 10, point: actor.position.clone(), dir: new Vector3(0, 0, 1) });
  if (dealt?.killed !== true) throw new Error(`Creature ${id} did not fall`);
};

test('Nalati runs its whole population headless from the product: roster, wolves, night, a raid and a snapshot', async () => {
  const { product, resident } = await shipped();
  expect(hasNativeAssembly(product), 'a native world: its plan file, or server/world from FP16f on').toBe(true);
  const roster = v.parse(Roster, await product.json('server/boot.json')).roster.adoption;
  const live = await resident();
  let restored: NativeHeadlessResident | undefined;
  try {
    // spawning: the install stands every declared body, in place of the direct fixture's rows
    const born = populationCensus(live.host);
    const ids = (rows: readonly { readonly id: string }[]): string[] => rows.map(row => row.id).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
    expect(ids(born.bodies)).toEqual(ids(roster));
    expect(born.kinds).toEqual({ wolf: { alive: 5, fallen: 0 }, horse: { alive: 27, fallen: 0 }, sheepdog: { alive: 1, fallen: 0 }, leopard: { alive: 1, fallen: 0 }, argymaq: { alive: 1, fallen: 0 } });
    expect(born.bodies.every(body => body.state === 'idle' && body.alive)).toBe(true);
    expect(structuredClone(born)).toEqual(born);
    // every saved owner the plan installs, so a host left out fails here; the product's sim reads install first (H18);
    // from Nalati r19 the rider is the declared mount's (HOST-AUDIT HA17); from r27 the trail is the page's `grass.trail`
    expect([...live.host.adapters.keys()].filter(id => !id.startsWith('runtime.actor.')).sort((a, b) => a < b ? -1 : a > b ? 1 : 0)).toEqual(['grass.trail', 'nalati.creatures', 'nalati.elites', 'nalati.raid', 'nalati.taming', 'nalati.weather', 'riding.declared', 'sim-read.nalati.balbal-heights', 'sim-read.nalati.titan-pose']);

    // AI: stand the player by the den; the pack stalks him, and the dog keeps its own round on the fixed tick
    const journey = runHeadlessJourney(live.host, input => { live.step(input); }, { ticks: 900, start: { x: -125, z: 95, yaw: 0 }, points: [{ x: -125, z: 95 }, { x: -140, z: 90 }] });
    expect(journey.final.tick).toBeGreaterThan(900);
    const stalked = populationCensus(live.host), was = new Map(born.bodies.map(body => [body.id, body]));
    expect(stalked.bodies.filter(body => body.kind === 'wolf').map(body => body.state)).toEqual(Array.from({ length: 5 }, () => 'stalk'));
    const moved = stalked.bodies.filter(body => { const before = was.get(body.id); return before !== undefined
      && Math.hypot(body.position[0] - before.position[0], body.position[2] - before.position[2]) > 1; }).map(body => body.id);
    expect(moved).toEqual(expect.arrayContaining(['creature:0', 'creature:1', 'creature:2', 'creature:3', 'creature:4', 'creature:20']));

    // a fallen elite stays on the census until its keeper says otherwise
    kill(live, 'creature:25');
    const fallen = populationCensus(live.host);
    expect(fallen.kinds['leopard']).toEqual({ alive: 0, fallen: 1 });
    expect(fallen.alive).toBe(34);

    // night: the declared clock wakes Kokbori, its pack spawned around it
    await live.host.dayClock?.set(0.9);
    steps(live, 300);
    const night = populationCensus(live.host);
    expect(live.host.dayClock?.dayPhase).toBe('night');
    expect(night.kinds['kokbori']).toEqual({ alive: 1, fallen: 0 });
    expect(night.kinds['wolf']?.alive).toBe(10);
    expect(byId(night, 'creature:36').kind).toBe('kokbori');

    // snapshot → restore: the census (bodies, poses) and the canonical state come back exactly, and carry on together
    restored = await resident(serializeSimSnapshot(snapshotSimHostBytes(live.host)));
    expect(populationCensus(restored.host)).toEqual(night);
    expect(canonicalSimDigest(snapshotSimHost(restored.host))).toBe(canonicalSimDigest(snapshotSimHost(live.host)));
    for (let tick = 0; tick < 1200; tick++) { live.step([]); restored.step([]); }
    expect(populationCensus(restored.host)).toEqual(populationCensus(live.host));

    // the admission programme's delayed raid brings its three raiders at the flock. FAST-SLOW-TESTS FS1: the raid was
    // 121.7 s (7,300 ticks) away here and the original stepped 18,000 idle ticks to reach it. Its saved countdown jumps
    // to one second, so the programme's own raid tick still runs the countdown out, admits the raid and spawns the pack.
    const due = jumpOwnerClock(live.host, 'nalati.raid', ['state.raidT'], state => v.parse(Raid, state), state => {
      expect(state.state.spawned).toBe(0); expect(state.state.raidT).toBeGreaterThan(60);
      return { ...state, state: { ...state.state, raidT: 1 } };
    });
    expect(due.state.raidT).toBe(1);
    steps(live, 600);
    const raided = populationCensus(live.host);
    expect(raided.kinds['wolf']?.alive).toBe(13);
    expect(['creature:42', 'creature:43', 'creature:44'].map(id => byId(raided, id).kind)).toEqual(['wolf', 'wolf', 'wolf']);
    // the programme spawned them, once, from the jumped countdown
    expect(v.parse(Raid, live.host.adapters.get('nalati.raid')?.snapshot()).state.spawned).toBe(1);
  } finally { restored?.dispose(); live.dispose(); }
}, 180_000);
