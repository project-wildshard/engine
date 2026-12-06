import type { RoomGameEvent } from './roomGameMetrics';
import type { GcReading } from './gcPauses';
import type { ChatReport, WorldLine } from '@wildshard/engine/net/chat';
import type { DevAnswer } from './devControl';
import type { PlayerDoc } from './playerDoc';
import type { SaveReceipt, SaveWrite } from './saves/saveStore';
import type {PlaytestHit} from './playtest';
import type { PlacedCell } from './gridCells';
import type { MotionSnapshot } from '@wildshard/engine/game/grid/simulation';
import type {CheckpointCertificate,DurableCheckpoint} from './checkpointWitness';

// J182: what the door and a cell worker say to each other. Sockets stay with the door, and a seat's bytes go through its own port.

/** How long a dropped player's body stands: 5 minutes (meta SHARD-COMPAT NB2, D1.5 and Q44; J114's 30 s before). */
export const HOLD_MS = 300_000;
/** Where a client must load. */
export interface ResumeAt { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }
/** The previous durable copy and grants it still needs, tried only if the current copy cannot import. */
export interface SavedCheckpoint { readonly doc: PlayerDoc; readonly recovery: readonly SaveReceipt[] }
/** A seat the door has cleared: who, and their save. */
export interface SeatEntry {
  /** Internal nonce binds the worker's acknowledgement to this socket, not an earlier held/replaced link. */
  readonly admission?:number;
  readonly checkpoint?:CheckpointCertificate;
  readonly device: string; readonly name: string; readonly body: string;
  readonly doc: PlayerDoc | null; readonly seq: number;
  /** Durable grants absent from a recovered document; reconcile before seating. */
  readonly recovery?: readonly SaveReceipt[];
  readonly previous?: SavedCheckpoint;
  /** The door found this device's seat held, so read no save for it: if the hold has run out since, this client must dial again. */
  readonly held?: boolean;
  /** ZE6: the cell a seat walks onto the road from (the worker sets it on the road's crossing): the road's walls stand open for it there. */
  readonly home?: string;
  /** ZE9c: a zone entry's redial mid-load: the pose past the gate it stands at in this cell, whatever its doc says. */
  readonly arrival?: ResumeAt;
  /** QA 11-19 row 52: a ZONE SELECT pick of this cell: the seat stands at the spawn (stepped aside), whatever its doc says. */
  readonly spawn?: true;
}
/** What the door says to a worker. */
export type CellOrder =
  | { readonly kind: 'find'; readonly id: number; readonly slug: string; readonly device: string }
  | ({ readonly kind: 'seat'; readonly slug: string; readonly port: MessagePort; readonly hello: ArrayBuffer } & SeatEntry)
  | { readonly kind: 'drain'; readonly leave?: boolean }
  /** MP4.1: a `room` line said in cell `from`, for every other awake cell on this worker. */
  | { readonly kind: 'chat'; readonly from: string; readonly line: WorldLine }
  /** GC15: a seat in cell `from` walks into `to` on the same worker. The entry is the door's read of their save on `to`'s shard. */
  | ({ readonly kind: 'cross'; readonly from: string; readonly to: string; readonly at: ResumeAt } & SeatEntry)
  /**
   * SA34a: cells placed on the running world (SA33), told to every booted worker so its road lays them out: no void floor over their
   * squares, their strips, and walls round any it can't hand a seat to. `open` names the ones this worker opens and hosts.
   */
  | { readonly kind: 'place'; readonly id: number; readonly cells: readonly PlacedCell[]; readonly open: readonly string[] }
  /**
   * GC15 (3): a seat on this worker's road (`from`) walks into `to`, a cell on another worker. The road sends the client `travel`, lets the
   * seat go and says `out` on its port with the walker's motion; the door then points the socket at `to`'s worker (`arrive`).
   */
  | { readonly kind: 'handOut'; readonly from: string; readonly device: string; readonly to: string }
  /** GC15 (3): the seat `handOut` let go on another worker arrives in `to` at `at`: the room hears its `hello` again on the moved socket. */
  | ({ readonly kind: 'arrive'; readonly from: string; readonly to: string; readonly at: ResumeAt; readonly port: MessagePort; readonly hello: ArrayBuffer; readonly motion: MotionSnapshot | null;
      /** MP1.6b: the last command `seq` the source stepped (the entry's `seq` is its save's): the target's queue starts there, so the client's
       *  predictor goes on reconciling. Absent, the queue starts fresh (a 0 here would drop every command a client past 0x8000 sends). */
      readonly commandSeq?: number } & SeatEntry)
  /** GC15 (3): cells on other workers a walker can stand in at their entryways: this worker's road drops its walls round them and crosses into them. */
  | { readonly kind: 'open'; readonly cells: readonly string[] }
  /** ZE9b: the zone entry of a seat frozen at a gate on road `from` is off (no `ready` in time, or the move refused): its body plays on. */
  | { readonly kind: 'thaw'; readonly from: string; readonly device: string }
  | { readonly kind: 'close' }
  /** MEMORY-STRUCTURE STR4: a dev control for this device's seat (DEVSERVER builds only, `devControl.ts`). */
  | { readonly kind: 'dev'; readonly id: number; readonly device: string; readonly message: unknown };
/** One 10 s reading of a worker (E7.8). */
export interface WorkerReading {
  readonly cells: number; readonly awake: number;
  readonly players: number; readonly held: number; readonly ticks: number; readonly ticksPerSecond: number;
  readonly p50: number; readonly p95: number; readonly p99: number; readonly max: number; readonly drops: number;
  readonly rss: number; readonly heap: number; readonly refused: number; readonly dropped: number; readonly frameBytes: number; readonly eventBytes: number;
  /** SERVER-CELLS SC1: this worker thread's own memory beyond its heap, and its event-loop lag in ms (`loopLag`), when it measures them. */
  readonly external?: number; readonly arrayBuffers?: number;
  readonly lag?: { readonly p50: number; readonly p99: number; readonly max: number };
  /** MMO-OBSERVABILITY OB4: this worker thread's GC pauses by kind (`gcPauses`), when it measures them. */
  readonly gc?: GcReading;
  /** SERVER-CELLS SC8: each cell that ticked in this reading, its mean ms per tick (its awake cost; `workerTable`'s weights come from these). */
  readonly cellMs?: Readonly<Record<string, number>>;
  /** WASM-HOST H21 (W26): each cell that ticked, the ms its shard scripts took per tick (mean, p99, max): the server's
   * script budget is p99 ≤ 1 ms per awake cell with 32 players. */
  readonly scriptMs?: Readonly<Record<string, ScriptReading>>;
}
/** One cell's script time per tick over a reading, in ms. */
export interface ScriptReading { readonly mean: number; readonly p99: number; readonly max: number;
  /** guest entries per tick, mean and p99: the calls the script time is spread over */
  readonly calls?: number; readonly callsP99?: number;
  /** the p99 over steady ticks only, and their share: a tick whose thread was on its core for at least 90% of its wall time.
   * On a loaded machine a thread off its core mid-call charges the wait to the script; the box's cores are its own. */
  readonly steadyP99?: number; readonly steadyShare?: number }
/** What a cell tells the worker it runs on. */
export type RoomNews =
  | { readonly kind: 'metric-event'; readonly device: string; readonly metric: RoomGameEvent }
  | {readonly kind:'playtest';readonly row:PlaytestHit}
  | { readonly kind: 'left'; readonly device: string; readonly seats: number }
  | { readonly kind: 'seated'; readonly device: string; readonly body: string; readonly seats: number;readonly admission?:number;readonly checkpoint?:DurableCheckpoint }
  | { readonly kind: 'refused'; readonly device: string; readonly reason: string }
  | { readonly kind: 'recovered'; readonly device: string; readonly seq: number }
  | { readonly kind: 'save'; readonly write: SaveWrite }
  /** MP4.1: a `room` line said here, for the rest of the world. */
  | { readonly kind: 'chat'; readonly line: WorldLine }
  /** GC15: this seat's feet left for cell `to`, standing at `at` in its frame: the door reads their save there and orders the `cross`. */
  | { readonly kind: 'crossing'; readonly device: string; readonly to: string; readonly at: ResumeAt }
  /** ZE9a/b (J352): this road took the seat's `enter` and froze it at `to`'s gate; it arrives at `at` in `to`'s frame, once its page is ready. */
  | { readonly kind: 'entering'; readonly device: string; readonly to: string; readonly at: ResumeAt };
/** ROAD-RESIDENT RR2: what a worker holds in memory: its open cells, whether its road is open, and the strips that road stands on. */
export interface WorkerResident { readonly cells: number; readonly road: boolean; readonly strips: number }
/** What a worker says to the door. */
export type WorkerNews =
  | { readonly kind: 'booted'; readonly ms: number; readonly resident?: WorkerResident; /** GC15 (3): its grid cells whose entryways stand (GC30), for the other workers' roads. */ readonly stands?: readonly string[] }
  /** GC15 (3): a `handOut` that let nothing go (the seat had no live link, or was gone): the crossing is off and the seat stays where it was. */
  | { readonly kind: 'handedOut'; readonly device: string; readonly from: string; readonly out: boolean }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'found'; readonly id: number; readonly held: boolean; readonly spawn: ResumeAt }
  | { readonly kind: 'report'; readonly slug: string; readonly report: ChatReport }
  | { readonly kind: 'reading'; readonly reading: WorkerReading }
  | { readonly kind: 'cell'; readonly slug: string; readonly ms: number }
  | { readonly kind: 'devAnswer'; readonly id: number; readonly answer: DevAnswer }
  | { readonly kind: 'drained' }
  /** SA34a: a `place` order's end: the cells this worker opened, or why it opened none. Its other cells and its road play on either way. */
  | { readonly kind: 'placed'; readonly id: number; readonly opened: readonly string[]; readonly error?: string; readonly resident?: WorkerResident;
    /** QA 11-23-b row 38: the cells it opened whose entryways stand, for the other workers' roads (as `booted` says at boot). */ readonly stands?: readonly string[] }
  /** GC15: a `cross` order's end. Moved, the seat and its link are in `to` (as `body`) and `from` has let it go; else it `stays` in `from`, or neither holds it. */
  | { readonly kind: 'crossed'; readonly device: string; readonly name: string; readonly body: string; readonly from: string; readonly to: string; readonly moved: boolean; readonly stays: boolean }
  | (RoomNews & { readonly slug: string });
