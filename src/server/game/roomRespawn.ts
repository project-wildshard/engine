import { CLEAR_STAND, clearStand, floorBelow, openGroundNear } from '@wildshard/engine/physics/query';
import { GROUP } from '@wildshard/engine/physics/groups';
import { bindPlayerPlaces, type PlayerPlaces } from './playerPlaces';
import type { SimHost } from '@wildshard/engine/sim';
import type { PlayerSim } from '@wildshard/engine/sim/playerSim';
import type { PlaceArea } from '@wildshard/engine/quest/lastPlace';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { mountedPlayerOf } from './riding/native';

/** Ticks between two reads of the feet: the page reads them four times a second. */
const OBSERVE_TICKS = 15;
/** Ticks between two Unstucks a player may take: 10 s at the 60 Hz tick. */
const UNSTUCK_TICKS = 600;
/** HOST-AUDIT HA29 (G26): a second Unstuck within this many ticks of the first (8 s) goes to the checkpoint. */
const SECOND_PRESS_TICKS = 480;

/** HA29 (G26): a shard that declares `world/waypoints` takes the generic placement: every respawn settles on open ground,
 *  and Unstuck is two presses (the first to open ground near where the player is, a second soon after to their
 *  checkpoint). `skip` refuses a place no player is put in. A shard with no posts keeps the old placement. */
export interface RoomPlacement {
  readonly skip?: (x: number, y: number, z: number) => boolean;
  /** The players' posts reached and saved places (playerPlaces.ts), watched on the book's observe ticks. */
  readonly places?: PlayerPlaces;
}

/** Where a capsule settles at a place: clear standing there, else the place itself when nothing solid fills its capsule
 *  (a respawn is placed as the old placement placed it: a spawn on ground no floor ray reads was moved 0.75 m, which
 *  changed a boss fight a repaired product played, HOST-AUDIT), else the nearest open ground, else the place itself. */
export function settledStand(host: SimHost, player: PlayerSim, at: { x: number; y: number; z: number }, placement: RoomPlacement): { x: number; y: number; z: number } {
  const dimensions = player.motor.opts, y = clearStand(host.physics, at.x, at.z, at.y, dimensions, player.motor.collider);
  if (y !== undefined && placement.skip?.(at.x, y, at.z) !== true) return { x: at.x, y, z: at.z };
  if (placement.skip?.(at.x, at.y, at.z) !== true && capsuleClear(host, at, dimensions, player.motor.collider)) return { ...at };
  return openGroundNear(host.physics, at, dimensions, placement.skip, player.motor.collider) ?? at;
}

/** Whether an upright capsule standing at `at` meets no solid world collider and stands on no ground above its feet (a
 *  heightfield answers no shape test from below, so a point sunk in the ground is read by its floor ray). */
function capsuleClear(host: SimHost, at: { x: number; y: number; z: number }, dimensions: { readonly radius: number; readonly height: number }, exclude: PlayerSim['motor']['collider']): boolean {
  const over = floorBelow(host.physics, at.x, at.z, at.y + dimensions.height, dimensions.height, exclude ?? undefined);
  if (over !== undefined && over > at.y + CLEAR_STAND.skin) return false;
  const { R } = host.physics, shape = new R.Capsule(Math.max(0.01, dimensions.height / 2 - dimensions.radius), dimensions.radius);
  const centre = { x: at.x, y: at.y + dimensions.height / 2 + 0.03, z: at.z }, rotation = { x: 0, y: 0, z: 0, w: 1 };
  let clear = true;
  host.physics.world.forEachCollider(collider => {
    if (!clear || !collider.isEnabled() || collider.isSensor() || collider.handle === exclude?.handle || ((collider.collisionGroups() >>> 16) & GROUP.WORLD) === 0) return;
    if (collider.intersectsShape(shape, centre, rotation)) clear = false;
  });
  return clear;
}

/** The page's footing test: on foot on the ground, clear of the water. A headless shard's ground may be a height query, so the motor says. */
function feetOf(host: SimHost, player: PlayerSim): { x: number; y: number; z: number; grounded: boolean } {
  const { x, y, z } = player.position, floor = floorBelow(host.physics, x, z, y + 0.6, 1.2, player.motor.collider) ?? y, water = host.water?.surfaceAt(x, z) ?? null;
  return { x, y: floor, z, grounded: Math.abs(floor - y) < 0.3 && player.fall.grounded && player.mode === 'foot' && floor > (water ?? -Infinity) + 0.3 };
}

/**
 * J107 on the server: a fallen player goes back to their own last place, else the shard's spawn, alone, with everything they
 * earned kept. Nobody else moves and the world does not reset. A death a boss fight answered for is that fight's to place
 * (`BossContenders.fell`); this only starts its fade. A lone player outside a net room is left to its caller, as it always was.
 */
export function installRoomRespawn(host: SimHost, places: readonly PlaceArea[], placement?: RoomPlacement): void {
  const book = host.respawn, serves = (): boolean => host.players.size > 1 || book.served, posts = placement?.places;
  book.places = places;
  if (posts !== undefined) bindPlayerPlaces(host, posts);
  if (placement !== undefined) book.settle = (id, at) => { const player = host.players.get(id); return player === undefined ? { ...at } : settledStand(host, player, at, placement); };
  host.onStep('room.respawn', () => {
    if (!serves()) return;
    for (const player of host.players.values()) book.rebind(player.id, player.health);
    if (host.state.tick % OBSERVE_TICKS !== 0) return;
    book.keep(host.players);
    posts?.keep(host.players);
    for (const player of host.players.values()) if (player.hasMotor && !player.borrowed && !host.parked.has(player.id) && !book.fading(player.id)) {
      const feet = feetOf(host, player);
      book.observe(player.id, feet);
      posts?.observe(player.id, feet.x, feet.z);
    }
  });
  /** Where a fall puts a player: their own last place, else the shard's spawn, off any mount. */
  const place = (player: PlayerSim): void => {
    const stand = book.stand(player.id), { at, yaw } = host.level.player;
    mountedPlayerOf(host, player.id)?.dismount();
    const to = stand ?? at;
    player.resetPose(placement === undefined ? to : settledStand(host, player, to, placement), stand?.yaw ?? yaw);
  };
  host.events.on('player.died', ({ actor, checkpoint }) => {
    const player = host.players.get(actor.id);
    if (player === undefined || !serves() || player.borrowed || !player.hasMotor) return;
    book.fell(player.id, player.health);
    if (checkpoint) return;
    place(player);
    host.events.emit('player.respawned', { at: player.position.clone(), checkpoint: false, player: player.id });
  }, host.scope);
  // Jake, 2026-11-12: "Need a button in <dev> to unstuck in settings, unstuck will respawn me like the death behavior but gets
  // me unstuck". The page's Unstuck (UNSTUCK_ACT) lands here: the fall's place, with no fall counted, no fade, health as it
  // stands and no `player.respawned` (that refills ammunition). Any client can send it, so it is no escape hatch: never while
  // something leads the player (a boss's intro, a traversal, a fall's fade), and at most once per UNSTUCK_TICKS.
  const lastUnstuck = new Map<string, number>(), firstPress = new Map<string, number>();
  actRoutes(host).unstuck = id => {
    const player = host.players.get(id), tick = host.state.tick, last = lastUnstuck.get(id);
    if (player === undefined || host.disposed || host.embedded || player.borrowed || !player.hasMotor || host.parked.has(id) || player.led) return;
    // HA29 (G26): the first press finds open ground near where the player stands; a second soon after takes them to
    // their checkpoint. Refused on a ride (`led`, above) as before.
    if (placement !== undefined) {
      const first = firstPress.get(id);
      if (first === undefined || tick - first > SECOND_PRESS_TICKS) {
        const near = openGroundNear(host.physics, player.position, player.motor.opts, placement.skip, player.motor.collider);
        firstPress.set(id, tick);
        if (near !== undefined) { mountedPlayerOf(host, player.id)?.dismount(); player.resetPose(near, player.yaw); return; }
      }
      firstPress.delete(id);
    }
    if (last !== undefined && tick - last < UNSTUCK_TICKS) return;
    lastUnstuck.set(id, tick);
    place(player);
  };
  // QA 11-13 (Jake: "It needs a button, a Respawn now button"): the death card's button. The fall already placed the player;
  // this only ends their own fade early, so their commands move them again. It moves nobody and gives no cover: the fade is
  // the fallen player's only shield, and they are the only one who can end it.
  actRoutes(host).respawnNow = id => { if (host.players.has(id)) book.skipFade(id); };
}
