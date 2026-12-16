// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { Vector3 } from 'three';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { shardRows } from '../../src/shared/engine/sim/shardRows';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { SimHost } from '@wildshard/engine/sim';
import { huntMemoryCodec } from '@wildshard/engine/ai/huntPattern';
import { lendHuntTrampleLaw, type HuntTrampleLaw } from '../../src/server/game/population/huntTrample';
import { nativePopulationOf } from '../../src/server/game/riding/nativePopulation';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { expectSame } from './sameWorld';

// HOST-AUDIT HA17 (lane ha17-7): Nalati's hunt in a room, from its pinned product, its bodies' trample run by the
// `riding.hunt` host's own loop and by a lent trample law (huntTrample.ts), tick for tick. The player sneaks crouched at
// the plains stallion's herd, stands up and runs through it, and walks back out, so the herd bolts through the grass.
// Every body, the streams, the player, every word said and every hunt body's memory (its meter, its state's clocks) are
// compared each tick (a stood world's words aside), the whole save every 120. Mid-walk the law's world is saved and stood
// again, or the host's own save (`across`); it plays on alike for `stood` ticks. J295: one stood world a play.
let rapier: Rapier | undefined;
async function nalati(lent: (() => HuntTrampleLaw) | undefined, snapshot?: string, folder?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = folder ?? builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const unlend = lent === undefined ? () => undefined : lendHuntTrampleLaw(lent);
  try {
    return await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
  } finally { unlend(); }
}
const stand = (host: SimHost, x: number, z: number): void => { const player = leadPlayer(host), at = new Vector3(x, host.groundHeightAt(x, z) + .1, z); player.position.copy(at); player.motor.resetAt(at); };
const save = (host: SimHost): string => serializeSimSnapshot(snapshotSimHostBytes(host));
/** A world's save as compared: a `mounts` on build's trail is the page's (`grass.trail`, ha17), the off build's the host
 *  row's (`nalati.trample`, the same state). */
const seen = (host: SimHost): string => save(host).replaceAll('{"id":"nalati.trample"', '{"id":"grass.trail"');
/** Every hunt body's memory, as its save writes it. */
function memories(host: SimHost): unknown[] {
  const population = nativePopulationOf(host);
  if (population === undefined) throw new Error('No native population');
  return population.bodies.map(body => { const memory = population.hunt.memory(body); return [body.entityId, memory === undefined ? null : huntMemoryCodec.save(memory, undefined)]; });
}
function observe({ host }: NativeHeadlessResident) {
  const player = leadPlayer(host);
  return { tick: host.state.tick, bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]), rng: host.rng.snapshot(), feet: player.position.toArray(),
    health: player.health.snapshot(), said: shardRows(host).calls.splice(0).map(call => [call.name, [...call.args]]), memories: memories(host) };
}

/** The walk in both worlds (and a stood one), tick for tick; its story. HA17 (lane ha17-8): `folders` names local builds
 *  (the old world's and the law's, `mounts` off and on) and what the old world is lent; with no `lent` the law's world
 *  stands its own trample (the plan's brain). */
export async function huntWorld(lent: (() => HuntTrampleLaw) | undefined,
  { ticks = 160, savedAt = 80, stood = 80, across = false }: { readonly ticks?: number; readonly savedAt?: number; readonly stood?: number; readonly across?: boolean } = {},
  folders: { readonly old?: string; readonly law?: string; readonly oldLent?: () => HuntTrampleLaw } = {}) {
  const old = await nalati(folders.oldLent, undefined, folders.old), law = await nalati(lent, undefined, folders.law);
  let stoodWorld: NativeHeadlessResident | undefined;
  const story = { ticks: 0, aware: 0 };
  try {
    const worlds = (): NativeHeadlessResident[] => [old, law, ...(stoodWorld === undefined ? [] : [stoodWorld])];
    const stallion = [...old.host.entities.values()].find(body => body.kind === 'horse' && body.variant === 'stallion');
    if (stallion === undefined) throw new Error('No herd in the room');
    const home = stallion.position.clone(), start = home.clone().add(new Vector3(16, 0, -12)), end = home.clone().add(new Vector3(-12, 0, 9));
    for (const { host } of worlds()) stand(host, start.x, start.z);
    for (let tick = 1; tick <= ticks; tick++) {
      // crouched in, then up and running through the herd, then a walk back out
      const out = tick > ticks * 0.6, to = out ? start : end, feet = leadPlayer(old.host).position, dx = to.x - feet.x, dz = to.z - feet.z, length = Math.hypot(dx, dz) || 1;
      const x = dx / length, z = dz / length, crouch = tick <= ticks * 0.3, sprint = !crouch && !out;
      const commands = [{ kind: 'player' as const, moveX: x, moveZ: z, yaw: 0, commandVersion: 1 as const, crouch, sprint, steer: { keyX: x, keyY: -z, stickX: 0, stickY: 0 } }];
      for (const world of worlds()) world.step(commands);
      const a = observe(old);
      expectSame(observe(law), a, `tick ${String(tick)}`);
      story.aware = Math.max(story.aware, a.memories.filter(row => Array.isArray(row) && typeof row[1] === 'object' && row[1] !== null && (row[1] as { awareness?: number }).awareness !== 0).length);
      if (tick % 120 === 0) expect(seen(law.host), `save at ${String(tick)}`).toBe(seen(old.host));
      if (stoodWorld !== undefined) {
        expectSame({ ...observe(stoodWorld), said: [] }, { ...a, said: [] }, `stood ${String(tick)}`);
        if (tick - savedAt >= stood) { stoodWorld.dispose(); stoodWorld = undefined; }
      }
      if (tick === savedAt) {
        const source = across ? old : law;
        stoodWorld = await nalati(lent, save(source.host), folders.law);
        expect(seen(stoodWorld.host), 'stood as saved').toBe(seen(source.host));
      }
    }
    story.ticks = ticks;
    return story;
  } finally { stoodWorld?.dispose(); law.dispose(); old.dispose(); }
}
