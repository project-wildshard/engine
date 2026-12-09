// @vitest-environment happy-dom
// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is shipped bytes.
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { Scope } from '../src/shared/engine/app/scope';
import { createSimHost } from '../src/server/engine/sim';
import { installRoomRespawn } from '../src/server/game/roomRespawn';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import { UNSTUCK_ACT } from '../src/shared/engine/net/acts';
import { netInteractCommands } from '../src/shared/host/standalone/netInput';
import { setDev } from '../src/client/engine/core/devMode';
import { buildDebugMenu } from '../src/client/engine/ui/DebugMenu';
import { DEBUG_ROWS } from '../src/client/engine/ui/debugOptions';
import { installUnstuck } from '../src/client/engine/ui/unstuck';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// Jake, 2026-11-12 (after "glitched into the pond cant use shift to surface"): "Need a button in <dev> to unstuck in settings,
// unstuck will respawn me like the death behavior but gets me unstuck". The DEV tab's Unstuck row, the page that answers it, and
// the server that places the player on a world.

let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });
const owners: Scope[] = [];
afterEach(() => { for (const scope of owners.splice(0)) scope.dispose(); setDev(false); document.body.replaceChildren(); });

/** Tap the DEV tab's Unstuck button, as a finger does, and let its run settle. */
async function tapUnstuck(): Promise<void> {
  const scope = new Scope('unstuck.menu'); owners.push(scope);
  const card = document.createElement('div'); document.body.append(card);
  const row = buildDebugMenu(card, { scope, purpose: 'developer' }).row('unstuck');
  const button = row?.querySelector<HTMLButtonElement>('.ws-dbg-action');
  if (button === undefined || button === null) throw new Error('No Unstuck button in the DEV tab');
  expect(button.textContent).toBe('Unstuck');
  button.dispatchEvent(new PointerEvent('pointerup', { button: 0, bubbles: true }));
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

test('the DEV tab has an Unstuck button among its developer tools', () => {
  const row = DEBUG_ROWS.find(r => r.id === 'unstuck');
  expect(row).toMatchObject({ purpose: 'developer', group: 'tools', reload: false, action: { text: 'Unstuck' } });
});

test('pressing Unstuck on a local page closes the menu and puts the player where a death would, with no death', async () => {
  setDev(true);
  const scope = new Scope('unstuck.page'); owners.push(scope);
  const calls: string[] = [], feet = { x: 25, y: -1.9, z: 20 }, spawn = { x: 0, y: 1, z: -9 };
  installUnstuck(scope, { busy: () => false, online: () => false, send: () => { calls.push('send'); }, close: () => { calls.push('close'); },
    place: () => { Object.assign(feet, spawn); calls.push('place'); } });
  await tapUnstuck();
  expect(calls).toEqual(['close', 'place']);
  expect(feet).toEqual(spawn);
});

test('on a world the page asks the server, and nothing runs under a death\'s fade or with Developer off', async () => {
  const scope = new Scope('unstuck.world'); owners.push(scope);
  const calls: string[] = [];
  let busy = false;
  installUnstuck(scope, { busy: () => busy, online: () => true, send: () => { calls.push('send'); }, close: () => { calls.push('close'); },
    place: () => { calls.push('place'); } });
  await tapUnstuck(); // Developer off: the row does nothing
  expect(calls).toEqual([]);
  setDev(true);
  await tapUnstuck();
  expect(calls).toEqual(['close', 'send']);
  busy = true; calls.length = 0;
  await tapUnstuck();
  expect(calls).toEqual([]);
});

test('the server answers an Unstuck: the spawn a fall would give, with no fall, no refill, and not twice in 10 s', () => {
  const host = createSimHost(SIM_LEVEL, { rapier }); installRoomRespawn(host, []); host.respawn.served = true;
  expect(host.respawn.settle).toBeNull(); // no posts: every teleport stays where it was put
  const lead = [...host.players.values()][0];
  if (lead === undefined) throw new Error('No lead');
  host.step();
  lead.health.attributes.health -= 10; // hurt first: an Unstuck heals nothing
  const health = lead.health.attributes.health, respawned: string[] = [], { at } = host.level.player;
  host.events.on('player.respawned', ({ player }) => { if (player !== undefined) respawned.push(player); }, host.scope);
  const unstuck = (): void => { expect(netInteractCommands(actRoutes(host), [{ kind: 'interact', seq: 1, id: UNSTUCK_ACT }], lead.id)).toEqual([]); };
  lead.resetPose({ x: 12, y: lead.position.y - 3, z: 12 }, 0); // stuck somewhere under the ground
  unstuck();
  expect(lead.position.distanceTo(at)).toBeLessThan(1e-6);
  host.step(); // the host's events reach their listeners on its step
  expect(respawned).toEqual([]); // a death's respawn refills ammunition: an Unstuck does not
  expect(host.respawn.falls(lead.id)).toBe(0);
  expect(lead.health.attributes.health).toBe(health);
  expect(actRoutes(host).refused).toBe(0);
  // no escape hatch: a second one inside 10 s leaves the player where they are
  lead.resetPose({ x: 12, y: lead.position.y, z: 12 }, 0);
  unstuck();
  expect(lead.position.x).toBe(12);
  for (let tick = 0; tick < 600; tick++) host.step();
  unstuck();
  expect(Math.hypot(lead.position.x - at.x, lead.position.z - at.z)).toBeLessThan(1e-6);
  host.dispose();
});

test('HOST-AUDIT HA29: with posts, a first Unstuck finds open ground near, a second soon after goes to the checkpoint', () => {
  const host = createSimHost(SIM_LEVEL, { rapier }); installRoomRespawn(host, [], {}); host.respawn.served = true;
  const lead = [...host.players.values()][0];
  if (lead === undefined) throw new Error('No lead');
  host.step();
  const { at } = host.level.player, ground = lead.position.y;
  const unstuck = (): void => { expect(netInteractCommands(actRoutes(host), [{ kind: 'interact', seq: 1, id: UNSTUCK_ACT }], lead.id)).toEqual([]); };
  // a fight's retry settles through the same book: a point sunk in the ground comes up onto it
  expect(host.respawn.settle?.(lead.id, { x: 12, y: ground - 1.5, z: 12 }).y).toBeGreaterThan(ground - 1.5);
  lead.resetPose({ x: 12, y: ground - 1.5, z: 12 }, 0); // half sunk into the ground
  unstuck();
  expect(Math.hypot(lead.position.x - 12, lead.position.z - 12)).toBeLessThan(10); // near where they were
  expect(Math.hypot(lead.position.x - at.x, lead.position.z - at.z)).toBeGreaterThan(1);
  expect(lead.position.y).toBeGreaterThan(ground - 1.5);
  unstuck(); // pressed again soon after: the checkpoint (here the spawn), settled
  expect(Math.hypot(lead.position.x - at.x, lead.position.z - at.z)).toBeLessThan(1e-6);
  for (let tick = 0; tick < 600; tick++) host.step();
  lead.resetPose({ x: 12, y: ground - 1.5, z: 12 }, 0);
  unstuck(); // a while later the first press is near again
  expect(Math.hypot(lead.position.x - at.x, lead.position.z - at.z)).toBeGreaterThan(1);
  host.dispose();
});

test('HOST-AUDIT HA29: a respawn whose capsule meets nothing solid stands where it is placed, as the old placement stood it', () => {
  const host = createSimHost(SIM_LEVEL, { rapier }); installRoomRespawn(host, [], {}); host.respawn.served = true;
  const lead = [...host.players.values()][0];
  if (lead === undefined) throw new Error('No lead');
  host.step();
  // no floor a ray reads under its rim (here: in the air), yet nothing fills the capsule: the point itself, never 0.75 m off
  const air = { x: 4, y: lead.position.y + 3, z: 4 };
  expect(host.respawn.settle?.(lead.id, air)).toEqual(air);
  host.dispose();
});
