// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is a shipped binary.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { beforeAll, expect, test } from 'vitest';
import { createSimHost, type SimCommand, type SimHost } from '../src/server/engine/sim';
import type { PlayerSim } from '../src/server/engine/sim/playerSim';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { LEVEL, kingRoom } from './fixtures/king-brain-room';

// ONE-FORMAT OF24x: a fighter who leaves or dies while the Golden King locks his health in the coffin shield. Before, the
// King stayed at his shield checkpoint with his balbal wave inside and the door shut, so whoever came back was held at
// the dromos mouth. The real rows, moved onto the flat sim level as arena-room-native.test.ts does, on the room's brain
// encounter (HOST-AUDIT HA18, ship-146: the room's own fight is gone).
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

const still: SimCommand = { moveX: 0, moveZ: 0, yaw: 0 };
const tick = (host: SimHost, count = 1): void => { for (let i = 0; i < count; i++) host.step(new Map([...host.players.keys()].map(id => [id, still]))); };
function until(host: SimHost, done: () => boolean, limit = 2400): void {
  for (let i = 0; i < limit && !done(); i++) tick(host);
  expect(done()).toBe(true);
}
const roomHost = (host: SimHost): ReturnType<typeof kingRoom> => kingRoom(host);
const place = (player: PlayerSim, x: number, z: number): void => { player.position.set(x, 0, z); player.motor.resetAt(player.position); };

/** One fighter in the chamber, the King driven into his coffin shield (phase II at 60%), his wave out. */
function shielded(players: number) {
  const host = createSimHost(LEVEL, { rapier }), lead = [...host.players.values()][0];
  if (lead === undefined) throw new Error('No lead');
  const others = Array.from({ length: players - 1 }, (_, i) => host.addPlayer(`bot:${String(i)}`, { x: 0, y: 0, z: 40 }));
  const fight = roomHost(host);
  place(lead, 0, -3);
  until(host, () => fight.boss.state === 'fight');
  const body = fight.fight.body(); if (body === null) throw new Error('The King never rose');
  body.hp = body.maxHp * 0.55;
  until(host, () => fight.fight.script.shielded && fight.fight.adds().some(add => add.alive), 3600);
  expect(fight.seal.at(-1), 'the door shuts with the fight').toBe(true);
  return { host, lead, others, fight, body };
}

test('OF24x: a lone fighter who dies in the coffin shield can walk back in to the King', () => {
  const { host, lead, fight } = shielded(1);
  try {
    host.combat.hit({ source: 'env', sourceTags: ['creature.boar'], target: lead.health, amount: 100000, point: lead.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
    tick(host, 120);
    expect(fight.boss.state, 'the fight waits at the door again').toBe('armed');
    expect(fight.seal.at(-1), 'and the door stands open').toBe(false);
    place(lead, 0, -3);
    until(host, () => fight.boss.state === 'fight', 3600);
  } finally { host.dispose(); }
});

test('OF24x: a fighter who leaves the world in the coffin shield leaves the King to start over', () => {
  const { host, lead, others: [waiting], fight } = shielded(2);
  try {
    if (waiting === undefined) throw new Error('No second player');
    // A served world keeps the lead's seat where its player left it, parked (grid simulation's parkOwner): here, in the chamber.
    host.parked.add(lead.id);
    tick(host, 120);
    expect(fight.boss.state, 'the fight is forgotten').toBe('armed');
    expect(fight.boss.phase, 'from phase I').toBe(0);
    expect(fight.fight.adds().filter(add => add.alive && !add.hidden), 'with no wave left in the chamber').toHaveLength(0);
    expect(fight.seal.at(-1), 'and the door open').toBe(false);
    place(waiting, 0, -3);
    until(host, () => fight.boss.state === 'fight', 3600);
    expect(fight.fight.script.shielded, 'out of the shield').toBe(false);
  } finally { host.dispose(); }
});
