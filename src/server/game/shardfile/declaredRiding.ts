import * as v from 'valibot';
import { Vector3 } from 'three';
import { hostBags } from '../loot/ownedBooks';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost, SimPlayerDriver, SimPlayerMotionSample, SimRide, SimValue } from '@wildshard/engine/sim';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import type { PlayerSim } from '@wildshard/engine/sim/playerSim';
import { CharacterMotor } from '@wildshard/engine/physics/CharacterMotor';
import { tagOf } from '@wildshard/engine/physics/surface';
import { CHUNK_HALF } from '@wildshard/engine/core/config';
import { withOwner } from '@wildshard/engine/app/ownership';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { commandReins, MountedBody, mountedMotorOptions, mountGRAVITY, mountJUMP_V, REINS_STAND_TURN, RIDE_WORDS, type HorseSpeeds, type MountedRider, type MountedWorld, type ReinsFrameRow, type RoadXZ } from '../../../shared/game/riding/physics';
import { AnimalPoseLaw } from '@wildshard/engine/entities/animalPose';
import { parsePlaceTags } from '@wildshard/format/placeTags';
import { groupCharging, groupHerdOf } from './groupRuntime';
import { seatCadenceStart } from '@wildshard/engine/script/scriptStagger';
import { lendMountSeats, type MountSeat } from '../riding/mountSeat';

/** ONE-FORMAT CC40b1 (Q27, Q-S3, Q-C7): the one riding primitive on the declared path. Any spawned creature whose species
 * row carries `mount` (shard-format CC40a) takes a rider: a `ride` act's `mount` seats the player on the nearest one in
 * reach, the reins drive it at the row's gaits (walk, then gallop on sprint) on `MountedBody`, and `dismount` stands the
 * player beside it. No shard program decides anything: the rules are the row's. Saves carry each seat and its capsule. */
declare module '../../../client/engine/events/maps' {
  interface EventMap {
    /** HOST-AUDIT HA17: a ride ended for a mount whose row names a `release` hook: why (dismount, death, hit, fall, water,
     *  indoors) and the hook the zone listens for. */
    'mount.released': { player: string; mount: string; hook: string; cause: string };
  }
}

/** HOST-AUDIT HA17's ride fields of a species `mount` row (riders, turn, jump, stamina, taming, release, indoors). */
type MountRow = NonNullable<Shardfile['rows']['species'][number]['mount']>;
/** HOST-AUDIT HA17: what a `mount` row adds for the reins (shard-format `creature-mount-ride.ts`, 0.110): the stride a
 *  spur is scored against, the `world/tags` tag whose links are its roads, and the hit a charge that throws its rider
 *  deals. The engine's format pin may predate them; its rows then never carry them. */
interface MountReins {
  readonly stride?: { readonly trot: number; readonly gallop: number };
  readonly roads?: string;
  readonly thrown?: { readonly damage: number; readonly label: string };
  /** Metres to the mount's right a rider stands down (`thrown` when thrown); the left past the cell's edge. */
  readonly dismount?: { readonly side: number; readonly thrown?: number };
  /** The creature signals that spook it: within `near` it bolts `long` seconds, within `far` `short`; a `bite` signal
   *  bolts only the mount of the player nearest it. */
  readonly spook?: { readonly signals: readonly string[]; readonly near: number; readonly far: number; readonly long: number; readonly short: number;
    readonly bite?: { readonly signal: string; readonly seconds: number } };
}
const reinsOf = (row: MountRow | undefined): MountReins => { const reins: Partial<MountRow> & MountReins = row ?? {}; return reins; };
/** HA17: the road lines a `world/tags` tag's links draw, in declared order: a link from the last one's end extends it. */
export function taggedRoads(section: unknown, tag: string): RoadXZ[][] {
  if (section === undefined) return [];
  // a road is laid on world points (format's mount rule): a point riding a mover or piece is in its frame, and no road
  const tags = parsePlaceTags(section), riding = new Set((tags.points ?? []).filter(row => row.on !== undefined).map(row => row.id));
  const at = new Map((tags.points ?? []).map(row => [row.id, row.at] as const));
  const lines: RoadXZ[][] = []; let line: RoadXZ[] | null = null, end: string | null = null;
  for (const link of tags.links ?? []) {
    if (!(link.tags ?? []).includes(tag) || riding.has(link.from) || riding.has(link.to)) continue;
    const from = at.get(link.from), to = at.get(link.to);
    if (from === undefined || to === undefined) throw new Error(`A road link names an unknown point (${link.from}, ${link.to})`);
    if (line === null || end !== link.from) { line = [[from[0], from[2]]]; lines.push(line); }
    line.push([to[0], to[2]]); end = link.to;
  }
  return lines;
}
/** What a host lends the riding primitive beyond its rows. */
export interface DeclaredRidingWorld {
  /** HA17: the cell's `world/tags` section, whose links a mount's `roads` names. */
  readonly tags?: unknown;
  /** HA17: a host whose other laws read a rider's seat (taming, held arms, senses, weather, the population) lends the
   *  bodies anyone may ride; then each player keeps a seat those laws read (`mountSeatOf`), a mount takes only a body on
   *  that list (its bond's owner's alone once claimed) or one a taming breaks, and the seat watches the walk on foot.
   *  `predicted`: the page has a ride law of its own, so the seat sends it the ride's words and the server never leads. */
  readonly seats?: { readonly mountables: readonly string[]; readonly predicted?: boolean };
}

export interface DeclaredRiding {
  /** The creature a player rides, or null on foot. */
  readonly ridden: (player: string) => AnimalSim | null;
  /** The gait speeds a mount species rides at. */
  readonly speeds: (species: string) => HorseSpeeds | undefined;
  readonly mount: (player: string, id?: string) => boolean;
  readonly dismount: (player: string) => void;
  /** HA17: the mount a player sits on as a passenger (someone else drives), or null. */
  readonly carried: (player: string) => AnimalSim | null;
  /** HA17, lent seats: these seats' own continuation of a room saved while another seat law stood in their place. */
  readonly lentContinuation: (saved: LentSeatsSaved) => SimValue;
}
/** HA17: lent seats as another seat law saved them: each player's seat (its body, the mount under it or null, the walk's
 *  clock and choices) and each body's stride. */
export interface LentSeatsSaved {
  readonly seats: readonly { readonly player: string; readonly horse: string | null; readonly body: unknown; readonly motor: unknown; readonly clock: number;
    readonly rider: { readonly velocity: readonly [number, number, number]; readonly onGround: boolean; readonly sprinting: boolean; readonly crouching: boolean; readonly speedFactor: number } }[];
  readonly strides: readonly (readonly [string, string])[];
}
/** HA17: the step the declared mount saves under. */
export const DECLARED_RIDE_STEP = 'riding.declared';

/** How far from a mount's centre a player may climb on, in metres beyond its scale. */
const REACH = 3;
const STEP_ID = DECLARED_RIDE_STEP;
/** A flying mount cruises at least this high, whatever its flight row's altitude (a ground flyer's 0 would never leave). */
const MIN_ALTITUDE = 4;

/** A mount row's gaits as the reins read them: a missing trot or canter falls a third or two thirds of the way up. */
export function mountSpeeds(gaits: { readonly walk: number; readonly trot?: number; readonly canter?: number; readonly gallop: number }): HorseSpeeds {
  const { walk, gallop } = gaits, span = gallop - walk;
  return { walk, trot: gaits.trot ?? walk + span / 3, canter: gaits.canter ?? walk + 2 * span / 3, gallop };
}

/** HA17: at most this many bodies keep a stride (the old ride law's roster bound). */
const MAX_STRIDES = 64;
const num = v.pipe(v.number(), v.finite());
const FlightSaved = v.strictObject({ lift: num, phase: v.picklist(['climb', 'cruise', 'descend']) });
/** HA17: a lent seat's walk on foot: its decision clock and what it last decided. */
const WalkSaved = v.strictObject({ clock: num, sprinting: v.boolean(), crouching: v.boolean(), speedFactor: num });
const SeatSaved = v.strictObject({ player: v.string(), horse: v.string(), body: v.unknown(), motor: v.unknown(),
  rider: v.strictObject({ velocity: v.tuple([num, num, num]), onGround: v.boolean() }), flight: v.exactOptional(v.nullable(FlightSaved)),
  walk: v.exactOptional(WalkSaved) });
/** HA17: a lent seat with no mount under it keeps its body (steed, wind) and its walk. */
const FootSaved = v.strictObject({ player: v.string(), body: v.unknown(), rider: v.strictObject({ velocity: v.tuple([num, num, num]), onGround: v.boolean() }), walk: WalkSaved });
const Saved = v.strictObject({ version: v.literal(1), seats: v.pipe(v.array(SeatSaved), v.maxLength(64)),
  tamed: v.exactOptional(v.pipe(v.array(v.tuple([v.string(), v.string()])), v.maxLength(1024))),
  passengers: v.exactOptional(v.pipe(v.array(v.tuple([v.string(), v.string(), v.pipe(v.number(), v.integer(), v.minValue(1))])), v.maxLength(64))),
  /** HA17: each striding body's stride, as its pose law saves it. */
  strides: v.exactOptional(v.pipe(v.array(v.tuple([v.string(), v.string()])), v.maxLength(MAX_STRIDES))),
  /** HA17: lent seats on foot. */
  afoot: v.exactOptional(v.pipe(v.array(FootSaved), v.maxLength(64))) });
/** HA17, lent seats: a seat decides its walk ten times a second, and sprints only where the water is shallower than this. */
const WALK_EVERY = 0.1, SPRINT_DEPTH = 0.6;
const sameSpeeds = (a: HorseSpeeds, b: HorseSpeeds): boolean => a.walk === b.walk && a.trot === b.trot && a.canter === b.canter && a.gallop === b.gallop;
/** HA17: how far behind the seat before it each passenger sits, in metres at scale 1. */
const PASSENGER_GAP = 0.7;

/** CC40b2: a flying mount's air state. `lift` is metres above the ground under it; null on the ground. */
interface Flight { lift: number; phase: 'climb' | 'cruise' | 'descend' }
/** What a `fly` mount flies with: its species `flight` row's altitude and climb and dive rates. */
interface Wings { readonly altitude: number; readonly climb: number; readonly dive: number }

interface Seat {
  readonly player: PlayerSim; body: MountedBody; readonly rider: MountedRider;
  horse: AnimalSim | null; flight: Flight | null; jumpWas: boolean; savedMotor: NonNullable<ConstructorParameters<typeof CharacterMotor>[2]> | null;
  /** HA17: the rider's health when last looked at (a drop is a hit). */
  hp: number;
  /** HA17: the gait speeds the body rides at (a body is kept across rides while they hold). */
  speeds: HorseSpeeds;
  /** HA17, lent seats: the walk's decision clock and where the foot stood last tick. */
  clock: number; readonly foot: Vector3;
}
/** HA17: a passenger on a mount someone else drives, in a numbered place behind the driver. */
interface Passenger { readonly player: PlayerSim; readonly horse: AnimalSim; readonly place: number }
/** A taming in progress: the player holds still by the mount for the row's `hold` seconds. */
interface Taming { readonly player: string; readonly mount: string; held: number }

/** Install the riding primitive when any species declares a mount; null when none does. */
export function installDeclaredRiding(host: SimHost, shard: Pick<Shardfile, 'rows'>, covered: (x: number, y: number, z: number) => boolean = () => false, lent: DeclaredRidingWorld = {}): DeclaredRiding | null {
  const gaits = new Map(shard.rows.species.flatMap(row => row.mount === undefined ? [] : [[row.id, mountSpeeds(row.mount.gaits)] as const]));
  if (gaits.size === 0) return null;
  /** HA17: a native body carries no species id; its species is the row of its kind. */
  const byKind = new Map<string, string>(); for (const row of shard.rows.species) if (!byKind.has(row.kind)) byKind.set(row.kind, row.id);
  const speciesOf = (a: AnimalSim): string => a.species !== '' ? a.species : byKind.get(a.kind) ?? '';
  const lentSeats = lent.seats;
  /** HA17, lent seats: the bodies a seat may ride (registration order), and each bond's owner. */
  const available = new Set(lentSeats?.mountables), owners = new Map<string, string>();
  const mountables: AnimalSim[] = (lentSeats?.mountables ?? []).map(id => { const a = host.entities.get(id); if (a === undefined) throw new Error(`Missing lent mount ${id}`); return a; });
  /** HA17, lent seats: a seat's body starts at the first lent mount's gaits (else the first mount row's). */
  const lentSpeeds = lentSeats === undefined ? undefined : gaits.get(mountables[0] === undefined ? '' : speciesOf(mountables[0])) ?? gaits.values().next().value;
  const wings = new Map(shard.rows.species.flatMap(row => row.mount?.fly !== true || row.flight === undefined ? []
    : [[row.id, { altitude: Math.max(MIN_ALTITUDE, row.flight.altitude), climb: row.flight.climbRate, dive: row.flight.diveRate }] as const]));
  const seats = new Map<string, Seat>();
  const mounts = new Map<string, MountRow>(shard.rows.species.flatMap(row => row.mount === undefined ? [] : [[row.id, row.mount] as const]));
  /** HA17: each mount species' road lines, by its row's `roads` tag. */
  const roads = new Map(shard.rows.species.flatMap(row => { const tag = reinsOf(row.mount).roads; return tag === undefined ? [] : [[row.id, taggedRoads(lent.tags, tag)] as const]; }));
  /** HA17: the stride each body of a species whose row has one keeps from the start, ridden or not, by body id. */
  const strideRows = new Map(shard.rows.species.flatMap(row => { const stride = reinsOf(row.mount).stride; return stride === undefined ? [] : [[row.id, stride] as const]; }));
  const strides = new Map<string, AnimalPoseLaw>();
  const strideOf = (a: AnimalSim): AnimalPoseLaw | undefined => {
    const known = strides.get(a.entityId); if (known !== undefined) return known;
    const gait = strideRows.get(speciesOf(a)); if (gait === undefined || strides.size >= MAX_STRIDES) return undefined;
    const law = new AnimalPoseLaw({ dims: a.dims, custom: true, gait }); strides.set(a.entityId, law); return law;
  };
  /** HA17: a body's stride follows its own motion each step, as the old ride law's roster poses did (never near: no bones). */
  const stride = (a: AnimalSim, law: AnimalPoseLaw, dt: number): void => {
    const input = law.input;
    a.samplePose(input); input.speed = a.speed; input.strafe = a.strafe; input.scale = a.scale; input.seed = a.seed;
    input.state = a.state; input.alive = a.alive; input.position = a.position; input.lookTarget = a.lookTarget;
    input.yaw = a.yaw; input.lookWeight = a.lookWeight; input.levelGround = a.levelGround;
    input.flying = a.flying; input.advanceAttack = false; input.desiredSpeed = a.desiredSpeed;
    law.advance(dt, host.clock.now, false);
  };
  /** HA17: who tamed each tamed mount body, and the tamings under way. */
  const tamed = new Map<string, string>(), taming = new Map<string, Taming>();
  /** HA17: passengers by player, on mounts whose row takes more than one rider. */
  const passengers = new Map<string, Passenger>();
  const aboard = (a: AnimalSim): number => { let n = 0; for (const row of passengers.values()) if (row.horse === a) n++; return n; };
  const released = (seat: Seat, a: AnimalSim, cause: string): void => {
    const hook = mounts.get(speciesOf(a))?.release?.hook;
    if (hook !== undefined) host.events.emit('mount.released', { player: seat.player.id, mount: a.entityId, hook, cause });
  };
  const heightAt = (x: number, z: number): number => host.groundHeightAt(x, z);
  /** HA17: the water a mount fords and swims in is the host's declared bodies (SimHost.useWater), read at the feet of the
   *  seat stepping: its rest surface is the level there, and dry land has none. */
  const surfaceAt = (x: number, z: number): number | null => host.water?.surfaceAt(x, z) ?? null;
  let stepping: { readonly x: number; readonly z: number } = { x: 0, z: 0 };
  /** HA17: the seat whose mount steps now, and whether a charge threw its rider in that step. */
  let steppingSeat: Seat | null = null, thrownNow = false;
  const world: MountedWorld = { get physics() { return host.physics; }, heightAt,
    waterLevel: () => surfaceAt(stepping.x, stepping.z) ?? -Infinity, wetAt: (x, z) => surfaceAt(x, z) !== null,
    // HA17: a charging body (a stampede, a stallion's charge) jostles a mount whose row names a `thrown` hit. A body's own
    // capsule names it by id (`SimHost.creatureMotorOptions`), a mount's capsule by the body itself.
    stampede: owner => {
      const horse = steppingSeat?.horse ?? null;
      if (horse === null || reinsOf(mounts.get(speciesOf(horse))).thrown === undefined) return null;
      const body = typeof owner === 'string' ? host.entities.get(owner) : [...host.entities.values()].find(a => a === owner);
      return body !== undefined && body !== horse && groupCharging(host, body) ? body : null;
    },
    thrown: () => { thrownNow = true; } };
  /** A ridden creature's own capsule stands aside under the mount's, and comes back where the ride left it. */
  const holdOwnBody = (a: AnimalSim, ridden: boolean): void => {
    // HA17, lent seats: the old ride law left a ridden body's own capsule where it was mounted (the mount's capsule meets
    // it there); standing in for that law, the declared mount does too, so the zone plays unchanged
    if (!(a.motor instanceof CharacterMotor) || lentSeats !== undefined) return;
    if (!ridden) a.motor.resetAt(a.position);
    a.motor.setEnabled(!ridden);
  };
  const riddenBy = (a: AnimalSim): Seat | undefined => [...seats.values()].find(seat => seat.horse === a);
  /** HA17: a herd keeps one `ridden` slot: on the body just mounted, else on another of the herd someone still rides. */
  const holdHerd = (a: AnimalSim): void => {
    const h = groupHerdOf(host, a); if (h === null) { a.mem['ridden'] = 1; return; }
    h.setRidden(a);
    for (const seat of seats.values()) if (seat.horse !== null && seat.horse !== a && groupHerdOf(host, seat.horse) === h) seat.horse.mem['ridden'] = 1;
  };
  const releaseHerd = (a: AnimalSim): void => {
    const h = groupHerdOf(host, a);
    if (h?.ridden !== a) { a.mem['ridden'] = 0; return; }
    h.setRidden(null);
    for (const seat of seats.values()) if (seat.horse !== null && seat.horse !== a && groupHerdOf(host, seat.horse) === h) { h.setRidden(seat.horse); return; }
  };
  const free = (seat: Seat): void => {
    const a = seat.horse; if (a === null) return;
    if (seat.flight !== null) { seat.body.feet.y = heightAt(seat.body.feet.x, seat.body.feet.z); seat.flight = null; }
    a.position.copy(seat.body.feet); a.yaw = seat.body.heading; a.driven = false; a.levelGround = false;
    a.yOffset = Math.max(0, seat.body.feet.y - heightAt(seat.body.feet.x, seat.body.feet.z));
    a.setMotion(a.yaw, 0, 2);
    seat.body.motor?.dispose(); seat.body.motor = null; seat.body.gait = 'stand';
    holdOwnBody(a, false);
    seat.horse = null; seat.body.breaking = false;
    // HA17: its herd's ridden slot goes to another of the herd someone still rides, and its rear and buck settle
    releaseHerd(a); a.mem['rear'] = 0; a.mem['buck'] = 0; a.mem['turnLead'] = 0;
  };
  /** HA17, lent seats: on foot the seat only watches the walk (crouching, sprinting) for the laws that read it; it owns no motion. */
  const walkOf = (seat: Seat): SimPlayerDriver => ({ input: (command, dt) => {
    const { player, rider } = seat;
    seat.foot.copy(player.position);
    const board = command?.hover === true ? !player.board.on : player.board.on;
    const surface = host.water?.surfaceAt(rider.position.x, rider.position.z) ?? null;
    const depth = surface === null ? 0 : Math.max(0, surface - rider.position.y);
    const forward = command === undefined ? 0 : -Math.sin(command.yaw) * command.moveX - Math.cos(command.yaw) * command.moveZ;
    seat.clock += dt;
    if (seat.clock + 1e-9 >= WALK_EVERY) {
      seat.clock = 0;
      const active = command?.commandVersion === 1 && !board && !player.swim.on, crouch = active && command.crouch === true;
      rider.crouching = crouch; rider.sprinting = active && depth < SPRINT_DEPTH && !crouch && command.sprint === true && forward > 0;
    }
    return false;
  }, step: () => undefined });
  const restoreWalk = (seat: Seat, walk: { readonly clock: number; readonly sprinting: boolean; readonly crouching: boolean; readonly speedFactor: number } | undefined): void => {
    if (walk === undefined) return;
    seat.clock = walk.clock; seat.rider.sprinting = walk.sprinting; seat.rider.crouching = walk.crouching; seat.rider.speedFactor = walk.speedFactor;
  };
  const seatFor = (player: PlayerSim): Seat => {
    const known = seats.get(player.id); if (known?.player === player) return known;
    player.modes.register({ id: 'ride', hud: 'ride' }, host.scope);
    const speeds = lentSpeeds ?? { walk: 1, trot: 2, canter: 3, gallop: 4 };
    const seat: Seat = { player, body: new MountedBody(speeds), rider: { position: player.position, velocity: new Vector3(), onGround: true, sprinting: false, crouching: false, speedFactor: 1 },
      horse: null, savedMotor: null, flight: null, jumpWas: false, hp: player.health.attributes.health, speeds,
      // H21: seats take turns over the six steps of a 10 Hz walk decision
      clock: lentSeats === undefined ? 0 : seatCadenceStart(`riding.walk:${player.id}`, host.state.tick), foot: player.position.clone() };
    seats.set(player.id, seat);
    if (lentSeats !== undefined) player.useDriver(walkOf(seat));
    return seat;
  };
  /** HA17: a mount keeps to its cell: the reins stop it short of the edge, as far as the row's margin asks. */
  const inCell = (x: number, z: number, margin: number): boolean => Math.abs(x) < CHUNK_HALF - margin && Math.abs(z) < CHUNK_HALF - margin;
  const dismountSeat = (seat: Seat, cause = 'dismount'): void => {
    const a = seat.horse; if (a === null) return;
    released(seat, a, cause);
    const site = reinsOf(mounts.get(speciesOf(a))).dismount;
    if (site !== undefined) {
      // HA17: the row's side, from where the body stands down: to its right, the left past the cell's edge
      const onDeck = seat.body.onDeck, deckY = seat.body.feet.y;
      free(seat);
      const along = cause === 'thrown' || cause === 'death' ? site.thrown ?? site.side : site.side, dx = Math.cos(a.yaw) * along, dz = Math.sin(a.yaw) * along;
      let x = a.position.x + dx, z = a.position.z - dz;
      if (!inCell(x, z, 3)) { x = a.position.x - dx; z = a.position.z + dz; }
      seat.rider.position.set(x, Math.max(heightAt(x, z), onDeck ? deckY : -Infinity), z); seat.rider.velocity.set(0, 0, 0); seat.rider.onGround = true;
      seat.rider.speedFactor = 1;
      seat.player.motor.setEnabled(true); seat.player.fall.grounded = true; seat.player.velocity.y = 0;
      seat.player.modes.exit('ride');
      return;
    }
    const side = a.yaw + Math.PI / 2, x = a.position.x + Math.cos(side) * 1.5, z = a.position.z - Math.sin(side) * 1.5;
    free(seat);
    seat.rider.position.set(x, heightAt(x, z), z); seat.rider.velocity.set(0, 0, 0); seat.rider.onGround = true;
    seat.player.motor.setEnabled(true); seat.player.fall.grounded = true; seat.player.velocity.y = 0;
    seat.player.modes.exit('ride');
  };
  /** HA17: a charge struck the galloping mount: the rider comes off and takes the row's `thrown` hit. */
  const throwRider = (seat: Seat): void => {
    const a = seat.horse; if (a === null) return;
    const hit = reinsOf(mounts.get(speciesOf(a))).thrown; if (hit === undefined) return;
    dismountSeat(seat, 'thrown');
    host.combat.hit({ source: 'env', sourceTags: [], target: seat.player.health, amount: hit.damage, point: seat.player.position,
      dir: seat.rider.velocity, cause: { kind: 'env.ride', label: hit.label, text: hit.label } });
  };
  /** One step in the air: the reins steer and pace it as on the ground (no motor, nothing to stand on), then the
   * lift climbs to the cruise altitude or dives to the ground; touching down hands the feet back to the motor. */
  const flyStep = (seat: Seat, a: AnimalSim, air: Flight, w: Wings, dt: number): void => {
    const body = seat.body, motor = body.motor;
    body.motor = null;
    try { body.stepBody(dt, a, seat.rider, world); } finally { body.motor = motor; }
    if (air.phase === 'climb') { air.lift = Math.min(w.altitude, air.lift + w.climb * dt); if (air.lift >= w.altitude) air.phase = 'cruise'; }
    else if (air.phase === 'descend') air.lift = Math.max(0, air.lift - w.dive * dt);
    const ground = heightAt(body.feet.x, body.feet.z);
    body.feet.y = ground + air.lift; a.position.y = body.feet.y; a.levelGround = true;
    seat.rider.onGround = false;
    if (air.phase === 'descend' && air.lift <= 0) {
      seat.flight = null; body.feet.y = ground; a.position.y = ground; seat.rider.onGround = true;
      if (motor !== null) { motor.resetAt(body.feet); motor.setEnabled(true); }
    }
    if (seat.horse !== null) body.placeRider(dt, 1, a, seat.rider, world);
  };
  const frame: ReinsFrameRow = { forward: 0, turn: 0, touchX: 0, touchY: 0, gallop: false, jump: false, drawing: false, moveScale: 1,
    phase: 0, feet: { x: 0, z: 0 }, roads: undefined, inBounds: inCell, refuses: () => false, wet: false };
  const motion = { velocityX: 0, velocityZ: 0, grounded: true, swimming: false, hover: false };
  const rideOf = (seat: Seat): SimRide => ({
    motionSample: (): SimPlayerMotionSample => { motion.velocityX = seat.rider.velocity.x; motion.velocityZ = seat.rider.velocity.z; motion.grounded = seat.rider.onGround; return motion; },
    mount: () => seat.horse?.entityId ?? '',
    // OF25b: no page has a law for this ride (a shard whose page declares no Mount), so it says no ride words: the server leads
    // the seated body (`host.leading` below) and the page follows it, sending the reins as it would its walk. HA17: a page
    // with its own ride law (lent `predicted`) is sent the body's ride words.
    capture: (out, at) => { if (lentSeats?.predicted !== true) return 0; seat.body.captureRide(out, at); return RIDE_WORDS; },
    read: (command, dt) => {
      const a = seat.horse; if (a === null) return;
      if (!a.alive) { dismountSeat(seat, 'death'); return; }
      if (command !== undefined) seat.player.yaw = command.yaw;
      seat.player.impulse.set(0, 0, 0); seat.rider.crouching = false;
      commandReins(frame, command); frame.feet = seat.body.feet; frame.moveScale = seat.player.moveScale;
      frame.phase = strides.get(a.entityId)?.phase ?? 0; frame.roads = roads.get(speciesOf(a));
      frame.wet = surfaceAt(seat.body.feet.x, seat.body.feet.z) !== null;
      seat.body.read(dt, frame); a.mem['turnLead'] = seat.body.turnLead; a.lookWeight = 0;
      const w = wings.get(speciesOf(a));
      if (w !== undefined) {
        const press = frame.jump && !seat.jumpWas; seat.jumpWas = frame.jump; seat.body.jumpQueued = false;
        if (press && seat.flight === null) { seat.flight = { lift: 0, phase: 'climb' }; seat.body.motor?.setEnabled(false); }
        else if (press && seat.flight !== null) seat.flight.phase = 'descend';
      }
    },
    step: dt => {
      const a = seat.horse; if (a === null) return;
      stepping = seat.body.feet;
      const air = seat.flight, w = wings.get(speciesOf(a));
      if (air !== null && w !== undefined) { flyStep(seat, a, air, w, dt); return; }
      steppingSeat = seat; thrownNow = false;
      try { seat.body.stepBody(dt, a, seat.rider, world); } finally { steppingSeat = null; }
      // the body stops its step where the charge threw the rider; the rider comes off before anything else steps
      if (thrownNow) { thrownNow = false; throwRider(seat); return; }
      if (seat.horse !== null) seat.body.placeRider(dt, 1, a, seat.rider, world);
    },
  });
  const rides = new Map<Seat, SimRide>();
  const rideFor = (seat: Seat): SimRide => { const known = rides.get(seat); if (known !== undefined) return known; const ride = rideOf(seat); rides.set(seat, ride); return ride; };
  /** HA17: the row's own turn rate (degrees a second) and jump height (metres) on a mounted body. */
  const rideFields = (body: MountedBody, a: AnimalSim): void => {
    const row = mounts.get(speciesOf(a));
    // a seat's body is kept across rides, so a row without a field rides at the reins' own
    body.turnScale = row?.turn === undefined ? 1 : row.turn * Math.PI / 180 / REINS_STAND_TURN;
    body.jumpV = row?.jump === undefined ? mountJUMP_V : Math.sqrt(2 * mountGRAVITY * row.jump);
    body.stamina = row?.stamina ?? null;
  };
  const canTake = (a: AnimalSim | undefined): a is AnimalSim => a !== undefined && a.alive && !a.driven && gaits.has(speciesOf(a)) && riddenBy(a) === undefined
    && (mounts.get(speciesOf(a))?.indoors !== false || !covered(a.position.x, a.position.y, a.position.z));
  /** HA17: a mount whose row tames is ridden only by whoever tamed it. */
  const tameFor = (a: AnimalSim, player: string): boolean => mounts.get(speciesOf(a))?.tame === undefined || tamed.get(a.entityId) === player;
  /** HA17: a mount's gaits under a player: the fastest saddle in their bag that fits it adds its `speed` share. */
  const saddled = (speeds: HorseSpeeds, a: AnimalSim, player: string): HorseSpeeds => {
    const bag = hostBags(host)?.of(player); let bonus = 0;
    if (bag !== undefined) for (const row of mounts.get(speciesOf(a))?.saddles ?? []) if (bag.count(row.item) > 0) bonus = Math.max(bonus, row.speed ?? 0);
    return bonus === 0 ? speeds : { walk: speeds.walk * (1 + bonus), trot: speeds.trot * (1 + bonus), canter: speeds.canter * (1 + bonus), gallop: speeds.gallop * (1 + bonus) };
  };
  const seatOn = (seat: Seat, a: AnimalSim, breaking = false): void => {
    // a taming may break a body with no mount row of its own: it bucks at the seat's speeds
    const gait = gaits.get(speciesOf(a)) ?? (breaking ? seat.speeds : undefined); if (gait === undefined) throw new Error('Mount species lost its gaits');
    // HA17: the seat keeps one body across rides (its steed and wind carry), while the speeds it rides at hold
    const speeds = saddled(gait, a, seat.player.id);
    if (!sameSpeeds(seat.speeds, speeds)) { const fresh = new MountedBody(speeds); fresh.steed = seat.body.steed; fresh.winded = seat.body.winded; seat.body = fresh; seat.speeds = speeds; }
    const body = seat.body;
    if (lentSeats !== undefined) seat.player.setBoard(false);
    seat.flight = null; seat.jumpWas = false;
    rideFields(body, a); seat.hp = seat.player.health.attributes.health;
    seat.horse = a; holdHerd(a); a.driven = true; a.yOffset = 0; a.setMotion(a.yaw, 0, 2); holdOwnBody(a, true);
    body.heading = a.yaw; body.speed = 0; body.wUp = 0; body.yawRate = 0; body.breaking = breaking;
    body.target = 0; body.rateIn = 0; body.turnIn = 0; body.sector = 2; body.jumpQueued = false;
    body.feet.copy(a.position); body.jostles = 0; body.shoveX = 0; body.shoveZ = 0; body.jolt = 0;
    body.cruise = 0; body.gallopWas = false; body.sectorWas = 2; body.skidT = 0; body.panicT = 0; body.panicRear = 0; body.onRoad = false;
    body.spur.reset(); body.spur.good = 0; body.lastPhase = strides.get(a.entityId)?.phase ?? 0;
    body.motor = withOwner(null, () => new CharacterMotor(host.physics, mountedMotorOptions(a.scale, a)));
    stepping = body.feet; body.settleBody(); body.landBody(world); body.eyeY = body.feet.y;
    seat.player.motor.setEnabled(false);
    rides.delete(seat);
    seat.player.modes.enter('ride', rideFor(seat));
  };
  /** HA17, lent seats: whether this seat may take this body now: on foot, the body alive and free, and on the lent list (its
   *  bond's owner's alone once claimed), or a herd's stallion a taming breaks. */
  const accepts = (seat: Seat, id: string, breaking: boolean): boolean => {
    const a = host.entities.get(id), me = seat.player.id;
    if (seat.horse !== null || passengers.has(me) || a === undefined || !a.alive || a.driven) return false;
    if (breaking) return groupHerdOf(host, a)?.stallion === a;
    return available.has(id) && (owners.get(id) ?? me) === me && canTake(a) && tameFor(a, me);
  };
  const apis = new WeakMap<Seat, MountSeat>();
  /** HA17: the seat as the laws beside a ride read it (`mountSeatOf`). */
  const apiOf = (seat: Seat): MountSeat => {
    const known = apis.get(seat); if (known !== undefined) return known;
    const { player } = seat, me = player.id;
    const api: MountSeat = { player, get body() { return seat.body; }, rider: seat.rider, get speeds() { return seat.speeds; },
      get mounted() { return seat.horse !== null; }, get horse() { return seat.horse; }, mountables,
      mount: (id, breaking = false) => { const a = host.entities.get(id); if (a === undefined || !accepts(seat, id, breaking)) return false; seatOn(seat, a, breaking); return true; },
      dismount: (thrown = false) => { dismountSeat(seat, thrown ? 'thrown' : 'dismount'); },
      claim: id => { owners.set(id, me); },
      addMountable: id => {
        const a = host.entities.get(id); if (a === undefined || available.has(id) || mountables.length >= MAX_STRIDES) throw new Error('Foreign adopted mount');
        a.mem['owned'] = 1; available.add(id); mountables.push(a); owners.set(id, me);
      },
      removeMountable: id => {
        const a = host.entities.get(id), at = a === undefined ? -1 : mountables.indexOf(a);
        if (a === undefined || at === -1 || riddenBy(a) !== undefined || !available.delete(id)) throw new Error('Foreign mount removal');
        mountables.splice(at, 1); owners.delete(id); strides.delete(id);
      },
      phase: id => strides.get(id)?.phase ?? 0,
      canRide: id => accepts(seat, id, false),
      teleport: (x, z, yaw) => {
        const a = seat.horse, body = seat.body; if (a === null) return;
        a.place(x, z, yaw); body.heading = yaw; body.speed = 0; a.speed = 0;
        body.feet.set(x, heightAt(x, z), z); stepping = body.feet; body.settleBody(); body.landBody(world);
        body.eyeY = body.feet.y; player.yaw = yaw - Math.PI; body.yawRate = 0;
      } };
    apis.set(seat, api); return api;
  };
  const passengerMotion = { velocityX: 0, velocityZ: 0, grounded: true, swimming: false, hover: false };
  /** HA17: a passenger's ride: no reins; it sits its place behind the driver's seat each step. */
  const passengerRide = (row: Passenger): SimRide => ({
    motionSample: (): SimPlayerMotionSample => passengerMotion,
    mount: () => row.horse.entityId,
    capture: () => 0,
    read: command => { if (command !== undefined) row.player.yaw = command.yaw; row.player.impulse.set(0, 0, 0); },
    step: () => {
      const driver = riddenBy(row.horse); if (driver === undefined) return;
      const back = row.place * PASSENGER_GAP * Math.max(1, row.horse.scale), heading = driver.body.heading;
      row.player.position.set(driver.rider.position.x - Math.sin(heading) * back, driver.rider.position.y, driver.rider.position.z - Math.cos(heading) * back);
      row.player.velocity.set(0, 0, 0);
    },
  });
  const board = (p: PlayerSim, a: AnimalSim, place: number): void => {
    seatFor(p);
    const row: Passenger = { player: p, horse: a, place };
    passengers.set(p.id, row); p.motor.setEnabled(false);
    p.modes.enter('ride', passengerRide(row));
  };
  const unboard = (player: string): void => {
    const row = passengers.get(player); if (row === undefined) return;
    passengers.delete(player);
    const a = row.horse, side = a.yaw - Math.PI / 2, x = a.position.x + Math.cos(side) * 1.5 * row.place, z = a.position.z - Math.sin(side) * 1.5 * row.place;
    row.player.position.set(x, heightAt(x, z), z); row.player.velocity.set(0, 0, 0);
    row.player.motor.setEnabled(true); row.player.fall.grounded = true;
    row.player.modes.exit('ride');
  };
  /** A ridden mount in reach with a free place: its row takes more riders than sit on it. */
  const takesPassenger = (a: AnimalSim | undefined): a is AnimalSim => a !== undefined && a.alive && riddenBy(a) !== undefined
    && (mounts.get(speciesOf(a))?.riders ?? 1) > 1 + aboard(a);
  const mount = (player: string, id?: string): boolean => {
    const p = host.players.get(player); if (p === undefined) return false;
    const seat = seatFor(p); if (seat.horse !== null || passengers.has(player)) return false;
    const near = id !== undefined ? [host.entities.get(id)] : [...host.entities.values()]
      .filter(a => Math.hypot(a.position.x - p.position.x, a.position.z - p.position.z) <= REACH * Math.max(1, a.scale))
      .sort((a, b) => Math.hypot(a.position.x - p.position.x, a.position.z - p.position.z) - Math.hypot(b.position.x - p.position.x, b.position.z - p.position.z));
    const a = lentSeats === undefined ? near.find(canTake) : near.find(body => body !== undefined && accepts(seat, body.entityId, false));
    if (a === undefined) {
      const shared = near.find(takesPassenger);
      if (shared === undefined || Math.hypot(shared.position.x - p.position.x, shared.position.z - p.position.z) > REACH * Math.max(1, shared.scale)) return false;
      board(p, shared, aboard(shared) + 1);
      return true;
    }
    if (Math.hypot(a.position.x - p.position.x, a.position.z - p.position.z) > REACH * Math.max(1, a.scale)) return false;
    if (!tameFor(a, player)) {
      // an untamed mount: a taming starts, and the ride begins once the player has held by it for the row's `hold`
      // HA17: a row's `item` must be in the player's bag to start, and one is spent when the taming takes
      const item = mounts.get(speciesOf(a))?.tame?.item;
      if (item !== undefined && (hostBags(host)?.of(player).count(item) ?? 0) < 1) return false;
      if (!tamed.has(a.entityId) && ![...taming.values()].some(row => row.mount === a.entityId)) taming.set(player, { player, mount: a.entityId, held: 0 });
      return false;
    }
    seatOn(seat, a);
    return true;
  };
  const dismount = (player: string): void => { if (passengers.has(player)) { unboard(player); return; } const seat = seats.get(player); if (seat !== undefined) dismountSeat(seat); };
  // OF25b: a seated rider is the server's to move; its page takes the frames as they come and never waits on a ride of its own.
  host.leading.push(player => { const seat = seats.get(player.id); return lentSeats?.predicted !== true && (seat?.player === player && seat.horse !== null || passengers.get(player.id)?.player === player); });
  const routes = actRoutes(host);
  routes.ride = (player, action) => { if (action === 'mount') mount(player); else if (action === 'dismount') dismount(player); };
  routes.mountable = id => canTake(host.entities.get(id));
  // HA17: a creature signal a ridden mount's row names spooks it: it bolts for as long as its distance (or a bite on its
  // own rider) says
  if ([...mounts.values()].some(row => reinsOf(row).spook !== undefined)) host.events.on('creature.signal', ({ name, x, z }) => {
    let bitten: string | undefined;
    for (const seat of seats.values()) {
      const a = seat.horse, spook = a === null ? undefined : reinsOf(mounts.get(speciesOf(a))).spook;
      if (a === null || spook === undefined || seat.body.breaking) continue;
      let seconds: number;
      if (spook.bite?.signal === name) {
        bitten ??= host.nearestPlayer({ x, y: host.groundHeightAt(x, z), z }).id;
        if (bitten !== seat.player.id) continue;
        seconds = spook.bite.seconds;
      } else if (spook.signals.includes(name)) {
        const d = Math.hypot(x - a.position.x, z - a.position.z);
        seconds = d >= spook.far ? 0 : d < spook.near ? spook.long : spook.short;
      } else continue;
      if (seconds > 0) seat.body.startPanic(x, z, seconds);
    }
  }, host.scope);
  host.onStep(STEP_ID, dt => {
    if (lentSeats !== undefined) for (const player of host.players.values()) seatFor(player);
    for (const [id, seat] of seats) if (!host.players.has(id) || host.players.get(id) !== seat.player) {
      free(seat); seats.delete(id);
      for (const [body, owner] of owners) if (owner === id) owners.delete(body);
    } else if (lentSeats !== undefined && seat.horse === null) {
      // HA17, lent seats: on foot, the rider's motion is the walk's
      const { player, rider, foot } = seat;
      rider.velocity.set((rider.position.x - foot.x) / dt, player.velocity.y, (rider.position.z - foot.z) / dt); rider.onGround = player.fall.grounded;
    }
    // HA17: a passenger gets off when its mount falls or nobody drives it any more
    for (const [id, row] of passengers) {
      if (host.players.get(id) !== row.player) passengers.delete(id);
      else if (!row.horse.alive || riddenBy(row.horse) === undefined) unboard(id);
    }
    // HA17: tamings under way, and what else ends a ride
    for (const [player, row] of taming) {
      const p = host.players.get(player), a = host.entities.get(row.mount), tame = a === undefined ? undefined : mounts.get(speciesOf(a))?.tame;
      if (p === undefined || a === undefined || tame === undefined || !a.alive || !p.health.alive
        || Math.hypot(a.position.x - p.position.x, a.position.z - p.position.z) > REACH * Math.max(1, a.scale)) { taming.delete(player); continue; }
      row.held += dt;
      if (row.held < tame.hold) continue;
      taming.delete(player);
      if (tame.item !== undefined && hostBags(host)?.of(player).take(tame.item) !== true) continue;
      tamed.set(a.entityId, player); mount(player, a.entityId);
    }
    // HA17: every body of a striding species keeps its stride, in the order it stands
    if (strideRows.size > 0) {
      for (const [id, law] of strides) { const a = host.entities.get(id); if (a === undefined) strides.delete(id); else { const bodyDt = host.bodyDt(id); if (bodyDt > 0) stride(a, law, bodyDt); } }
      for (const a of host.entities.values()) if (!strides.has(a.entityId) && strideRows.has(speciesOf(a))) { const law = strideOf(a), bodyDt = host.bodyDt(a.entityId); if (law !== undefined && bodyDt > 0) stride(a, law, bodyDt); }
    }
    for (const seat of seats.values()) {
      const a = seat.horse; if (a === null) continue;
      const row = mounts.get(speciesOf(a)), on = row?.release?.on ?? [], hp = seat.player.health.attributes.health, feet = seat.body.feet;
      const hit = hp < seat.hp; seat.hp = hp;
      const surface = host.water?.surfaceAt(feet.x, feet.z) ?? null;
      const cause = on.includes('hit') && hit ? 'hit'
        : on.includes('fall') && !seat.rider.onGround && seat.flight === null && seat.rider.velocity.y < -mountGRAVITY * 0.6 ? 'fall'
        : on.includes('water') && surface !== null && surface > feet.y + 0.5 ? 'water'
        : row?.indoors === false && covered(feet.x, feet.y, feet.z) ? 'indoors' : undefined;
      if (cause !== undefined) dismountSeat(seat, cause);
    }
  }, {
    snapshot: (): SimValue => {
      // a room may save between a join and its first tick: a lent seat is saved from the start
      if (lentSeats !== undefined) for (const player of host.players.values()) seatFor(player);
      const walk = (seat: Seat): Record<string, SimValue> => lentSeats === undefined ? {}
        : { walk: { clock: seat.clock, sprinting: seat.rider.sprinting, crouching: seat.rider.crouching, speedFactor: seat.rider.speedFactor } };
      const footRow = (seat: Seat): Record<string, SimValue> => {
        const row: Record<string, SimValue> = { player: seat.player.id, body: seat.body.snapshotBody() as unknown as SimValue,
          rider: { velocity: seat.rider.velocity.toArray(), onGround: seat.rider.onGround } };
        const { walk: own } = walk(seat); if (own !== undefined) row['walk'] = own;
        return row;
      };
      const afoot = lentSeats === undefined ? [] : [...seats.values()].filter(seat => seat.horse === null);
      return { version: 1, seats: [...seats.values()].flatMap(seat => seat.horse === null ? [] : [{ player: seat.player.id, horse: seat.horse.entityId,
      body: seat.body.snapshotBody() as unknown as SimValue, motor: (seat.body.motor?.snapshot() ?? null) as unknown as SimValue,
      rider: { velocity: seat.rider.velocity.toArray(), onGround: seat.rider.onGround },
      ...(seat.flight === null ? {} : { flight: { ...seat.flight } }), ...walk(seat) }]),
      ...(afoot.length === 0 ? {} : { afoot: afoot.map(footRow) }),
      ...(tamed.size === 0 ? {} : { tamed: [...tamed].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) }),
      ...(passengers.size === 0 ? {} : { passengers: [...passengers.values()].map(row => [row.player.id, row.horse.entityId, row.place]) }),
      ...(strides.size === 0 ? {} : { strides: [...strides].map(([id, law]) => [id, law.snapshot()]) }) };
    },
    restore: value => {
      const saved = v.parse(Saved, value);
      tamed.clear(); for (const [mountId, player] of saved.tamed ?? []) tamed.set(mountId, player);
      strides.clear();
      for (const [id, wire] of saved.strides ?? []) {
        const a = host.entities.get(id), law = a === undefined ? undefined : strideOf(a);
        if (law === undefined) throw new Error('Invalid declared stride continuation');
        law.restore(wire);
      }
      for (const row of saved.seats) {
        const p = host.players.get(row.player), a = host.entities.get(row.horse), speeds = a === undefined ? undefined : gaits.get(speciesOf(a));
        if (p === undefined || a === undefined || speeds === undefined) throw new Error('Invalid declared ride continuation');
        const seat = seatFor(p), ridden = saddled(speeds, a, p.id), body = new MountedBody(ridden); body.restoreBody(row.body);
        seat.body = body; seat.speeds = ridden; seat.horse = a; seat.savedMotor = row.motor as Seat['savedMotor'];
        seat.rider.velocity.fromArray(row.rider.velocity); seat.rider.onGround = row.rider.onGround; restoreWalk(seat, row.walk);
        seat.flight = row.flight === undefined || row.flight === null ? null : { ...row.flight };
        rideFields(body, a); seat.hp = p.health.attributes.health;
        a.driven = true; holdOwnBody(a, true); p.motor.setEnabled(false); rides.delete(seat); p.modes.enter('ride', rideFor(seat));
      }
      for (const row of saved.afoot ?? []) {
        const p = host.players.get(row.player); if (p === undefined) throw new Error('Invalid declared seat continuation');
        const seat = seatFor(p); seat.body.restoreBody(row.body); seat.rider.velocity.fromArray(row.rider.velocity); seat.rider.onGround = row.rider.onGround;
        restoreWalk(seat, row.walk);
      }
      for (const [player, horse, place] of saved.passengers ?? []) {
        const p = host.players.get(player), a = host.entities.get(horse);
        if (p === undefined || a === undefined) throw new Error('Invalid declared passenger continuation');
        board(p, a, place);
      }
    },
    physicsRestored: () => {
      for (const seat of seats.values()) {
        const a = seat.horse, state = seat.savedMotor; if (a === null || state === null) continue;
        const c = host.physics.world.getCollider(state.colliderHandle);
        if (tagOf(c)?.owner !== a) throw new Error('Invalid declared ride capsule');
        seat.body.motor = withOwner(null, () => new CharacterMotor(host.physics, mountedMotorOptions(a.scale, a), state)); seat.savedMotor = null;
        if (seat.flight !== null) seat.body.motor.setEnabled(false);
      }
    },
  }, 'afterBodies');
  host.scope.onDispose(() => { for (const seat of seats.values()) { seat.body.motor?.dispose(); seat.body.motor = null; } });
  // HA17: the laws beside a ride read the lent seats; the first player's seat stands from the start
  if (lentSeats !== undefined) {
    const first = host.players.values().next(); if (first.done === true) throw new Error('Simulation host has no player');
    lendMountSeats(host, { first: apiOf(seatFor(first.value)), seat: id => { const player = host.players.get(id); return player === undefined ? undefined : apiOf(seatFor(player)); } });
  }
  // HA17: the walk's clock and choices go with the seat; a body whose species keeps no stride here keeps none
  const lentContinuation = ({ seats: rows, strides: poses }: LentSeatsSaved): SimValue => {
    const row = (seat: LentSeatsSaved['seats'][number]): Record<string, SimValue> => ({ player: seat.player, body: seat.body as SimValue,
      rider: { velocity: [...seat.rider.velocity], onGround: seat.rider.onGround },
      walk: { clock: seat.clock, sprinting: seat.rider.sprinting, crouching: seat.rider.crouching, speedFactor: seat.rider.speedFactor } });
    const ridden = rows.flatMap(seat => seat.horse === null ? [] : [{ ...row(seat), horse: seat.horse, motor: seat.motor as SimValue }]);
    const afoot = rows.filter(seat => seat.horse === null).map(row);
    const kept = poses.filter(([id]) => { const a = host.entities.get(id); return a !== undefined && strideRows.has(speciesOf(a)); }).map(([id, wire]) => [id, wire]);
    return { version: 1, seats: ridden, ...(afoot.length === 0 ? {} : { afoot }), ...(kept.length === 0 ? {} : { strides: kept }) };
  };
  return { ridden: player => seats.get(player)?.horse ?? null, speeds: species => gaits.get(species), mount, dismount,
    carried: player => passengers.get(player)?.horse ?? null, lentContinuation };
}
