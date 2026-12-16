// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { Vector3 } from 'three';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { shardRows } from '../../src/shared/engine/sim/shardRows';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { SimHost } from '@wildshard/engine/sim';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import type { WildSenses } from '../../src/server/game/population/nativeManager';
import { groupHerdOf } from '../../src/server/game/shardfile/groupRuntime';
import { lendEnvironmentBrain, type EnvironmentProgram } from '../../src/server/game/population/environmentBrain';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { expectSame } from './sameWorld';

// HOST-AUDIT HA17 (lane ha17-5): Nalati's environment in a room, from its product, run by the `riding.environment`
// host's row and by its brain (a lent reference, or the on build's own AS law in its admission module), tick for tick.
// The player walks into a herd from downwind and back out through the grass it trampled, so the herd hears, smells and
// sees them over trampled and standing grass. Every body, the streams, the player and every word said are compared
// each tick (a stood world's words aside: a restore says its rows again), the whole save every 120. Mid-walk the brain's world is saved and stood again, or the old world's
// own save (a room saved before the switch, stood under the brain, `across`); it plays on alike for `stood` ticks.
// J295: one stood world a play, so a file stays well under CI's 60 s.
let rapier: Rapier | undefined;
async function nalati(lent: (() => EnvironmentProgram) | undefined, snapshot?: string, folder?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = folder ?? builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const unlend = lent === undefined ? () => undefined : lendEnvironmentBrain(lent);
  try {
    return await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
  } finally { unlend(); }
}
const stand = (host: SimHost, x: number, z: number): void => { const player = leadPlayer(host), at = new Vector3(x, host.groundHeightAt(x, z) + .1, z); player.position.copy(at); player.motor.resetAt(at); };
/** A world's save, and as compared (`seen`): the `mounts` on build's trail is the page's (`grass.trail`, ha17), the off build's the host row's
 *  (`nalati.trample`, the same state): the one id is read as the other, as the on build adopts it. */
const save = (host: SimHost): string => serializeSimSnapshot(snapshotSimHostBytes(host));
const seen = (host: SimHost): string => save(host).replaceAll('{"id":"nalati.trample"', '{"id":"grass.trail"');
/** The environment the stallion's herd senses through (the one the plan stood). */
const environmentOf = (host: SimHost, stallion: AnimalSim): WildSenses => {
  const herd = groupHerdOf(host, stallion) as unknown as { readonly groupPorts?: { environment(): WildSenses } } | null;
  if (herd?.groupPorts === undefined) throw new Error('No herd environment');
  return herd.groupPorts.environment();
};
/** What every world must hold alike after a tick: every body, the streams, the player and what was said, and what the
 *  stallion senses of the player through the environment (the grass at their feet and between, the wind). */
function observe({ host }: NativeHeadlessResident, stallionId: string) {
  const player = leadPlayer(host), feet = player.position, stallion = host.entities.get(stallionId);
  if (stallion === undefined) throw new Error('No stallion');
  const env = environmentOf(host, stallion), at = stallion.position;
  return { tick: host.state.tick, bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]), rng: host.rng.snapshot(), feet: feet.toArray(),
    health: player.health.snapshot(), said: shardRows(host).calls.splice(0).map(call => [call.name, [...call.args]]),
    senses: { grass: env.grassHeightAt(feet.x, feet.z), seen: env.visibility(at.x, at.z, feet, 1, host.clock.now), downwind: env.downwind(at.x, at.z, feet), wind: { ...env.wind } } };
}

/** The walk in every world, tick for tick; its story. `lent`: the brain lent to the pinned product (the old world runs
 *  its host row); or none, with `folders` naming an off build (the host row) and an on build (the brain's AS law). */
export async function environmentWorld(lent: (() => EnvironmentProgram) | undefined, folders: { readonly old?: string; readonly brain?: string } = {},
  { ticks = 180, savedAt = 80, stood = 100, across = false }: { readonly ticks?: number; readonly savedAt?: number; readonly stood?: number; readonly across?: boolean } = {}) {
  const old = await nalati(undefined, undefined, folders.old), brain = await nalati(lent, undefined, folders.brain);
  let stoodWorld: NativeHeadlessResident | undefined;
  const story = { ticks: 0, moved: 0, said: 0 };
  try {
    const worlds = (): NativeHeadlessResident[] => [old, brain, ...(stoodWorld === undefined ? [] : [stoodWorld])];
    // the herd's stallion (he alone smells a player downwind): the walk starts 20 m downwind of him
    const member = [...old.host.entities.values()].find(body => body.kind === 'horse' && body.variant === 'stallion');
    if (member === undefined) throw new Error('No herd in the room');
    const home = member.position.clone(), start = home.clone().add(new Vector3(-20 * -0.8, 0, -20 * 0.6)), end = home.clone().add(new Vector3(15 * -0.8, 0, 15 * 0.6));
    const before = [...old.host.entities.values()].map(body => body.position.clone());
    for (const { host } of worlds()) stand(host, start.x, start.z);
    for (let tick = 1; tick <= ticks; tick++) {
      // a crouched sneak at the herd from downwind, then back out along the same line (through the grass it trampled)
      const to = tick <= ticks / 2 ? end : start, feet = leadPlayer(old.host).position, dx = to.x - feet.x, dz = to.z - feet.z, length = Math.hypot(dx, dz) || 1;
      const x = dx / length, z = dz / length, commands = [{ kind: 'player' as const, moveX: x, moveZ: z, yaw: 0, commandVersion: 1 as const, crouch: true, steer: { keyX: x, keyY: -z, stickX: 0, stickY: 0 } }];
      for (const world of worlds()) world.step(commands);
      const a = observe(old, member.entityId);
      story.said += a.said.length;
      expectSame(observe(brain, member.entityId), a, `tick ${String(tick)}`);
      if (tick % 120 === 0) expect(seen(brain.host), `save at ${String(tick)}`).toBe(seen(old.host));
      if (stoodWorld !== undefined) {
        expectSame({ ...observe(stoodWorld, member.entityId), said: [] }, { ...a, said: [] }, `stood ${String(tick)}`);
        if (tick - savedAt >= stood) { stoodWorld.dispose(); stoodWorld = undefined; }
      }
      if (tick === savedAt) {
        // `across`: the old world's own save (a room saved before the switch) stands under the brain; else the brain's
        const source = across ? old : brain;
        stoodWorld = await nalati(lent, save(source.host), folders.brain);
        expect(seen(stoodWorld.host), 'stood as saved').toBe(seen(source.host));
      }
    }
    story.ticks = ticks;
    story.moved = [...old.host.entities.values()].filter((body, at) => before[at] !== undefined && body.position.distanceTo(before[at]) > 1).length;
    return story;
  } finally { stoodWorld?.dispose(); brain.dispose(); old.dispose(); }
}
