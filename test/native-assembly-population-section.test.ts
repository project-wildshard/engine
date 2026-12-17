// ONE-FORMAT OF29e1: a native plan that names no `population.*` host stands the population family from the product's declared
// files (environment, roster, elites, the night director, elites ready), in the hosts' order. The current Pine pin has no
// explicit population hosts. Pine r39 (`creatures`, `elites` on, HA15/HA18) ships camps, no roster file and its elites in
// their home: the family is its environment (camps stand it aside), its elites, its night director, elites ready. The r10 plan's named hosts (CP16, kept originals)
// read the roster and elites files no pin ships any more, so that tick-for-tick case is retired.
// oxlint-disable-next-line import/no-nodejs-modules -- The native proof reads the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { NativeAssemblyPlan } from '@wildshard/format/nativeAssembly';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { serverInputFiles } from '../src/shared/game/shardfile/serverSkinRigs';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { serializeSimSnapshot, snapshotSimHost, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { canonicalSimDigest } from '../src/test/engine/simState';
import { builtFolder } from '../src/test/game/builtFolder';
import { withSectionPopulation } from '../src/server/game/shardfile/nativeAssembly';
import { shippedPlan } from '../src/test/game/shippedPlan';

async function shipped() {
  const directory = builtFolder('pine-hollow'), loaded = await loadHeadlessFolder(directory);
  const descriptor = outputDescriptor(loaded.shardfile);
  if (descriptor === undefined) throw new Error('Missing admitted pine-hollow output');
  const assets = new Map(serverInputFiles(descriptor.index.files, loaded.shardfile)
    .map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const product = loaded, shard = product.shardfile;
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  return { product, shard, assets, rapier };
}
type Shipped = Awaited<ReturnType<typeof shipped>>;
const plan = async (product: ShardFolder): Promise<NativeAssemblyPlan> => await shippedPlan(product);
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
  expect((await withSectionPopulation(fixture.product, [])).map(row => row.host))
    .toEqual(['population.environment', 'population.elites', 'population.spawn-script', 'population.elites-ready']);
  const declared = await open(fixture, fixture.product);
  let restored: NativeHeadlessResident | undefined;
  try {
    expect(declared.host.entities.size, 'the declared family stands Pine\'s population').toBeGreaterThan(0);
    const digests = run(declared, 1800);
    restored = await open(fixture, fixture.product, serializeSimSnapshot(snapshotSimHostBytes(declared.host)));
    expect(canonicalSimDigest(snapshotSimHost(restored.host))).toBe(canonicalSimDigest(snapshotSimHost(declared.host)));
    expect(run(restored, 300)).toEqual(run(declared, 300));
    expect(digests).toHaveLength(30);
  } finally { restored?.dispose(); declared.dispose(); }
}, 600_000);
