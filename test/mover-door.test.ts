// oxlint-disable-next-line import/no-nodejs-modules -- Runs the shipped physics.
import { readFileSync } from 'node:fs';
import { lowerMoverMotion } from '@wildshard/format/moverMotion';
import { parseMovers, type MoverData } from '@wildshard/format/movers';
import { expect, test } from 'vitest';
import { createSimHost, type SimHost } from '../src/server/engine/sim';
import { restoreSimHost } from '../src/server/engine/sim/restore';
import { MoverScriptDriver, type MoverRuntime } from '../src/server/game/movers/mover';
import { doorSwingYaw } from '../src/shared/engine/sim/moverMotion';
import { snapshotSimHost } from '../src/shared/engine/sim/snapshot';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import { questBooks } from '../src/shared/engine/quest/players';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { tagCollider, tagOf } from '../src/shared/engine/physics/surface';
import { buildingDoorYaw } from '../src/shared/game/shardfile/buildingDoor';
import { emptyShardfile } from '../src/shared/host/author';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA12 (W4 cabin doors): the winch's door mode. A press turns its world flag and the leaf swings after it, eased,
// both ways; its boxes stand off while it swings and until its hinge is clear; a gated door's press and bar are each player's
// own (J106); and its side is the flag, so a world saved with its doors as flags comes back with them as they were.
const FLAG = 'door:cabin-door', KEY = 'quest:mill-key', BOT = 'actor.bot';
const door = { kind: 'winch', mode: 'door', seconds: 0.5, angle: 1.5, rearm: 1.4, flag: FLAG } as const;
const bar = { x: 2.5, z: 0, hw: 0.1, hd: 0.6, yTop: 2, yBottom: 0 };
const at = { x: 2, y: 0, z: 0 }, euler = { x: 0, y: 0.3, z: 0 };
const level = { ...SIM_LEVEL, entities: [] };
function doorRow(gated = false): MoverData[number] {
  const trigger = gated ? { kind: 'interact', permission: 0, when: { all: [KEY] } } as const : { kind: 'interact', permission: 0 } as const;
  const driver = gated ? { ...door, bar } : door, lowered = lowerMoverMotion({ trigger, driver }, { at, euler });
  const [row] = parseMovers([{ id: 'cabin-door', entity: 9, module: lowered.module, execution: 'native', kind: 'platform', at, euler, enabled: true,
    boxes: [{ x: 0.475, y: 1.05, z: 0, hx: 0.475, hy: 1.05, hz: 0.06, rot: { x: 0, y: 0, z: 0, w: 1 } }], trigger, driver, input: lowered.input }]);
  if (row === undefined) throw new Error('Missing door'); return row;
}
function install(host: SimHost, options: { gated?: boolean; restoring?: boolean; joined?: boolean } = {}): MoverRuntime {
  const source = emptyShardfile({ slug: 'door-test', name: 'Door', author: 'Test', revision: 1, seed: 3 });
  return new MoverScriptDriver([doorRow(options.gated)], host).install(host, { content: source, assets: new Map(),
    rules: { fields: {}, archetypes: [], events: [], maxEntities: 32 } },
  { id: 'movers.doors', drive: true, restoreFlags: new Set(host.flags.all), ...(options.restoring === true ? { restoring: true } : {}), ...(options.joined === true ? { joined: true } : {}) });
}
/** The bar a gated door lifts per player: a baked box, as the collision bake stands it. */
function bakeBar(host: SimHost): void {
  const R = host.physics.R, c = host.physics.world.createCollider(R.ColliderDesc.cuboid(bar.hw, (bar.yTop - bar.yBottom) / 2, bar.hd).setTranslation(bar.x, (bar.yTop + bar.yBottom) / 2, bar.z));
  tagCollider(c, 'wood', { id: 'piece:cabin-door-bar' });
}
/** A zone's bake may keep the door's old leaf, stood off, in the very box of its bar (the mill's leaf and bar are one shape). */
function bakeLeafTwin(host: SimHost): void {
  const R = host.physics.R, c = host.physics.world.createCollider(R.ColliderDesc.cuboid(bar.hw, (bar.yTop - bar.yBottom) / 2, bar.hd).setTranslation(bar.x, (bar.yTop + bar.yBottom) / 2, bar.z));
  tagCollider(c, 'wood', { id: 'piece:cabin-door' }); c.setEnabled(false);
}
/** The old leaf a bake stood before the door was a mover. */
function bakeLeaf(host: SimHost): void {
  const R = host.physics.R, c = host.physics.world.createCollider(R.ColliderDesc.cuboid(0.475, 1.05, 0.06).setTranslation(at.x + 0.475, 1.05, at.z));
  tagCollider(c, 'wood', { id: 'piece:cabin-door' });
}
const press = (host: SimHost, player = 'actor.player'): void => { const claim = actRoutes(host).claims.get('cabin-door'); if (claim === undefined) throw new Error('Unclaimed door'); claim(player); };
const steps = (host: SimHost, n: number): void => { for (let i = 0; i < n; i++) host.step(); };
const rapier = async (): Promise<Parameters<typeof createSimHost>[1]['rapier']> => loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
const leafOn = (host: SimHost): boolean => {
  let on: boolean | undefined;
  host.physics.world.forEachCollider(collider => { if (tagOf(collider)?.owner === 'cabin-door') on = collider.isEnabled(); });
  if (on === undefined) throw new Error('No door leaf'); return on;
};

test('HA12: a press turns the flag and the leaf swings after it, eased, both ways, by the page\'s own law', async () => {
  const host = createSimHost(level, { rapier: await rapier() }), motion = install(host);
  try {
    expect(buildingDoorYaw(0.3, 1.5)).toBe(doorSwingYaw(0.3, 1.5));
    steps(host, 2);
    expect(motion.pose('cabin-door').euler.y).toBeCloseTo(0.3, 9);
    press(host);
    expect(host.flags.has(FLAG)).toBe(true);
    steps(host, 6); // 6 / 60 s of a 0.5 s swing: t = 0.2, eased 2t^2
    expect(motion.pose('cabin-door').euler.y).toBeCloseTo(0.3 - 2 * 0.2 * 0.2 * 1.5, 6);
    expect(leafOn(host)).toBe(false); // off while it swings
    steps(host, 30);
    expect(motion.pose('cabin-door').euler.y).toBeCloseTo(0.3 - 1.5, 9);
    expect(leafOn(host)).toBe(true); // the hinge is clear (the player stands 2 m off, the radius is 1.4 m)
    press(host);
    expect(host.flags.has(FLAG)).toBe(false);
    steps(host, 15); // halfway back
    expect(motion.pose('cabin-door').euler.y).toBeCloseTo(0.3 - 0.5 * 1.5, 6);
    steps(host, 20);
    expect(motion.pose('cabin-door').euler.y).toBeCloseTo(0.3, 9);
  } finally { host.dispose(); }
});

test('HA12: a still leaf stays off while a player stands within its rearm radius, and a far press does nothing', async () => {
  const host = createSimHost(level, { rapier: await rapier() }), motion = install(host), player = host.players.get('actor.player');
  if (player === undefined) throw new Error('Missing player');
  try {
    press(host); steps(host, 3);
    player.position.set(at.x, 0, at.z + 1); player.motor.resetAt(player.position);
    steps(host, 40);
    expect(motion.pose('cabin-door').euler.y).toBeCloseTo(0.3 - 1.5, 9);
    expect(leafOn(host)).toBe(false);
    player.position.set(at.x + 6, 0, at.z); player.motor.resetAt(player.position);
    steps(host, 2);
    expect(leafOn(host)).toBe(true);
    press(host); // 6 m from the hinge: past its reach
    expect(host.flags.has(FLAG)).toBe(true);
  } finally { host.dispose(); }
});

test('HA12: a gated door opens for the player whose books pass, and its bar stands for the one whose books fail (J106)', async () => {
  const host = createSimHost(level, { rapier: await rapier() });
  bakeLeafTwin(host); bakeBar(host);
  host.addPlayer(BOT, { x: 1, y: 0, z: 2 });
  const motion = install(host, { gated: true }), books = questBooks(host);
  try {
    steps(host, 2);
    press(host, BOT);
    expect(host.flags.has(FLAG)).toBe(false); // the bot's books lack the key
    books.of('actor.player').flags.set(KEY);
    press(host, 'actor.player');
    expect(host.flags.has(FLAG)).toBe(true); // the door is the world's, open for everyone to see
    steps(host, 40);
    expect(motion.pose('cabin-door').euler.y).toBeCloseTo(0.3 - 1.5, 9);
    let barHandle = -1, barOn = false;
    host.physics.world.forEachCollider(collider => {
      const owner = tagOf(collider)?.owner as { id?: string } | undefined;
      if (owner?.id === 'piece:cabin-door-bar') { barHandle = collider.handle; barOn = collider.isEnabled(); }
    });
    expect(barOn).toBe(true); // someone's books still bar it
    expect(host.players.get('actor.player')?.motor.phased.has(barHandle)).toBe(true);
    expect(host.players.get(BOT)?.motor.phased.has(barHandle)).toBe(false);
    books.of(BOT).flags.set(KEY);
    steps(host, 1);
    expect(host.players.get(BOT)?.motor.phased.has(barHandle)).toBe(true);
  } finally { host.dispose(); }
});

test('HA12: a fresh world whose door flag is up boots with the door open, not swinging, its baked leaf off', async () => {
  const host = createSimHost(level, { rapier: await rapier() });
  host.flags.set(FLAG); bakeLeaf(host);
  const motion = install(host);
  try {
    expect(motion.pose('cabin-door').euler.y).toBeCloseTo(0.3 - 1.5, 9);
    steps(host, 1);
    expect(motion.pose('cabin-door').euler.y).toBeCloseTo(0.3 - 1.5, 9);
    expect(leafOn(host)).toBe(true);
    let baked = 0;
    host.physics.world.forEachCollider(collider => { const owner = tagOf(collider)?.owner as { id?: string } | undefined; if (owner?.id === 'piece:cabin-door' && collider.isEnabled()) baked++; });
    expect(baked).toBe(0);
  } finally { host.dispose(); }
});

test('HA12: a world saved before its doors were movers restores with them open as its flags say, its old leaf off', async () => {
  const ports = { rapier: await rapier() }, old = createSimHost(level, ports);
  bakeLeaf(old); old.flags.set(FLAG);
  let resumed: MoverRuntime | undefined;
  steps(old, 3);
  const restored = restoreSimHost(level, ports, snapshotSimHost(old), fresh => { resumed = install(fresh, { restoring: true, joined: true }); });
  old.dispose();
  try {
    if (resumed === undefined) throw new Error('Not resumed');
    expect(resumed.pose('cabin-door').euler.y).toBeCloseTo(0.3 - 1.5, 9);
    let leaves = 0;
    restored.physics.world.forEachCollider(collider => { const owner = tagOf(collider)?.owner as { id?: string } | undefined; if (owner?.id === 'piece:cabin-door' && collider.isEnabled()) leaves++; });
    expect(leaves).toBe(0); // stood off, as a fresh world's bake stands it
    press(restored); steps(restored, 40);
    expect(resumed.pose('cabin-door').euler.y).toBeCloseTo(0.3, 9);
  } finally { restored.dispose(); }
});

test('HA12: a door\'s own save resumes mid-swing exactly where the world that never stopped is', async () => {
  const ports = { rapier: await rapier() }, a = createSimHost(level, ports), motion = install(a);
  let resumed: MoverRuntime | undefined;
  press(a); steps(a, 7);
  const b = restoreSimHost(level, ports, snapshotSimHost(a), fresh => { resumed = install(fresh, { restoring: true }); });
  try {
    if (resumed === undefined) throw new Error('Not resumed');
    for (let i = 0; i < 40; i++) {
      a.step(); b.step();
      expect(resumed.pose('cabin-door')).toEqual(motion.pose('cabin-door'));
    }
    expect(snapshotSimHost(b).flags).toEqual(snapshotSimHost(a).flags);
  } finally { a.dispose(); b.dispose(); }
});
