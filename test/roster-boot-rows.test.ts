// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../src/shared/engine/sim/snapshot';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { SimHost } from '@wildshard/engine/sim';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { standingHosts } from '../src/server/game/shardfile/nativeAssembly';
import { builtFolder } from '../src/test/game/builtFolder';
import { expectSame } from './helpers/sameWorld';
import { fightFile } from './fixtures/fightRows';

// HOST-AUDIT HA15/HA17 (lane ha15-6): Nalati's roster is its boot rows' `roster`; the `riding.roster` row read nothing
// else. Its habitat is at `world/habitats/<id>` (format 0.119, the bake's `owners` naming it). A boot with no roster stands
// none; a patrol row naming no species book reads its kinds from their rows and look books, so a kind they do not carry is
// refused. HOST-AUDIT HA15 (lane f114-pins2): the pinned Nalati (r27) ships exactly that (no `server/riding` section, the
// habitat at its home, a patrol row naming no species book), so the r24-with-its-row-dropped equivalence has no pinned
// reference left and is retired; r27's own rows stand the roster, play, save and stand again tick for tick.
const HABITAT = 'world/habitats/grasslands.json', OLD_HABITAT = 'sim/population-metadata.json';
type Section = Readonly<Record<string, unknown>> & { readonly hosts?: readonly Readonly<Record<string, unknown>>[] };
let rapier: Rapier | undefined;

/** The pinned product with no boot roster (`boot: false`), or with the patrol riders' species row naming no look book
 *  (`rider`). */
function moved(product: ShardFolder, { boot = true, rider }: { readonly boot?: boolean; readonly rider?: string } = {}): ShardFolder {
  const section = (name: string): unknown => {
    const rows = product.section(name as never) as unknown as Section;
    if (name !== 'server/world' || boot) return rows;
    return { ...rows, boot: { value: { phases: [], hunt: {} } } };
  };
  const shardfile = rider === undefined ? product.shardfile : { ...product.shardfile, rows: { ...product.shardfile.rows,
    species: product.shardfile.rows.species.map(row => { if (row.kind !== rider) return row; const { book: _book, ...rest } = row; return rest as typeof row; }) } };
  return new Proxy(product, { get(target, key, receiver) {
    if (key === 'section') return section;
    if (key === 'shardfile') return shardfile;
    const value: unknown = Reflect.get(target, key, receiver);
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
  } });
}
async function nalati(moveRows: false | Parameters<typeof moved>[1], snapshot?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = builtFolder('nalati-grasslands'), loaded = await loadHeadlessFolder(directory), descriptor = outputDescriptor(loaded.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const product = moveRows === false ? loaded : moved(loaded, moveRows);
  return createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
}
const save = (host: SimHost): string => serializeSimSnapshot(snapshotSimHostBytes(host));
const observe = ({ host }: NativeHeadlessResident) => ({ tick: host.state.tick, bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]),
  rng: host.rng.snapshot(), feet: leadPlayer(host).position.toArray() });

test('HA15/HA17: the boot rows stand the roster with no roster row; the habitat reads from its home', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), rows = (await standingHosts(product)).map(row => row.host);
  expect(product.has('server/riding' as never)).toBe(false);
  expect(rows).toContain('riding.roster');
  expect((await standingHosts(moved(product, { boot: false }))).map(row => row.host)).toEqual(rows.filter(host => host !== 'riding.roster'));
  expect((product.section('server/world' as never) as unknown as { bake: { owners: unknown } }).bake.owners).toEqual({ file: HABITAT });
  expect(product.hasFile(OLD_HABITAT)).toBe(false);
  expect(product.hasFile(HABITAT)).toBe(true);
  expect(await product.json(HABITAT)).toBeTypeOf('object');
});

test('HA15/HA17: the rows\' world, saved and stood again, plays tick for tick', async () => {
  const world = await nalati(false);
  let stood: NativeHeadlessResident | undefined;
  try {
    for (let tick = 1; tick <= 120; tick++) {
      for (const each of [world, ...stood === undefined ? [] : [stood]]) each.host.step();
      if (stood !== undefined) expectSame(observe(stood), observe(world), `stood ${String(tick)}`);
      if (tick === 60) {
        stood = await nalati(false, save(world.host));
        expect(save(stood.host), 'stood as saved').toBe(save(world.host));
      }
    }
    expect(world.host.entities.size).toBeGreaterThan(20);
  } finally { stood?.dispose(); world.dispose(); }
  // lane f114: about 6 s here, but over 30 s on a loaded CI shard (afb2c5165, tests (7)); 50 s stays under the 60 s file cap
}, 50_000);

test('HA15: a patrol row naming no species book needs its kinds on their rows', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands'));
  const rider = (await product.json<{ patrol: { actors?: { kind: string } } }>(fightFile(product, 'nalati.patrol', 'rows'))).patrol.actors?.kind;
  if (rider === undefined) throw new Error('Nalati\'s patrol declares no riders');
  await expect(nalati({ rider })).rejects.toThrow('names no species book');
});
