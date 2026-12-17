// oxlint-disable-next-line import/no-nodejs-modules -- The population journey runs the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { campedShard } from '../src/shared/game/shardfile/creatureCamps';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { HeadlessSimulation } from '../src/server/host/headless';
import { openWorldAdapter, type WorldAdapter } from '../src/server/host/openWorld';
import { runHeadlessJourney } from '../src/shared/host/headlessJourney';
import { serializeSimSnapshot, snapshotSimHost, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { populationCensus } from '../src/shared/game/population/census';
import { canonicalSimDigest } from '../src/test/engine/simState';
import { builtFolder } from '../src/test/game/builtFolder';
import { loadScaledMs } from './fixtures/loadBudget';
import { liveSection } from './fixtures/livePin';

// P1-E3.1b: Driftwood's population on the shipped headless host, from its built product and nothing else: the plan and
// rows under server/, no fixture and no overlay.

const SLUG = 'driftwood-isle', PRACTICE = 'creature:21';

async function shipped() {
  const directory = builtFolder(SLUG), product = await loadHeadlessFolder(directory), shard = product.shardfile;
  const descriptor = outputDescriptor(shard);
  if (descriptor === undefined) throw new Error(`Missing admitted ${SLUG} output`);
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  return { directory, product, shard, assets, descriptor, rapier, resident: (snapshot?: string) => createNativeHeadlessResident({ shard, assets, rapier, product }, snapshot) };
}
const kill = (resident: NativeHeadlessResident, id: string): void => {
  const actor = resident.host.entities.get(id);
  if (actor === undefined || !actor.alive) throw new Error(`No live creature ${id}`);
  const dealt = resident.host.combat.hit({ source: 'env', sourceTags: ['dmg.legacy', 'cover.checked'], target: actor.combatActor(),
    amount: actor.maxHp * 10, point: actor.position.clone(), dir: new Vector3(0, 0, 1) });
  if (dealt?.killed !== true) throw new Error(`Creature ${id} did not fall`);
};
const steps = (resident: NativeHeadlessResident, ticks: number): void => { for (let i = 0; i < ticks; i++) resident.step([]); };

// QA-11-22 row 12b: real-clock fences stretch with the machine's load (red in a land gate under load, green alone);
// on an idle or hosted machine loadScaledMs keeps every number, and each test proves the same thing.
test('Driftwood spawns, moves, kills and returns its declared population headless, and its census round-trips a snapshot', async () => {
  const { shard, resident } = await shipped();
  const live = await resident();
  let restored: NativeHeadlessResident | undefined;
  try {
    // spawning: every declared spawn row (Driftwood rev 7, OF22e2) and, from rev 20, every camp's body (the rows its
    // camps stand as, `campedShard`) stands in the world; the Captain waits out of it for his wake
    const rows = campedShard(shard).creatures.spawns;
    const born = populationCensus(live.host);
    expect(born.bodies.map(body => body.id).sort()).toEqual(rows.map(row => row.id).sort());
    expect(born.kinds).toEqual({ captain: { alive: 0, fallen: 1 }, boar: { alive: 11, fallen: 0 }, bear: { alive: 2, fallen: 0 }, crab: { alive: 9, fallen: 0 }, monkey: { alive: 11, fallen: 0 }, sailor: { alive: 1, fallen: 0 } });
    expect(born.alive).toBe(34);
    expect(rows.find(row => row.id === PRACTICE)?.species).toBe('creature.crab');
    const wire = JSON.stringify(born); // plain JSON: no live body, vector or clock
    expect(JSON.parse(wire)).toEqual(born);

    // AI: walk the player at the eastern herd; the boars, the crabs and the monkeys above them move on the fixed tick
    const journey = runHeadlessJourney(live.host, input => { live.step(input); }, { ticks: 900, points: [{ x: 0, z: -194 }, { x: 60, z: -130 }] });
    expect(journey.ticks).toBe(900);
    const walked = populationCensus(live.host), was = new Map(born.bodies.map(body => [body.id, body]));
    const moved = walked.bodies.filter(body => { const before = was.get(body.id); return before !== undefined
      && Math.hypot(body.position[0] - before.position[0], body.position[2] - before.position[2]) > 1; }).map(body => body.kind);
    // rev 7's crabs scuttle on their declared brain too
    expect(new Set(moved)).toEqual(new Set(['boar', 'bear', 'crab', 'monkey']));
    expect(walked.bodies.some(body => body.state === 'perch')).toBe(true);

    // a fallen boar counts as fallen; its return is the keeper's, and it stays down for its 300 s minimum
    kill(live, 'creature:7');
    steps(live, 1);
    expect(populationCensus(live.host).kinds['boar']).toEqual({ alive: 10, fallen: 1 });

    // snapshot → restore mid-life: the census and the canonical state come back exactly and carry on identically
    restored = await resident(serializeSimSnapshot(snapshotSimHostBytes(live.host)));
    expect(populationCensus(restored.host)).toEqual(populationCensus(live.host));
    expect(canonicalSimDigest(snapshotSimHost(restored.host))).toBe(canonicalSimDigest(snapshotSimHost(live.host)));

    // the practice crab returns after 45 s dead and 1.5 s fading, with the player over 30 m away
    kill(live, PRACTICE); kill(restored, PRACTICE);
    for (let tick = 0; tick < 2700; tick++) { live.step([]); restored.step([]); }
    expect(populationCensus(live.host).kinds['crab']).toEqual({ alive: 8, fallen: 1 });
    expect(populationCensus(restored.host)).toEqual(populationCensus(live.host));
    for (let tick = 0; tick < 120; tick++) { live.step([]); restored.step([]); }
    const returned = populationCensus(live.host);
    expect(returned.kinds['crab']).toEqual({ alive: 9, fallen: 0 });
    expect(returned.bodies.find(body => body.kind === 'crab' && body.position[2] < -100)?.alive).toBe(true);
    expect(populationCensus(restored.host)).toEqual(returned);
    expect(canonicalSimDigest(snapshotSimHost(restored.host))).toBe(canonicalSimDigest(snapshotSimHost(live.host)));
  } finally { restored?.dispose(); live.dispose(); }
}, loadScaledMs(120_000));

// SERVER-PARITY HS1: the worker ticks the room's world (`openWorldAdapter`), so its twin on this thread is that world too
test('the worker runs Driftwood from its built product, tick for tick with the room\'s world', async () => {
  const { directory, shard, assets, product, rapier } = await shipped();
  // TS11 / FL23: the worker's start (its own thread loading ~530 source modules) is most of this case. The resident is
  // built and stepped on this thread meanwhile, instead of after it: the same two owners, inputs and ticks.
  const starting = HeadlessSimulation.create(shard, assets, undefined, { deadline: 'advisory', product: directory });
  starting.catch(() => undefined); // observed now; `await starting` below still throws its refusal
  let live: WorldAdapter | undefined;
  try {
    live = await openWorldAdapter({ shard, assets, rapier, product });
    const sim = await starting, commands = [{ kind: 'player' as const, moveX: 0.6, moveZ: 0.8, yaw: 0 }];
    const part = sim.verbTapePart({ version: 1, observe: [], segments: [{ id: 'same-300-inputs', ticks: 300, commands }] });
    part.catch(() => undefined); // awaited below; a throw on this thread first must not leave it unhandled
    await new Promise(resolve => { setImmediate(resolve); }); // let the tape request reach the worker before this thread steps
    for (let tick = 0; tick < 300; tick++) live.step(commands);
    const result = await part;
    expect(result.commit.tick).toBe(300);
    expect(result.commit.snapshot).toBe(serializeSimSnapshot(snapshotSimHostBytes(live.host)));
    expect(live.host.entities.size).toBe(35); // 34 declared bodies and the Captain's, waiting for his wake
  } finally { await (await starting.catch(() => undefined))?.dispose(); live?.dispose(); }
}, loadScaledMs(10_000)); // Both owners still run every tick; only the final full continuation is asserted and published.

test("Driftwood's server files stay off every client path", async () => {
  const { descriptor, directory } = await shipped(), { admission, files, packs } = descriptor.index;
  const server = admission.server ?? [], names = server.map(row => row.name).sort();
  // Driftwood rev 7 (OF22e2): the keeper, the mixed population and the swords left with their hosts
  // FP16b: from the SDK 0.4.30 pin on, no plan file; its settings and hosts are sections
  const plan = server.some(row => row.name === 'server/native-assembly.json') ? ['server/native-assembly.json'] : [];
  // HOST-AUDIT HA19 (Driftwood r28, `quests` on): the kill steps, policy, props and spots are the quest table's `servers` row
  expect(names).toEqual([...plan, 'server/physics.json']);
  const table = liveSection('driftwood-isle', 'quests/quests') as { quests: { servers: Record<string, unknown>[] } };
  expect(Object.keys(table.quests.servers[0] ?? {})).toEqual(expect.arrayContaining(['frame', 'kills', 'props', 'spots']));
  const shard: unknown = JSON.parse(readFileSync(`${directory}/shard.json`, 'utf8'));
  const hashes = new Set(server.map(row => row.hash)), listed = JSON.stringify([shard, packs], (key, value: unknown) => key === 'server' ? undefined : value);
  expect(files.filter(file => hashes.has(file.hash) || file.path.startsWith('server/') || file.name?.startsWith('server/') === true)).toEqual([]);
  for (const hash of hashes) expect(listed.includes(hash)).toBe(false);
});
