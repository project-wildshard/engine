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

// HOST-AUDIT HA15/HA17 (lane ha15-6): Nalati's roster is its boot rows' `roster`; the `riding.roster` row read nothing
// else. The pinned product (r24) with that row dropped, and its habitat at `world/habitats/<id>` (format 0.119, the bake's
// `owners` naming it), plays its own rows' world tick for tick: every body, the streams, the player, the save at 60,
// and a world stood again from the rows' save. A boot with no roster stands none; a patrol row naming no species book
// reads its kinds from their rows, so r24 (whose rows carry none) is refused.
const HABITAT = 'world/habitats/grasslands.json', OLD_HABITAT = 'sim/population-metadata.json';
type Section = Readonly<Record<string, unknown>> & { readonly hosts?: readonly Readonly<Record<string, unknown>>[] };
let rapier: Rapier | undefined;

/** The pinned product as a `mounts` and `creatures` on Nalati writes it: no roster row, the habitat under its home. */
function moved(product: ShardFolder, { boot = true, patrol = false }: { readonly boot?: boolean; readonly patrol?: boolean } = {}): ShardFolder {
  const at = (name: string): string => name === HABITAT ? OLD_HABITAT : name;
  const section = (name: string): unknown => {
    const rows = product.section(name as never) as unknown as Section;
    if (name === 'server/riding') return { ...rows, hosts: (rows.hosts ?? []).filter(row => row['host'] !== 'riding.roster') };
    if (name === 'server/patrol' && patrol) return { ...rows, hosts: (rows.hosts ?? []).map(({ actors: _actors, ...row }) => row) };
    if (name !== 'server/world') return rows;
    const bake = rows['bake'] as Readonly<Record<string, unknown>>;
    return { ...rows, bake: { ...bake, owners: { file: HABITAT } }, ...boot ? {} : { boot: { value: { phases: [], hunt: {} } } } };
  };
  return new Proxy(product, { get(target, key, receiver) {
    if (key === 'section') return section;
    if (key === 'file' || key === 'json' || key === 'hasFile') return (name: string) => (target[key] as (name: string) => unknown).call(target, at(name));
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

test('HA15/HA17: the boot rows stand the roster in its row\'s place; the habitat reads from its home', async () => {
  const product = await loadHeadlessFolder(builtFolder('nalati-grasslands')), rows = (await standingHosts(product)).map(row => row.host);
  expect(rows).toContain('riding.roster');
  expect((await standingHosts(moved(product))).map(row => row.host)).toEqual(rows);
  expect((await standingHosts(moved(product, { boot: false }))).map(row => row.host)).toEqual(rows.filter(host => host !== 'riding.roster'));
  expect(await moved(product).json(HABITAT)).toEqual(await product.json(OLD_HABITAT));
});

test('HA15/HA17: r24 without its roster row plays its own world tick for tick, saved and stood again', async () => {
  const old = await nalati(false), plan = await nalati({});
  let stood: NativeHeadlessResident | undefined;
  try {
    for (let tick = 1; tick <= 120; tick++) {
      for (const world of [old, plan, ...stood === undefined ? [] : [stood]]) world.host.step();
      const a = observe(old);
      expectSame(observe(plan), a, `tick ${String(tick)}`);
      if (stood !== undefined) expectSame(observe(stood), a, `stood ${String(tick)}`);
      if (tick === 60) {
        expect(save(plan.host), 'save at 60').toBe(save(old.host));
        stood = await nalati({}, save(old.host));
        expect(save(stood.host), 'stood as saved').toBe(save(old.host));
      }
    }
    expect(old.host.entities.size).toBeGreaterThan(20);
  } finally { stood?.dispose(); plan.dispose(); old.dispose(); }
  // lane f114: about 6 s here, but over 30 s on a loaded CI shard (afb2c5165, tests (7)); 50 s stays under the 60 s file cap
}, 50_000);

test('HA15: a patrol row naming no species book needs its kinds on their rows', async () => {
  await expect(nalati({ patrol: true })).rejects.toThrow('names no species book');
});
