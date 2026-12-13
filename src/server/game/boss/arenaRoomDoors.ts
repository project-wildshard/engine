/** The arena room's doors (P1-E3.4, J107, J112): each player's own portal from the surface, decided by the row's admitted
 *  program, and the page's floor law for a player inside. A room's brain encounter (`installBrainEncounter`'s `doors`)
 *  steps them first in the fight's brain step, before the seal. Nothing here draws. */
import * as v from 'valibot';
import type { SimHost } from '@wildshard/engine/sim';
import { seatCadenceStart } from '@wildshard/engine/script/scriptStagger';
import type { PlayerSim } from '@wildshard/engine/sim/playerSim';
import { ArenaPortalLaw, type ArenaPortalEntrance } from '../../../shared/game/boss/arenaPortal';
import { ArenaRoomGround } from '../../../shared/game/boss/arenaGround';
import type { ArenaRoomPortalRows } from '../../../shared/game/boss/arenaRoomRows';

/** The portal's rows and the admitted program that decides it. */
export interface ArenaRoomDoorRows {
  readonly rows: Pick<ArenaRoomPortalRows, 'signal' | 'end' | 'spawn' | 'exitOffset' | 'slow' | 'floor'> & { readonly fade: Pick<ArenaRoomPortalRows['fade'], 'hold'> };
  readonly program: ConstructorParameters<typeof ArenaPortalLaw>[0];
  readonly entrance: ArenaPortalEntrance;
}

/** What the doors read of the room: its walkable heights, its volume and the sand under a player. */
interface ArenaDoorGround {
  readonly floorAt: (x: number, z: number) => number | undefined;
  readonly inVolume: (p: PlayerSim['position']) => boolean;
  readonly inChamber: (p: PlayerSim['position']) => boolean;
  /** The sand at a chamber-local point. */
  readonly sandAt: (lx: number, lz: number) => number;
}
const finite = v.pipe(v.number(), v.finite());
const Door = v.strictObject({ inside: v.boolean(), elapsed: finite, fade: finite, pending: v.nullable(v.picklist(['enter', 'exit'])) });
const DoorsSaved = v.array(v.tuple([v.string(), Door]));
/** The doors' continuation: each player's portal law. */
export type ArenaDoorsSnapshot = [string, ReturnType<ArenaPortalLaw['snapshot']>][];
/** Check a saved doors continuation whole. */
function parseArenaDoors(input: unknown): ArenaDoorsSnapshot { return v.parse(DoorsSaved, input); }

/** A room's doors: one portal law per player, made on their first step, forgotten when they leave the world. */
export interface ArenaRoomDoors {
  /** One step: every player through their door (none without a portal), then those who left are forgotten. */
  readonly advance: (dt: number) => void;
  readonly inside: (id: string) => boolean;
  readonly snapshot: () => ArenaDoorsSnapshot;
  readonly restore: (saved: ArenaDoorsSnapshot) => void;
}

function arenaRoomDoors(host: SimHost, step: string, portal: ArenaRoomDoorRows | undefined, origin: { readonly x: number; readonly y: number; readonly z: number },
  ground: ArenaDoorGround, engaged: () => boolean, returned?: (player: PlayerSim) => void): ArenaRoomDoors {
  const doors = new Map<string, ArenaPortalLaw>(), at = origin;
  const put = (player: PlayerSim, x: number, y: number, z: number, yaw: number): void => { player.position.set(x, y, z); player.motor.resetAt(player.position); player.yaw = yaw; returned?.(player); };
  /** H21: a new door's seats take turns over the six steps of its 10 Hz projection */
  const staggered = (law: ArenaPortalLaw, player: PlayerSim): ArenaPortalLaw => { law.restore({ ...law.snapshot(), elapsed: seatCadenceStart(`${step}.door:${player.id}`, host.state.tick) }); return law; };
  const through = (player: PlayerSim, door: ArenaRoomDoorRows, dt: number): void => {
    const law = doors.get(player.id) ?? staggered(new ArenaPortalLaw(door.program, door.rows, door.entrance), player), p = player.position; doors.set(player.id, law);
    const decided = law.step(dt, () => ({ px: p.x, py: p.y, pz: p.z, floor: ground.floorAt(p.x, p.z), volume: ground.inVolume(p), engaged: engaged(),
      sand: ground.inChamber(p) ? ground.sandAt(p.x - at.x, p.z - at.z) : 0, originY: at.y, originZ: at.z }));
    const out = (): void => { const { x, y, z, facing } = door.entrance, back = door.rows.exitOffset; put(player, x - Math.sin(facing) * back, y, z - Math.cos(facing) * back, facing); law.inside = false; player.moveScale = 1; };
    if (decided.kind === 'faded') {
      if (decided.pending === 'enter') { const { spawn } = door.rows; put(player, at.x + spawn.x, at.y, at.z + spawn.z, spawn.yaw); law.inside = true; } else if (decided.pending === 'exit') out();
    } else if (decided.kind === 'decided') {
      if (!law.inside) { if (decided.enter) law.begin('enter', door.rows.fade.hold); return; }
      if (decided.exit === 2) { law.begin('exit', door.rows.fade.hold); return; }
      if (decided.exit !== 0) { law.inside = false; player.moveScale = 1; return; }
      player.moveScale = decided.slow ? door.rows.slow : 1;
    }
    if (!law.inside || decided.kind === 'fading') return;
    // The page's floor law (J112): a body a little under the floor stands back on it. Past the row's depth it's a fall, and the fall's owner has it.
    const floor = ground.floorAt(p.x, p.z), { tolerance, depth } = door.rows.floor;
    if (floor !== undefined && p.y < floor - tolerance && p.y > floor - depth) { p.y = floor; player.motor.resetAt(p); }
  };
  return {
    advance: dt => {
      if (portal !== undefined) for (const player of host.players.values()) through(player, portal, dt);
      // SC10 (J328): a long-lived world forgets the doors of those who left (one who comes back starts outside, as a fresh world's would)
      for (const id of doors.keys()) if (!host.players.has(id)) doors.delete(id);
    },
    inside: id => doors.get(id)?.inside === true,
    snapshot: () => [...doors].map(([id, law]) => [id, law.snapshot()]),
    restore: saved => {
      for (const [id, door] of saved) { if (portal !== undefined) { const law = new ArenaPortalLaw(portal.program, portal.rows, portal.entrance); law.restore(door); doors.set(id, law); } }
    },
  };
}

/** The room's doors over a brain encounter's floor (`installBrainEncounter`'s `doors`): the room's own ground for its
 *  volume and its dromos, its sand read from the encounter's floor at each step, so a player crosses as in the room. */
export function floorRoomDoors(host: SimHost, step: string, portal: ArenaRoomDoorRows | undefined, room: ConstructorParameters<typeof ArenaRoomGround>[0],
  heights: () => Float32Array, engaged: () => boolean, returned?: (player: PlayerSim) => void): ArenaRoomDoors & { readonly restoreSaved: (saved: unknown) => void } {
  const ground = new ArenaRoomGround(room), doors = arenaRoomDoors(host, step, portal, room.origin, ground, engaged, returned);
  return { ...doors, advance: dt => { ground.sand.set(heights()); doors.advance(dt); }, restoreSaved: saved => { doors.restore(parseArenaDoors(saved)); } };
}
