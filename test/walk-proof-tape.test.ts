// oxlint-disable-next-line import/no-nodejs-modules -- The walk proof runs the shipped product bytes in the real worker.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { proveAuthorSimulation, proveWalkSimulation } from '../src/server/host/headless';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import type { AuthorProofPlan, HeadlessCommand } from '../src/shared/host/tickProtocol';
import { builtFolder } from '../src/test/game/builtFolder';
import { loadScaledMs } from './fixtures/loadBudget';

// HOST-AUDIT walk tapes (coordinator, 2026-12-09): a proof tape that asks no fact still proves its checkpoint and its
// replay, on every shard. A native-runtime shard walks from its built product; a data-only one walks the same way, and
// its grid proof takes a tape with no facts too.

async function shipped(slug: string) {
  const directory = builtFolder(slug), product = await loadHeadlessFolder(directory), shard = product.shardfile;
  const descriptor = outputDescriptor(shard);
  if (descriptor === undefined) throw new Error(`Missing admitted ${slug} output`);
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  return { directory, shard, assets, sections: descriptor.sections };
}
/** Walk forward, hop every two seconds, turn: real player input, no facts asked. */
function walkTape(ticks: number, checkpointTick: number): AuthorProofPlan {
  const tape = Array.from({ length: ticks }, (_, tick): HeadlessCommand[] =>
    [{ kind: 'player', moveX: tick < ticks / 2 ? 0.3 : -0.3, moveZ: -1, yaw: tick / 100, ...tick % 120 === 20 ? { jump: true } : {} }]);
  return { version: 1, tape, checkpointTick, requiredFacts: [] };
}

test('a native-runtime shard proves a walk tape from its built product: checkpoint, restore and an exact replay', async () => {
  const { directory, shard, assets } = await shipped('driftwood-isle');
  expect(shard.runtime).not.toBeNull();
  const plan = walkTape(90, 40);
  await expect(proveAuthorSimulation(shard, assets, plan)).rejects.toThrow(/data-only gameplay; a native shard proves a walk tape/u);
  await expect(proveWalkSimulation(shard, assets, plan)).rejects.toThrow(/walks from its built product folder/u);
  const report = await proveWalkSimulation(shard, assets, plan, { product: directory });
  expect(report).toMatchObject({ version: 1, walk: true, ticks: 90, checkpointTick: 40, replay: { suffixTicks: 50, exact: true } });
  expect(report.moved).toBeGreaterThan(1);
}, loadScaledMs(60_000));

// The tick adapter's fall nets are in its continuation: this walk falls off the shard after its save, and before they
// were kept the replay stood the player at the start where the straight run stood them on their last firm ground.
test('a walk that falls after its save is caught on the same ground in the replay', async () => {
  const { directory, shard, assets, sections } = await shipped('far-reach');
  const report = await proveWalkSimulation(shard, assets, walkTape(600, 250), { product: directory, sections });
  expect(report).toMatchObject({ walk: true, replay: { suffixTicks: 350, exact: true } });
}, loadScaledMs(60_000));

test('a data-only shard with no quest fact walks, and its grid proof takes a tape that asks no fact', async () => {
  const { directory, shard, assets, sections } = await shipped('open-plot-saltwind-lighthouse');
  expect(shard.runtime).toBeNull();
  const plan = walkTape(60, 25);
  // an SDK may lend the folder for every shard: a data-only one still walks on its own simulation
  const walked = await proveWalkSimulation(shard, assets, plan, { sections, product: directory });
  expect(walked).toMatchObject({ walk: true, ticks: 60, replay: { suffixTicks: 35, exact: true }, facts: [] });
  const grid = await proveAuthorSimulation(shard, assets, plan, sections);
  expect(grid).toMatchObject({ ticks: 60, checkpointTick: 25, grid: { restored: true, loads: 2 }, ledger: { facts: [] } });
}, loadScaledMs(60_000));

test('a walk tape asks no facts or items and replays at least one tick', async () => {
  const { shard, assets, sections } = await shipped('open-plot-saltwind-lighthouse');
  const plan = walkTape(10, 5);
  await expect(proveWalkSimulation(shard, assets, { ...plan, requiredFacts: ['q.done'] }, { sections })).rejects.toThrow(/asks no facts or items/u);
  await expect(proveWalkSimulation(shard, assets, { ...plan, requiredItems: { coins: 1 } }, { sections })).rejects.toThrow(/asks no facts or items/u);
  await expect(proveWalkSimulation(shard, assets, { ...plan, checkpointTick: 10 }, { sections })).rejects.toThrow(/at least one tick after its checkpoint/u);
});
