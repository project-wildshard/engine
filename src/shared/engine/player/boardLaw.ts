/**
 * HOST-AUDIT HA5 (S57): the engine's seam for a board-like motor. The motion step (player/motion.ts) runs whatever board
 * law its world lends (`MotionWorld.board`), and a world with none has no board: the hoverboard itself, its tuning and
 * its cruise speeds, is the game's (`game/hoverboard`), lent by the page (`Player.boardLaw`) and by a host
 * (`SimHostPorts.board`). The board's state stays in the motion state, so saves and the wire keep their words.
 */

/** A world point or velocity (m, m/s): three's Vector3, or the client Player's plain `want`. */
interface Vec3 { x: number; y: number; z: number }

/** The rider's board state the law reads and writes (the client Player's own fields, the SimHost's playerBoard). */
export interface BoardState {
  /** airborne after a jump or an upward shove: the ride-height spring is off and the law's own gravity pulls */
  hoverAir: boolean;
  /** height over the ride height (m) after the last step */
  hoverBob: number;
  /** riding near the ride height (a jump is allowed) */
  onGround: boolean;
}
/** One step's resolved stick: world-space move direction (length ≤ 1, `len` its length), heading and the speed cap. */
export interface BoardMove {
  mx: number; mz: number; len: number; yaw: number;
  /** cruise speed (m/s, the law's `top`) */
  top: number;
  /** clamp the horizontal speed to `top` (the grid's position-dependent limit); standalone boards are not clamped */
  capped: boolean;
  jump: boolean;
}
/** What the board's host supplies: the motor, the ground under the feet, the water surface and the two moments. */
export interface BoardPorts {
  /** the rider's motor (CharacterMotor.move: walls, posts and trunks stop the board) */
  move: (feet: Vec3, want: Vec3) => void;
  /** the highest floor under the feet after the horizontal move: terrain, a platform, a collider floor */
  ground: () => number;
  /** Whether that floor supports a jump. A repulsor can follow a steep bank but cannot launch from it. */
  canJump?: (ground: number) => boolean;
  /** the rest water surface at (x, z), or null */
  water: (x: number, z: number) => number | null;
  /** the board jumped this step */
  jumped: () => void;
  /** an airborne board touched down at `speed` m/s (downward) */
  landed: (speed: number) => void;
}
/** Telemetry a step leaves for the view: lateral and forward speed along the heading, forward acceleration, the water. */
export interface BoardStepOut { lat: number; fwd: number; accel: number; water: number | null }

/** A board law a world lends: its step, its cruise speed (under a limit, with Developer boost) and its hard landing. */
export interface BoardLaw {
  /** One fixed step on the board. An impulse rides along through the motor; the caller decays it after the step. */
  readonly step: (position: Vec3, v: Vec3, impulse: Readonly<Vec3>, want: Vec3, state: BoardState, move: BoardMove, ports: BoardPorts, dt: number, out: BoardStepOut) => void;
  /** The cruise speed (m/s) under a position's limit, or the law's own with none; Developer boost multiplies it. */
  readonly top: (limit?: number, boost?: boolean) => number;
  /** A touchdown faster than this (m/s down) is hard. */
  readonly hardLanding: number;
}

/** An upward shove (an updraft's lift, a wisp's burst) puts a riding board in the air, as the client Player's `impulse`. */
export function boardShoved(state: BoardState, vy: number): void {
  if (vy > 0) { state.onGround = false; state.hoverAir = true; }
}
