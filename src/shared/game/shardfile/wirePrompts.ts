import type { StandingLook } from '@wildshard/engine/sim/shardRows';

/** What a page's traversal prompts name on the wire: a server has no prompt row for these, so both sides spell the id from a row they each hold. */
export const carryPrompt = (mover: string, end: number): string => `${mover}.ride.${String(end)}`;
/** MIRROR-SALT-ZONE MSZ9b: a vehicle's prompts by wire id: a free seat's; a player dock's (which spawns that player's vehicle and
 * seats them to drive); a seated rider's way out. A server's `VehicleRuntime` claims them, and each page spells them alike. */
export const vehicleSeatPrompt = (vehicle: string, seat: number): string => `${vehicle}.seat.${String(seat)}`;
export const vehicleDockPrompt = (dock: string): string => `${dock}.dock`;
export const vehicleLeavePrompt = (vehicle: string): string => `${vehicle}.leave`;
/** A per-player vehicle's id: its dock's, a colon, then its owner's (an act's id takes only `[a-zA-Z0-9._:-]`, and a dock's
 * id has no colon). A shared dock's vehicle goes by the dock's own id. */
export const playerVehicle = (dock: string, player: string): string => `${dock}:${player}`;
/** MIRROR-SALT-ZONE MSZ33: a race's rival's vehicle id: his dock's, for the race and the player he races. He takes no seat. */
export const rivalVehicle = (dock: string, race: string, player: string): string => playerVehicle(dock, `rival.${race}.${player}`);
/** MSZ44: whether a vehicle id is a rival's: a page offers none of his seats (the server refuses them). */
export const isRivalVehicle = (vehicle: string): boolean => { const cut = vehicle.indexOf(':'); return cut !== -1 && vehicle.startsWith('rival.', cut + 1); };
/** The dock a vehicle id came from. */
export const vehicleDockOf = (vehicle: string): string => { const cut = vehicle.indexOf(':'); return cut === -1 ? vehicle : vehicle.slice(0, cut); };
const SEAT_ROW = 'vehicle.seat|';
/** A taken seat's `state` row (MSZ9b): there while someone sits in it, gone when it empties; its value is 1. */
export const vehicleSeatRow = (vehicle: string, seat: number, player: string): string => `${SEAT_ROW}${vehicle}|${String(seat)}|${player}`;
const WORN_ROW = 'vehicle.worn|';
/** MSZ14: a vehicle worn under `VEHICLE_SMOKE` of its health: a `state` row there while it smokes, its value 1. */
export const vehicleWornRow = (vehicle: string): string => `${WORN_ROW}${vehicle}`;
const WRECK_ROW = 'vehicle.wreck|';
/** MSZ14b: a wrecked vehicle's `state` row, there until its dock has it back, its value 1: a page whose vehicle's row leaves
 *  with this one up breaks it apart where it stood, where a row leaving without it (a despawn) only takes it away. */
export const vehicleWreckRow = (vehicle: string): string => `${WRECK_ROW}${vehicle}`;
/** A wreck row's vehicle, or null for any other row. */
export const parseVehicleWreckRow = (name: string): string | null => name.startsWith(WRECK_ROW) && name.length > WRECK_ROW.length ? name.slice(WRECK_ROW.length) : null;
/** MSZ16: a driven vehicle's speed along (`forward`) or across (`slip`) its heading, m/s: a `state` row there while it has a
 *  driver, which the driver's page replays its unanswered commands from. */
export const vehicleMotionRow = (vehicle: string, motion: 'forward' | 'slip'): string => `vehicle.${motion}|${vehicle}`;
const HORN_ROW = 'vehicle.horn|';
/** MSZ15: a vehicle whose driver holds its horn: a `state` row there while it is held, its value 1, so every page near it
 *  sounds it. */
export const vehicleHornRow = (vehicle: string): string => `${HORN_ROW}${vehicle}`;
/** A horn row's vehicle, or null for any other row. */
export const parseVehicleHornRow = (name: string): string | null => name.startsWith(HORN_ROW) && name.length > HORN_ROW.length ? name.slice(HORN_ROW.length) : null;
/** A worn row's vehicle, or null for any other row. */
export const parseVehicleWornRow = (name: string): string | null => name.startsWith(WORN_ROW) && name.length > WORN_ROW.length ? name.slice(WORN_ROW.length) : null;
/** A seat row's vehicle, seat and rider, or null for any other row. */
export function parseVehicleSeatRow(name: string): { readonly vehicle: string; readonly seat: number; readonly player: string } | null {
  if (!name.startsWith(SEAT_ROW)) return null;
  const [vehicle, seat, ...player] = name.slice(SEAT_ROW.length).split('|'), index = Number(seat);
  return vehicle === undefined || vehicle === '' || !Number.isInteger(index) || index < 0 || player.length === 0 ? null : { vehicle, seat: index, player: player.join('|') };
}
/** The view call a boss's strike goes by, with its id behind it: a page's telegraph has no body of its own to read one off. */
export const BOSS_STRIKE = 'boss.strike.';
/** What a roaming boss's fight tells its views, by name: a page on a server steps no fight. */
export const ROAMING_VIEW = { light: 'roaming.light', roar: 'roaming.roar', burst: 'roaming.burst', hazard: 'roaming.hazard', add: 'roaming.add', ring: 'roaming.ring', tell: 'roaming.tell', tellOff: 'roaming.tell.off', lane: 'roaming.lane', room: 'roaming.room', rig: 'roaming.rig', struck: 'roaming.struck' } as const;
/** A roaming fight's looks that stand once said. The rest come every tick while they last, or are cues that must not replay (FLIP-6). */
export const ROAMING_STANDING: readonly StandingLook[] = [{ name: ROAMING_VIEW.room }];
/** An arena fight's looks that stand once said, by the names its data binds. Rings, pours and sweeps are said every tick while they last. */
export const ARENA_STANDING: readonly StandingLook[] = [
  { name: 'arena.lid.open' }, { name: 'arena.shaft', slotted: true }, { name: 'adds.spot', slotted: true }, { name: 'boss.glow' }, { name: 'victory.heap' },
  { name: 'arena.shield', endedBy: ['arena.fx.hide'] }, { name: 'arena.shield.at', endedBy: ['arena.fx.hide'] }, { name: 'strike.arc', endedBy: ['strike.arc.off', 'arena.fx.hide'] },
];
/** What an open arena's fight tells its views, by name: a page on a server steps no fight, so it draws what these say. */
export const OPEN_ARENA_VIEW = { look: 'open-arena.look', tell: 'open-arena.tell', whirl: 'open-arena.whirl', fire: 'open-arena.fire', cells: 'open-arena.cells' } as const;
/** A tell's calls, as `OPEN_ARENA_VIEW.tell` numbers them. */
export const ARENA_TELL_CALLS = ['ring', 'lane', 'wedge', 'hide'] as const;
/** A tell's slot on the wire: its id's place in the arena's tell rows, and which of that id. */
export const arenaTellSlot = (id: number, index: number): number => id * 16 + index;
/** A hazard's beats, as `ROAMING_VIEW.hazard` numbers them. */
export const ROAMING_HAZARD_EVENTS = ['drop', 'fall', 'land', 'burn', 'out', 'placed'] as const;
/** The view calls an elite's ground tells go by. */
/** The word a server's spawn script says its cues under: a cue's id, then where it landed. */
export const spawnCueWord = (script: string): string => `spawn.cue:${script}`;
const DECISION_CUE = 'decision.cue:', DECISION_CHANNEL = 'decision.channel:';
/** WASM-HOST H22: a decision's `cue` on the wire, by its `audio.cues` id, then where (x, y, z) or nothing: a page plays it. */
export const decisionCueWord = (cue: string): string => `${DECISION_CUE}${cue}`;
/** A decision cue word's cue id, or null for any other call. */
export const parseDecisionCueWord = (name: string): string | null => name.startsWith(DECISION_CUE) && name.length > DECISION_CUE.length ? name.slice(DECISION_CUE.length) : null;
/** WASM-HOST H22: a decision's global `channel`, by its `clientChannels` id, then its value. It stands, so a page that
 *  joins later hears the last value. */
export const decisionChannelWord = (channel: string): string => `${DECISION_CHANNEL}${channel}`;
/** A decision channel word's channel id, or null for any other call. */
export const parseDecisionChannelWord = (name: string): string | null => name.startsWith(DECISION_CHANNEL) && name.length > DECISION_CHANNEL.length ? name.slice(DECISION_CHANNEL.length) : null;
export const ELITE_TELL = { lane: 'elite.tell.lane', ring: 'elite.tell.ring', cue: 'elite.cue', hit: 'elite.hit' } as const;
/** The arrow a patrol's rider looses: where it leaves, then its velocity. */
export const PATROL_SHOT = 'patrol.shot';
/** Each step a rider is dying: where it tears. */
export const PATROL_TEAR = 'patrol.tear';
/** One slot of a thrown volley, as a script row. */
export const volleyRow = (owner: string, slot: number): string => `volley.${owner}.${String(slot)}`;
/** A socket lift's deck, by the call it takes. */
export const liftPrompt = (mover: string, action: 1 | 2 | 3): string => `${mover}.lift.${String(action)}`;
