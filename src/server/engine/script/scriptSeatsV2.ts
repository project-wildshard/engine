/** WASM-HOST H20 (W28): the seats a server script sees and their input edges.
 * A script sees up to eight seats of its zone, nearest first; the nearest stays
 * its target, so a script written for one player plays the same with many. Each
 * seat's edges come from the command the room stepped for it this tick. */
import type { NetCommand } from '@wildshard/wire/netCommand';
import { NET_BUTTONS } from '../../../shared/engine/input/netButtons';
import type { SimTickCommand } from '../sim';

/** The most seats one script sees (W28). The module's player bank may hold fewer. */
export const SCRIPT_SEATS_V2 = 8;
/** The input actions a guest reads in an edge row's `action` word. Presses fire
 * once (phase 1); holds give a press when they start and a release (phase 2)
 * when they end; `attack` is a swing or shot start whose x, y are its aim's
 * world direction x and z. The ids are the contract: never renumber one. */
export const SCRIPT_INPUT_ACTIONS_V2: Readonly<Record<'jump' | 'dodge' | 'hover' | 'lock' | 'sprint' | 'crouch' | 'heavy' | 'secondary' | 'attack',number>> = Object.freeze({ jump: 1,dodge: 2,hover: 3,lock: 4,sprint: 5,crouch: 6,heavy: 7,secondary: 8,attack: 9 });
export type ScriptInputActionV2 = keyof typeof SCRIPT_INPUT_ACTIONS_V2;
const PRESSES = [['jump',NET_BUTTONS.jump],['dodge',NET_BUTTONS.dodge],['hover',NET_BUTTONS.hover],['lock',NET_BUTTONS.lock]] as const;
const HOLDS = [['sprint',NET_BUTTONS.sprint],['crouch',NET_BUTTONS.crouch],['heavy',NET_BUTTONS.heavy],['secondary',NET_BUTTONS.secondary]] as const;
/** The furthest a claimed stamp may trail its receipt (the wire's lag window). */
export const SCRIPT_INPUT_LAG_TICKS = 6;

interface Point { readonly x: number; readonly y: number; readonly z: number }
/** One seat as a script sees it. `identity` is the seat's stable player id. */
export interface ScriptSeatV2 { readonly identity: string; readonly position: Point; readonly yaw: number }
/** One input edge, stamped by the server: `receiptTick` is the tick the room
 * stepped the command, `claimedTick` the tick the command names, if any. */
export interface ScriptEdgeV2 {
  readonly player: string; readonly action: ScriptInputActionV2; readonly phase: 1 | 2;
  readonly x: number; readonly y: number; readonly receiptTick: number; readonly claimedTick: number;
}
interface SeatSource { readonly id: string; readonly position: Point; readonly yaw?: number }

/** Up to `limit` seats nearest `at`, nearest first; equal distances order by id. */
export function nearestSeatsV2(players: Iterable<SeatSource>,at: Point,limit: number = SCRIPT_SEATS_V2): ScriptSeatV2[] {
  const rows: { readonly seat: ScriptSeatV2; readonly d: number }[] = [];
  for (const player of players) {
    const { position } = player;
    rows.push({ seat: { identity: player.id,position: { x: position.x,y: position.y,z: position.z },yaw: player.yaw ?? 0 },d: (position.x-at.x)**2+(position.z-at.z)**2 });
  }
  rows.sort((a,b) => a.d-b.d || (a.seat.identity < b.seat.identity ? -1 : a.seat.identity > b.seat.identity ? 1 : 0));
  return rows.slice(0,Math.max(0,limit)).map(row => row.seat);
}

/** The tick a NetCommand claims: its `viewTick`, the low 16 bits of the server
 * tick the client drew, widened against the receipt. A claim outside the lag
 * window, or none (a held copy, a tape command), stamps at the receipt: the
 * stamp is refused, never the input. */
export function claimedTickV2(receiptTick: number,command: SimTickCommand): number {
  if (!('seq' in command) || command.viewTick === 0) return receiptTick;
  const claimed = receiptTick-((receiptTick-command.viewTick)&0xffff);
  return claimed >= receiptTick-SCRIPT_INPUT_LAG_TICKS && claimed >= 0 ? claimed : receiptTick;
}

/** Turns each seat's stepped command into edges. It keeps only each seat's held
 * buttons, so a seat that leaves is forgotten with `forget`. */
export class ScriptSeatEdgesV2 {
  private readonly held = new Map<string,number>();
  /** The edges `player` made with `command` (undefined: it sent none, so its
   * holds end), stamped on the owner's `tick`. `serverTick` is the room's tick
   * the command was stepped on, which a claim is read against; an owner with
   * its own tick count gets the same lag on its own count. */
  read(tick: number,player: string,command: SimTickCommand | undefined,out: ScriptEdgeV2[],serverTick: number = tick): void {
    const claimed = command === undefined ? tick : Math.max(0,tick-(serverTick-claimedTickV2(serverTick,command)));
    const edge = (action: ScriptInputActionV2,phase: 1 | 2,x = 0,y = 0): void => { out.push({ player,action,phase,x,y,receiptTick: tick,claimedTick: claimed }); };
    const buttons = command === undefined ? 0 : 'seq' in command ? command.buttons : simButtons(command);
    for (const [action,bit] of PRESSES) if ((buttons&bit) !== 0) edge(action,1);
    const before = this.held.get(player) ?? 0;
    for (const [action,bit] of HOLDS) if (((buttons^before)&bit) !== 0) edge(action,(buttons&bit) !== 0 ? 1 : 2);
    const holds = HOLDS.reduce((sum,[,bit]) => sum|(buttons&bit),0);
    if (holds === 0) this.held.delete(player); else this.held.set(player,holds);
    const aim = command !== undefined && 'seq' in command ? attackAim(command) : undefined;
    if (aim !== undefined) edge('attack',1,aim.x,aim.z);
  }
  /** Drop every seat not in `present`. */
  keep(present: ReadonlySet<string>): void { for (const id of this.held.keys()) if (!present.has(id)) this.held.delete(id); }
}
function attackAim(command: NetCommand): { readonly x: number; readonly z: number } | undefined {
  const direction = command.attack?.aim.direction;
  return direction === undefined || !Number.isFinite(direction.x) || !Number.isFinite(direction.z) ? undefined : { x: direction.x,z: direction.z };
}
/** A recorded tape command's presses as button bits; tapes hold no sprint or crouch. */
function simButtons(command: Exclude<SimTickCommand,NetCommand>): number {
  return (command.jump === true ? NET_BUTTONS.jump : 0)|(command.dodge === true ? NET_BUTTONS.dodge : 0)|(command.hover === true ? NET_BUTTONS.hover : 0);
}
