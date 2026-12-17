// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { Vector3 } from 'three';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { encounterRows } from '../../src/shared/engine/sim/encounterRows';
import { shardRows } from '../../src/shared/engine/sim/shardRows';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { SimHost } from '@wildshard/engine/sim';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { expectSame } from './sameWorld';

// HOST-AUDIT HA17 (lane ha17-9): Nalati's elite roster in a room, stood by the `riding.elites` and `riding.elites-ready`
// host rows and by the plan's `elites` (format 0.119: the same four fields, the readiness standing with them), tick for
// tick. The pinned product (r27, `mounts` on) is the plan's world; the old one has its `elites` moved back into the two rows;
// `folders` names an off build (rows) and an on build (the plan's). The player stands 16 m off argymaq, the stallion the
// roster binds to its herd, until he warns and displays his lane, then up close. Every body, the streams, the player, his
// encounter row and every word said are compared each tick, the whole save every 120. Mid-play a world is saved and stood
// again (`across`: the rows' world's save stands in the plan's); it plays on alike for `stood` ticks. J295: one stood
// world a play, so a file stays well under CI's 60 s.
let rapier: Rapier | undefined;
const ID = 'argymaq';
type Section = Readonly<Record<string, unknown>> & { readonly hosts?: readonly { readonly host: string }[] };
/** Nalati r27 (`mounts` on) writes server/world's `elites`, with no server/riding section. The rows' world is the pinned
 *  product with them moved back into the `riding.elites` and `riding.elites-ready` host rows a server/riding section held
 *  (r25's rows, the same four fields). `keep`: the plan's `elites` stay too (a world that names its elites twice). */
export function rowsElites(product: ShardFolder, keep = false): ShardFolder {
  const world = product.section('server/world') as unknown as Section, elites = world['elites'];
  if (elites === undefined) throw new Error('The pinned product declares no elites in server/world');
  if (product.has('server/riding' as never)) throw new Error('The pinned product still writes a server/riding section');
  const riding = { version: 1, hosts: [{ host: 'riding.elites', ...elites as Readonly<Record<string, unknown>> }, { host: 'riding.elites-ready' }] };
  const { elites: _elites, ...without } = world, moved = keep ? world : without;
  return new Proxy(product, { get(target, key, receiver) {
    if (key === 'has') return (name: string): boolean => name === 'server/riding' || target.has(name as never);
    if (key === 'section') return (name: string): unknown => name === 'server/riding' ? riding : name === 'server/world' ? moved : target.section(name as never);
    const value: unknown = Reflect.get(target, key, receiver);
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
  } });
}
export async function nalati(declared: boolean | 'twice', snapshot?: string, folder?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = folder ?? builtFolder('nalati-grasslands'), loaded = await loadHeadlessFolder(directory), descriptor = outputDescriptor(loaded.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  // with `folder` an off build names its own rows; the live pin is the plan's world, its rows moved back for the old one
  const product = folder !== undefined || declared === true ? loaded : rowsElites(loaded, declared === 'twice');
  return createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
}
const stallionOf = (host: SimHost) => [...host.entities.values()].find(actor => actor.kind === ID && actor.variant === 'stallion') ?? null;
const stand = (host: SimHost, x: number, z: number): void => { const player = leadPlayer(host), at = new Vector3(x, host.groundHeightAt(x, z) + .1, z); player.position.copy(at); player.motor.resetAt(at); };
const save = (host: SimHost): string => serializeSimSnapshot(snapshotSimHostBytes(host));
/** A world's save as compared: a `mounts` on build's trail is the page's (`grass.trail`, ha17), the off build's the host
 *  row's (`nalati.trample`, the same state). */
const seen = (host: SimHost): string => save(host).replaceAll('{"id":"nalati.trample"', '{"id":"grass.trail"');
function observe({ host }: NativeHeadlessResident) {
  const player = leadPlayer(host);
  return { tick: host.state.tick, row: encounterRows(host).get(`encounter:${ID}`)?.(), bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]),
    rng: host.rng.snapshot(), feet: player.position.toArray(), health: player.health.snapshot(), said: shardRows(host).calls.splice(0).map(call => [call.name, [...call.args]]) };
}
/** A stood world beside its source: banners and signatures are moments counted, no part of a save; nor what was said. */
const unsaved = (view: ReturnType<typeof observe>) => ({ ...view, row: view.row === undefined ? undefined : { ...view.row, banners: 0, signatures: 0 }, said: [] });

/** The play in every world, tick for tick; its story. `declared`: the plan's world is the pinned product with its rows
 *  moved (the old world stands the rows); or not, with `folders` naming an off build and an on build. J295 splits a play
 *  in two without dropping a check: `compare` (the plan's world beside the old one each tick, saves at 120) and `save`
 *  (a world saved and stood again beside the old one). The old world and the inputs are the same either way, so each half
 *  checks what the whole play did; with `compare` off the plan's world plays only until its save is taken (none across). */
export async function elitesWorld(declared: boolean, folders: { readonly old?: string; readonly plan?: string } = {},
  { ticks = 180, stood = 120, across = false, compare = true, save: saved = true }: { readonly ticks?: number; readonly stood?: number;
    readonly across?: boolean; readonly compare?: boolean; readonly save?: boolean } = {}) {
  if (!compare && !saved) throw new Error('A play checks the plan\'s world beside the old one, or a stood world, or both');
  const old = await nalati(false, undefined, folders.old), plan = compare || !across ? await nalati(declared, undefined, folders.plan) : undefined;
  let stoodWorld: NativeHeadlessResident | undefined, savedAt = -1;
  const story = { ticks: 0, lanes: 0, said: 0, savedAt: -1 };
  try {
    const playing = (): NativeHeadlessResident[] => plan === undefined || (!compare && savedAt >= 0) ? [] : [plan];
    const worlds = (): NativeHeadlessResident[] => [old, ...playing(), ...(stoodWorld === undefined ? [] : [stoodWorld])];
    const horse = stallionOf(old.host);
    if (horse === null) throw new Error('No argymaq stallion');
    const near = (metres: number): void => { const at = horse.position.clone(); for (const { host } of worlds()) stand(host, at.x + metres, at.z); };
    const heal = (): void => { for (const { host } of worlds()) { const health = leadPlayer(host).health; health.attributes.health = health.attributes.maxHealth ?? 100; } };
    near(16);
    for (let tick = 1; tick <= ticks; tick++) {
      if (story.lanes > 0 && tick % 30 === 0) near(6);
      for (const { host } of worlds()) host.step();
      const a = observe(old);
      story.said += a.said.length;
      for (const [name, args] of a.said) if (name === `elite.lane:${ID}` && (args?.length ?? 0) > 0) story.lanes++;
      if (compare && plan !== undefined) {
        expectSame(observe(plan), a, `tick ${String(tick)}`);
        if (tick % 120 === 0) expect(seen(plan.host), `save at ${String(tick)}`).toBe(seen(old.host));
      }
      if (stoodWorld !== undefined) {
        expectSame(unsaved(observe(stoodWorld)), unsaved(a), `stood ${String(tick)}`);
        if (tick - savedAt >= stood) { stoodWorld.dispose(); stoodWorld = undefined; }
      }
      // saved once he has shown his lane (or two thirds in): the plan's world stands from the save
      if (saved && savedAt < 0 && (story.lanes > 0 || tick === Math.floor(ticks * 2 / 3))) {
        savedAt = tick;
        const source = across || plan === undefined ? old : plan;
        stoodWorld = await nalati(declared, save(source.host), folders.plan);
        expect(seen(stoodWorld.host), 'stood as saved').toBe(seen(source.host));
      }
      if (leadPlayer(old.host).health.attributes.health < 40) heal();
    }
    story.ticks = ticks; story.savedAt = savedAt;
    return story;
  } finally { stoodWorld?.dispose(); plan?.dispose(); old.dispose(); }
}
