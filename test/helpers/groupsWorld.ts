// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { Vector3 } from 'three';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { shardRows } from '../../src/shared/engine/sim/shardRows';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { SimHost } from '@wildshard/engine/sim';
import { nativeGroupCollection } from '../../src/server/game/shardfile/groupRuntime';
import { lendGroupRunner, type GroupRowsLaw } from '../../src/server/game/shardfile/declaredGroupsStep';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { expectSame } from './sameWorld';

// HOST-AUDIT HA17 (lane ha17-6): Nalati's packs and herds in a room, stood by the `riding.groups` host's row and by the
// plan's group runner (a lent runner over the pinned product's rows, or the `mounts` on build's own `groups`), tick for
// tick. The player sneaks crouched at the plains stallion from downwind and back, so his herd hears, smells and sees them
// and moves; the wolves' pack keeps its den. Every body, the streams, the player, every word said and every herd's and
// pack's own continuation are compared each tick, the whole save every 120. Mid-walk the runner's world is saved and
// stood again, or the old world's own save is (`across`); it plays on alike for `stood` ticks. J295: one stood world a
// play, so a file stays well under CI's 60 s.
let rapier: Rapier | undefined;
async function nalati(lent: GroupRowsLaw | undefined, snapshot?: string, folder?: string): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const directory = folder ?? builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const unlend = lent === undefined ? () => undefined : lendGroupRunner(lent);
  try {
    return await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
  } finally { unlend(); }
}
const stand = (host: SimHost, x: number, z: number): void => { const player = leadPlayer(host), at = new Vector3(x, host.groundHeightAt(x, z) + .1, z); player.position.copy(at); player.motor.resetAt(at); };
/** A world's save, and as compared: a `mounts` on build's trail is the page's (`grass.trail`, ha17), the off build's the
 *  host row's (`nalati.trample`, the same state). */
const save = (host: SimHost): string => serializeSimSnapshot(snapshotSimHostBytes(host));
const seen = (host: SimHost): string => save(host).replaceAll('{"id":"nalati.trample"', '{"id":"grass.trail"');
/** What every world must hold alike after a tick: every body, the streams, the player, what was said, and each group's
 *  own continuation (its roles, clocks, flight and alert). */
function observe({ host }: NativeHeadlessResident) {
  const player = leadPlayer(host), groups = nativeGroupCollection(host, 'nalati.groups');
  return { tick: host.state.tick, bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]), rng: host.rng.snapshot(), feet: player.position.toArray(),
    health: player.health.snapshot(), said: shardRows(host).calls.splice(0).map(call => [call.name, [...call.args]]),
    herds: groups.herds.map(herd => herd.snapshot()), packs: groups.packs.map(pack => pack.snapshot()), firstRaid: groups.firstRaid };
}

/** The walk in every world, tick for tick; its story. `lent`: the runner lent to the pinned product (the old world stands
 *  the host row); or none, with `folders` naming an off build (the host row) and an on build (the plan's `groups`). */
export async function groupsWorld(lent: GroupRowsLaw | undefined, folders: { readonly old?: string; readonly runner?: string } = {},
  { ticks = 140, savedAt = 70, stood = 60, across = false }: { readonly ticks?: number; readonly savedAt?: number; readonly stood?: number; readonly across?: boolean } = {}) {
  const old = await nalati(undefined, undefined, folders.old), runner = await nalati(lent, undefined, folders.runner);
  let stoodWorld: NativeHeadlessResident | undefined;
  const story = { ticks: 0, moved: 0, said: 0, herds: 0, packs: 0, changed: 0 };
  try {
    const worlds = (): NativeHeadlessResident[] => [old, runner, ...(stoodWorld === undefined ? [] : [stoodWorld])];
    const member = [...old.host.entities.values()].find(body => body.kind === 'horse' && body.variant === 'stallion');
    if (member === undefined) throw new Error('No herd in the room');
    const home = member.position.clone(), start = home.clone().add(new Vector3(16, 0, -12)), end = home.clone().add(new Vector3(-12, 0, 9));
    const before = [...old.host.entities.values()].map(body => body.position.clone());
    for (const { host } of worlds()) stand(host, start.x, start.z);
    let last = JSON.stringify(nativeGroupCollection(old.host, 'nalati.groups').herds.map(herd => herd.snapshot()));
    for (let tick = 1; tick <= ticks; tick++) {
      const to = tick <= ticks / 2 ? end : start, feet = leadPlayer(old.host).position, dx = to.x - feet.x, dz = to.z - feet.z, length = Math.hypot(dx, dz) || 1;
      const x = dx / length, z = dz / length, commands = [{ kind: 'player' as const, moveX: x, moveZ: z, yaw: 0, commandVersion: 1 as const, crouch: true, steer: { keyX: x, keyY: -z, stickX: 0, stickY: 0 } }];
      for (const world of worlds()) world.step(commands);
      const a = observe(old), herds = JSON.stringify(a.herds);
      story.said += a.said.length; story.herds = a.herds.length; story.packs = a.packs.length;
      if (herds !== last) { story.changed++; last = herds; }
      expectSame(observe(runner), a, `tick ${String(tick)}`);
      if (tick % 120 === 0) expect(seen(runner.host), `save at ${String(tick)}`).toBe(seen(old.host));
      if (stoodWorld !== undefined) {
        expectSame({ ...observe(stoodWorld), said: [] }, { ...a, said: [] }, `stood ${String(tick)}`);
        if (tick - savedAt >= stood) { stoodWorld.dispose(); stoodWorld = undefined; }
      }
      if (tick === savedAt) {
        const source = across ? old : runner;
        stoodWorld = await nalati(lent, save(source.host), folders.runner);
        expect(seen(stoodWorld.host), 'stood as saved').toBe(seen(source.host));
      }
    }
    story.ticks = ticks;
    story.moved = [...old.host.entities.values()].filter((body, at) => before[at] !== undefined && body.position.distanceTo(before[at]) > 1).length;
    return story;
  } finally { stoodWorld?.dispose(); runner.dispose(); old.dispose(); }
}

/** A runner that stands the rows as written: the reference. */
export const sameRows: GroupRowsLaw = rows => rows;
/** A runner that draws the raid's delay after the lair herd's setup, not before it: the same rows, out of order. */
export const raidDelayLast: GroupRowsLaw = rows => {
  const value = rows as { readonly steps: readonly { readonly kind: string }[] };
  const delay = value.steps.filter(step => step.kind === 'delay'), rest = value.steps.filter(step => step.kind !== 'delay');
  if (delay.length !== 1) throw new Error('Nalati draws one raid delay');
  return { ...value, steps: [...rest, ...delay] };
};
