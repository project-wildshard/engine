// WASM-HOST H20 (W28): a server script sees up to eight seats of its cell, nearest first, and their input edges.
// The nearest seat stays its target, so a script written for one player plays the same with many.
import type { NetCommand } from '@wildshard/wire/netCommand';
import { expect, test } from 'vitest';
import { NetClient } from '../src/client/engine/net/client';
import { NetRoom } from '../src/server/engine/net/room';
import { SimNetWorld } from '../src/server/engine/net/simWorld';
import { ScriptSeatEdgesV2, SCRIPT_INPUT_ACTIONS_V2, claimedTickV2, nearestSeatsV2, type ScriptEdgeV2 } from '../src/server/engine/script/scriptSeatsV2';
import { NET_BUTTONS } from '../src/shared/engine/input/netButtons';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { directLoopback } from '../src/test/engine/netLoopback';
import { scriptOrdinalV2 } from '../src/server/engine/script/scriptStagger';
import { spawnV2Cell } from './fixtures/spawnV2Cell';

const still: Omit<NetCommand, 'seq' | 'viewTick'> = { steer: { keyX: 0, keyY: 0, stickX: 0, stickY: 0 }, yaw: 0, pitch: 0, buttons: 0 };

test('edges: presses fire once, holds press and release, an attack carries its aim, a claim outside the window stamps at receipt', () => {
  const edges = new ScriptSeatEdgesV2(), out: ScriptEdgeV2[] = [];
  const command = (buttons: number, extra: Partial<NetCommand> = {}): NetCommand => ({ ...still, seq: 1, viewTick: 0, buttons, ...extra });
  edges.read(100, 'a', command(NET_BUTTONS.jump | NET_BUTTONS.sprint), out);
  edges.read(101, 'a', command(NET_BUTTONS.sprint), out);
  edges.read(102, 'a', command(0, { attack: { aim: { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0.6, y: 0, z: 0.8 } } } }), out);
  expect(out.map(row => [row.action, row.phase, row.receiptTick])).toEqual([['jump', 1, 100], ['sprint', 1, 100], ['sprint', 2, 102], ['attack', 1, 102]]);
  expect(out[3]).toMatchObject({ x: 0.6, y: 0.8 });
  edges.read(103, 'a', command(NET_BUTTONS.crouch), out); edges.read(104, 'a', undefined, out);
  expect(out.slice(4).map(row => [row.action, row.phase])).toEqual([['crouch', 1], ['crouch', 2]]);
  // viewTick is the low 16 bits of the server tick the client drew
  expect(claimedTickV2(70_000, command(0, { viewTick: (70_000 - 4) & 0xffff }))).toBe(69_996);
  expect(claimedTickV2(70_000, command(0, { viewTick: (70_000 - 7) & 0xffff }))).toBe(70_000);
  expect(claimedTickV2(70_000, command(0, { viewTick: (70_000 + 1) & 0xffff }))).toBe(70_000);
  // an owner on its own tick count keeps the claim's lag
  out.length = 0; edges.read(10, 'b', command(NET_BUTTONS.dodge, { viewTick: 500 - 3 }), out, 500);
  expect(out[0]).toMatchObject({ action: 'dodge', receiptTick: 10, claimedTick: 7 });
  expect(Object.values(SCRIPT_INPUT_ACTIONS_V2)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(nearestSeatsV2([{ id: 'far', position: { x: 9, y: 0, z: 0 } }, { id: 'near', position: { x: 1, y: 0, z: 0 } }], { x: 0, y: 0, z: 0 }, 1).map(row => row.identity)).toEqual(['near']);
});

// state: 0 player rows, 1 rows that are not the target, 2 edges by whom (1 the target's, 100 another's), 3 last action,
// 4 last edge's absolute tick, 5 last phase
const PROGRAM = `import * as ws from './sdk/as/wsV2';export function onBinding():void{
  ws.setState(0,f64(ws.count(7)));let others=0;for(let i=0;i<ws.count(7);i++)if(ws.playerHandle(i)!=ws.player())others++;ws.setState(1,f64(others));
  let who=ws.state(2);for(let i=0;i<ws.count(8);i++){who+=ws.edgeWord(i,0)==ws.player()?1.0:100.0;ws.setState(3,f64(ws.edgeWord(i,1)));ws.setState(4,ws.absoluteTick(ws.edgeWord(i,2)));ws.setState(5,f64(ws.edgeWord(i,3)));}
  ws.setState(2,who);
}`;
const NAMES = ['rows', 'others', 'who', 'action', 'at', 'phase'] as const;
const cell = async () => { const made = await spawnV2Cell(PROGRAM, NAMES), runner = made.runners[0]; if (runner === undefined) throw new Error('No runner'); return { ...made, runner, state: () => made.state() }; };

test('two seats in one cell: each is its own player row, each edge reaches the guest stamped in the window, a seat that leaves throws nothing', async () => {
  const { host, runner, state } = await cell();
  try {
    const world = new SimNetWorld(host), lead = leadPlayer(host), second = host.addPlayer('seat:2', { x: 3, y: 0, z: 9 });
    lead.position.set(3, lead.position.y, 5); // the lead stands nearest the boar: the target
    const room = new NetRoom({ world, step: inputs => {
      const commands = new Map<string, NetCommand>();
      for (const row of inputs) if (row.command !== null) commands.set(row.player, row.command);
      host.step(commands);
    } });
    const ours = directLoopback(), theirs = directLoopback(), own = new NetClient(ours.client), other = new NetClient(theirs.client);
    room.join(ours.server, world.playerOf(lead.id)); room.join(theirs.server, world.playerOf(second.id));
    for (const [client, link] of [[own, ours], [other, theirs]] as const) { client.hello(); link.pump(); }
    room.open(); ours.pump(); theirs.pump();
    const tick = (lead: number, them: number): void => {
      own.command({ ...still, buttons: lead }); other.command({ ...still, buttons: them });
      own.flush(); other.flush(); ours.pump(); theirs.pump(); room.tick(); ours.pump(); theirs.pump();
    };
    // the guest runs on a due tick (every sixth) and its state commits at the next step
    const phase = scriptOrdinalV2('seats') % 6, due = (): boolean => (runner.host.snapshot().tick - phase) % 6 === 0;
    const settle = (): void => { do tick(0, 0); while (!due()); tick(0, 0); };
    settle();
    expect(state()).toMatchObject({ rows: 2, others: 1, who: 0 });
    tick(0, NET_BUTTONS.jump); const pressed = runner.host.snapshot().tick; // the second seat presses JUMP
    tick(NET_BUTTONS.dodge, 0); const dodged = runner.host.snapshot().tick; // then the target dodges
    settle();
    expect(state().who).toBe(101); // one edge each, each from its own row
    expect(state()).toMatchObject({ action: SCRIPT_INPUT_ACTIONS_V2.dodge, phase: 1 });
    expect(state().at).toBeLessThanOrEqual(dodged); expect(state().at).toBeGreaterThanOrEqual(dodged - 6); expect(pressed).toBeLessThan(dodged);
    // the second seat presses, then leaves before the guest runs: its edge goes with it
    tick(0, NET_BUTTONS.jump);
    theirs.client.close('left'); theirs.pump(); host.removePlayer(second.id);
    expect(settle).not.toThrow();
    expect(state()).toMatchObject({ rows: 1, others: 0, who: 101 });
    expect(runner.failure).toBeNull();
    room.dispose();
  } finally { host.dispose(); }
});

test('one seat: the guest sees the same as a script never told its seats', async () => {
  const told = await cell(), alone = await cell();
  try {
    alone.runner.seats = () => undefined; // the old path: one synthetic player at the frame's point
    for (let step = 0; step < 30; step++) { told.host.step(); alone.host.step(); }
    expect(told.state()).toEqual(alone.state());
    expect(told.state()).toMatchObject({ rows: 1, others: 0, who: 0 });
    expect(told.runner.host.snapshot().tick).toBe(30);
  } finally { told.host.dispose(); alone.host.dispose(); }
});
