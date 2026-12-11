// ONE-FORMAT OF29e1: a native plan that names no `population.*` host stands the population family from the product's declared
// files (environment, shelter, roster, elites, the night director, elites ready), in the hosts' order. The current Pine pin
// has no explicit population hosts; the r10 pin's six declarations run as written (CP16, kept originals).
// oxlint-disable-next-line import/no-nodejs-modules -- The native proof reads the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { NativeAssemblyFeature, NativeAssemblyPlan } from '@wildshard/format/nativeAssembly';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { serverInputFiles } from '../src/shared/game/shardfile/serverSkinRigs';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { serializeSimSnapshot, snapshotSimHost, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { canonicalSimDigest } from '../src/test/engine/simState';
import { builtFolder } from '../src/test/game/builtFolder';
import { asRows } from './fixtures/campPort';
import { foldedPlan, shippedPlan, withPlanFile } from '../src/test/game/shippedPlan';

async function shipped() {
  const directory = builtFolder('pine-hollow'), loaded = await loadHeadlessFolder(directory);
  const descriptor = outputDescriptor(loaded.shardfile);
  if (descriptor === undefined) throw new Error('Missing admitted pine-hollow output');
  const assets = new Map(serverInputFiles(descriptor.index.files, loaded.shardfile)
    .map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  // HOST-AUDIT Wave 2: Pine r25 ships camps; the old host's Pine is its r21 rows read back from them, with a made-up
  // rain shelter (`asRows`)
  const product = await asRows(loaded), shard = product.shardfile;
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  return { product, shard, assets, rapier };
}
type Shipped = Awaited<ReturnType<typeof shipped>>;
const plan = async (product: ShardFolder): Promise<NativeAssemblyPlan> => await shippedPlan(product);
/** The final six features from Pine r10's native assembly plan (pin 0022c95d). */
const legacyPopulation: readonly NativeAssemblyFeature[] = [
  {host: 'population.environment', rows: {file: 'server/habitat.json'}},
  // HOST-AUDIT HA9 bridge: the Wave 3 format drops the shelter host row, so the old plan's row is named off its type
  {host: 'population.shelter', rows: {file: 'actors/shelter.json'}} as unknown as NativeAssemblyFeature,
  {host: 'population.roster', rows: {file: 'actors/roster.json'}},
  {host: 'population.elites', file: 'actors/elites.json'},
  {host: 'population.spawn-script', id: 'pine.night'},
  {host: 'population.elites-ready'},
];
async function withLegacyPopulation(fixture: Shipped): Promise<ShardFolder> {
  const { product, plan: own } = await foldedPlan(fixture.product); // FP16c, FP21: a planless pin's sections folded into one plan
  return withPlanFile(product, { ...own, features: [...own.features, ...legacyPopulation] });
}
const open = (fixture: Shipped, product: ShardFolder, snapshot?: string): Promise<NativeHeadlessResident> =>
  createNativeHeadlessResident({ shard: product.shardfile, assets: fixture.assets, rapier: fixture.rapier, product }, snapshot);
function run(live: NativeHeadlessResident, ticks: number): string[] {
  const digests: string[] = [];
  for (let tick = 0; tick < ticks; tick++) {
    live.step([]);
    if (tick % 60 === 59) digests.push(canonicalSimDigest(snapshotSimHost(live.host)));
  }
  return digests;
}

test('Pine with no population host in its plan stands the family from its files, and saves and restores', async () => {
  const fixture = await shipped();
  expect((await plan(fixture.product)).features.some(row => row.host.startsWith('population.')), 'the shipped plan has no population hosts').toBe(false);
  const declared = await open(fixture, fixture.product);
  let restored: NativeHeadlessResident | undefined, legacy: NativeHeadlessResident | undefined;
  try {
    // CP16 (kept originals admit as stored): the r10 spelling, six named population hosts (Pine r5, r6 and r10), runs as
    // written and tick for tick as the family stood from the files (OF29e1's proof, kept).
    legacy = await open(fixture, await withLegacyPopulation(fixture));
    const twin = await open(fixture, fixture.product);
    try { expect(run(legacy, 600)).toEqual(run(twin, 600)); } finally { twin.dispose(); }
    expect(declared.host.entities.size, 'the declared family stands Pine\'s population').toBeGreaterThan(0);
    const digests = run(declared, 1800);
    restored = await open(fixture, fixture.product, serializeSimSnapshot(snapshotSimHostBytes(declared.host)));
    expect(canonicalSimDigest(snapshotSimHost(restored.host))).toBe(canonicalSimDigest(snapshotSimHost(declared.host)));
    expect(run(restored, 300)).toEqual(run(declared, 300));
    expect(digests).toHaveLength(30);
  } finally { legacy?.dispose(); restored?.dispose(); declared.dispose(); }
}, 600_000);
