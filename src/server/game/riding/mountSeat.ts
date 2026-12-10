import type { SimHost } from '@wildshard/engine/sim';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import type { PlayerSim } from '@wildshard/engine/sim/playerSim';
import type { MountedBody, MountedRider } from '@wildshard/engine/game/riding/physics';

type MountedWorldSpeeds = ConstructorParameters<typeof MountedBody>[0];

/** HOST-AUDIT HA17: one player's saddle, whichever riding law keeps it. The laws beside a ride (taming, held arms,
 *  senses, weather, the population, saves and respawn) read a rider through this and never through the law itself, so
 *  a host moves from one riding law to another without its readers. */
export interface MountSeat {
  readonly player: PlayerSim;
  /** The seat's one body, kept across rides: its steed and wind carry from one horse to the next. */
  readonly body: MountedBody; readonly rider: MountedRider;
  /** Admitted gait speeds for authoritative companion calls. */
  readonly speeds: MountedWorldSpeeds;
  readonly mounted: boolean; readonly horse: AnimalSim | null;
  readonly mount: (id: string, breaking?: boolean) => boolean;
  /** J108: this mount is this player's own (a bond); nobody else may ride it. */
  readonly claim: (id: string) => void;
  /** Only a bond's owner may register or retire a body it brought into the world. */
  readonly addMountable: (id: string) => void; readonly removeMountable: (id: string) => void; readonly dismount: (thrown?: boolean) => void;
  /** Registration order, for the page's strict nearest ride-action selector. */
  readonly mountables: readonly AnimalSim[];
  /** The stride phase of a mount body, the rhythm a spur is scored against. */
  readonly phase: (id: string) => number;
  /** Whether the ride rules would take this mount now. */
  readonly canRide: (id: string) => boolean;
  /** The ridden mount and its rider stand at x, z facing yaw, at rest. */
  readonly teleport: (x: number, z: number, yaw: number) => void;
}

/** A riding law's seats: the first player's, and any player's by id (made when first asked for). */
export interface MountSeats { readonly first: MountSeat; readonly seat: (id: string) => MountSeat | undefined }
const lent = new WeakMap<SimHost, MountSeats>();

/** This host's rider seat for a player (the first player's without `id`), or undefined when no riding law keeps seats. */
export function mountSeatOf(host: SimHost, id?: string): MountSeat | undefined {
  const seats = lent.get(host);
  return id === undefined ? seats?.first : seats?.seat(id);
}
/** A riding law lends its seats to the host; one law a host. */
export function lendMountSeats(host: SimHost, seats: MountSeats): void {
  if (lent.has(host)) throw new Error('A riding law already keeps this host\'s seats');
  lent.set(host, seats);
  host.scope.onDispose(() => { if (lent.get(host) === seats) lent.delete(host); });
}
