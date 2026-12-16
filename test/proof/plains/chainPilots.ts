// HOST-AUDIT HA19 (lane nal-quests): the plains chain's ridden legs for the quest chain driver (questChain.ts). The tame
// stands the player at the offering distance from the living stallion, away from its herd, and runs the engine's
// taming pilot (tamingPilot.ts, 'offer-first': offer until trusted, step in, mount on the prompt, lean on the gauge). The carry rides the bonded horse with
// plain reins into the carried prop's home at a gallop, which takes the goat, and on to its first goal. No trust, bond or
// round grant. The driver stops each leg on its flag, so the chapter's own after-checks (its host quest) never run.
import type { SimHost } from '../../../src/server/engine/sim';
import type { HeadlessCommand } from '../../../src/shared/host/tickProtocol';
import type { ChainPilots } from '../../../src/test/game/questChain';
import { mountedPlayerOf } from '../../../src/server/game/riding/native';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import { createNalatiTamingPilot } from './tamingPilot';
import { nativeTamingOf } from '../../../src/server/game/riding/nativeTaming';

/** The offering stand: inside the offer's 12 m, outside the herd's 10 m fear, kept within [NEAR, FAR] until the horse
 *  trusts the player (the pilot's 60), when the pilot steps in. */
const OFFER = 11, NEAR = 10.2, FAR = 11.8, TRUSTED = 60;
/** Chapter one's breaking lean gains: the gauge, its velocity. */
const LEAN = [8, 2] as const;
/** A goal's reach, and the home's (a gallop takes the goat within it). */
const GOAL = 2.5, HOME = 2.8;
/** The carry's run-up: the bonded horse stands this far behind the home (the driver stands a player at a leg's spot). */
const RUN_UP = 16;

function reins(host: SimHost, forward: number, turn: number, sprint: boolean, jump: boolean): HeadlessCommand {
  return { kind: 'player', moveX: 0, moveZ: 0, yaw: leadPlayer(host).yaw, commandVersion: 1, steer: { keyX: 0, keyY: 0, stickX: turn, stickY: forward }, sprint, ...jump ? { jump: true } : {} };
}
/** Reins toward (x, z) until within `radius`: turn to it, brake into a sharp turn, hop a stall. */
function* ride(host: SimHost, x: number, z: number, radius: number): Generator<readonly HeadlessCommand[]> {
  const mount = mountedPlayerOf(host);
  if (mount === undefined) throw new Error('The carry rides the bonded horse');
  for (let tick = 0; ; tick++) {
    const p = leadPlayer(host).position, dx = x - p.x, dz = z - p.z;
    if (Math.hypot(dx, dz) < radius) return;
    const target = Math.atan2(dx, dz), delta = Math.atan2(Math.sin(mount.body.heading - target), Math.cos(mount.body.heading - target));
    const brake = Math.abs(delta) > 0.7 && Math.abs(mount.body.speed) > 1.5;
    yield [reins(host, brake ? -0.3 : Math.abs(delta) > 0.7 ? 0 : 1, brake ? 0 : Math.max(-1, Math.min(1, delta * 2.5)), !brake, tick > 120 && tick % 60 === 0 && mount.body.speed < 1)];
  }
}

/** The plains pilots, for a carried prop at `home` with its first goal at `goal`. */
export function plainsChainPilots(carried: { readonly home: { readonly x: number; readonly z: number }; readonly goals: readonly { readonly x: number; readonly z: number }[] }): ChainPilots {
  return {
    tame: host => (function* tame(): Generator<readonly HeadlessCommand[]> {
      const horse = [...host.entities.values()].find(actor => actor.kind === 'horse' && actor.variant === 'stallion');
      if (horse === undefined) throw new Error('The tame needs the living stallion');
      const pilot = createNalatiTamingPilot('offer-first'), lead = leadPlayer(host), taming = nativeTamingOf(host);
      let breaking = false, balance = 0, velocity = 0, sampled = 0;
      for (;;) {
        // while it is wild and untrusting, stand at the offering distance on the side away from its herd
        const d = Math.hypot(lead.position.x - horse.position.x, lead.position.z - horse.position.z);
        if (taming?.phase === 'wild' && (taming.view.trust ?? 0) < TRUSTED && (d < NEAR || d > FAR)) {
          const herd = [...host.entities.values()].filter(actor => actor.kind === 'horse' && actor !== horse && actor.alive);
          const cx = herd.reduce((sum, actor) => sum + actor.position.x, 0) / (herd.length || 1), cz = herd.reduce((sum, actor) => sum + actor.position.z, 0) / (herd.length || 1);
          const ax = herd.length === 0 ? 1 : horse.position.x - cx, az = herd.length === 0 ? 0 : horse.position.z - cz, len = Math.hypot(ax, az) || 1;
          const x = horse.position.x + ax / len * OFFER, z = horse.position.z + az / len * OFFER;
          lead.resetPose({ x, y: host.groundHeightAt(x, z) + 0.05, z }, 0);
        }
        const commands = pilot(host, horse.entityId);
        if (taming?.phase === 'breaking') {
          // chapter one's lean (chapterOne.ts bondInputs): the gauge and its observed velocity, harder than the pilot's own
          if (!breaking) { breaking = true; balance = taming.view.balance; velocity = 0; sampled = host.state.tick; }
          if (taming.view.balance !== balance) { velocity = (taming.view.balance - balance) / ((host.state.tick - sampled) / 60); balance = taming.view.balance; sampled = host.state.tick; }
          const lean = Math.max(-1, Math.min(1, balance * LEAN[0] + velocity * LEAN[1]));
          for (const [index, command] of commands.entries()) if (command.kind === 'script' && command.actorId === 'nalati.taming.lean') commands[index] = { ...command, value: lean };
        } else breaking = false;
        yield commands;
      }
    })(),
    carry: host => (function* carry(): Generator<readonly HeadlessCommand[]> {
      const goal = carried.goals[0];
      if (goal === undefined) throw new Error('The carried prop has no goal');
      // stand the bonded horse at a run-up behind the home, on the far side from the goal, facing it
      const mount = mountedPlayerOf(host), dx = goal.x - carried.home.x, dz = goal.z - carried.home.z, len = Math.hypot(dx, dz) || 1;
      if (mount === undefined) throw new Error('The carry rides the bonded horse');
      mount.teleport(carried.home.x - dx / len * RUN_UP, carried.home.z - dz / len * RUN_UP, Math.atan2(dx, dz));
      yield* ride(host, carried.home.x, carried.home.z, HOME);
      yield* ride(host, goal.x, goal.z, GOAL);
      for (;;) yield [reins(host, 1, 0, true, false)];
    })(),
  };
}
