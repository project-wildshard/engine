// ENGINE-BENCHMARKS EB15: the 32-player room tick, as a plain module. `net-bots` (test/fixtures/netBots.ts re-exports it under
// Vitest) and the Node tick bench (test/fixtures/bench/tickEntry.ts, run by src/scripts/bench/tick.mjs in a fresh process per
// run) drive the same loop: 32 players on a real shard, each a NetClient over its own DirectLoopback on the real codec, in one
// SimHost. Only the bots' fingers are fake. Its checks throw plain errors, so it needs no test runner.
// oxlint-disable-next-line import/no-nodejs-modules -- The product is shipped bytes on disk.
import { readFileSync } from 'node:fs';
import type { NetCommand } from '@wildshard/wire/netCommand';
import { diagnosticNow } from '../../src/shared/engine/core/clock';
import { NetClient } from '../../src/client/engine/net/client';
import { NET_BUTTONS } from '../../src/shared/engine/input/netButtons';
import { NetRoom } from '../../src/server/engine/net/room';
import { SimNetWorld } from '../../src/server/engine/net/simWorld';
import type { Rapier } from '../../src/shared/engine/physics/rapier';
import { directLoopback, type DirectLoopback } from '../../src/test/engine/netLoopback';
import { leadPlayer } from '../../src/shared/engine/sim/leadPlayer';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { netTickCommands } from '../../src/shared/host/standalone/netInput';
import { tickCommands } from '../../src/shared/host/tickProtocol';

// P1-E5.2a (MMO-REQUIREMENTS B4, M9): a full room. Tick p95 is the measured number. The ceiling is the sim's own rate: a room
// that cannot hold 60 Hz has already failed.
export const PLAYERS = 32, WARM = 300, TICKS = 1800, TICK_BUDGET_MS = 1000 / 60;

/** What a product folder needs to become a resident world: its decoded product and every asset it names. */
export async function residentInput(directory: string, rapier: Rapier): Promise<Parameters<typeof createNativeHeadlessResident>[0]> {
  const product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  return { shard: product.shardfile, assets, rapier, product };
}
/** `world` as a cell's room opens it (MP1.2: `{ room: true, near }` runs the seats' held arms, as the box does). */
export async function residentAt(directory: string, rapier: Rapier, world?: Parameters<typeof createNativeHeadlessResident>[2]): Promise<NativeHeadlessResident> {
  return createNativeHeadlessResident(await residentInput(directory, rapier), undefined, world);
}
export interface Bot { readonly id: string; readonly client: NetClient; readonly link: DirectLoopback }
/** A wandering, jumping, dodging, occasionally swinging thumb, from a fixed sequence so a run repeats. */
export function input(index: number, tick: number, target: string | undefined): Omit<NetCommand, 'seq'> {
  const yaw = index * 0.9 + tick / (90 + index), keyY = tick % 240 < 200 ? 1 : 0, phase = (tick + index * 17) % 300;
  const buttons = (keyY === 1 ? NET_BUTTONS.sprint : 0) | (phase === 40 ? NET_BUTTONS.jump : 0) | (phase === 130 ? NET_BUTTONS.dodge : 0);
  return { viewTick: 0, steer: { keyX: 0, keyY, stickX: 0, stickY: 0 }, yaw, pitch: 0, buttons,
    ...(phase === 200 && target !== undefined ? { attack: { targetId: target, aim: { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } } } } : {}) };
}
export const percentile = (sorted: readonly number[], at: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * at))] ?? Infinity;

/** A check of the room's own facts; a failed one throws, under a test runner or not. */
function check(ok: boolean, message: string): void { if (!ok) throw new Error(message); }

export interface RoomRun { tierSkipsPerFrame: number; p50: number; p95: number; p99: number; max: number; creatures: number; downPerClient: number; rowsSeen: number; moved: number;
  /** EB15: every timed tick's milliseconds, in order, and every byte every bot sent and heard over the whole run. */
  samples: number[]; wireBytes: number }
/** `warm` and `ticks` default to the room proof's 300 and 1,800; the bench's `--smoke` runs fewer. */
export function run(live: NativeHeadlessResident, { warm = WARM, ticks: timed = TICKS }: { warm?: number; ticks?: number } = {}): RoomRun {
  const { host } = live, world = new SimNetWorld(host), spawn = leadPlayer(host).position, bots: Bot[] = [];
  const room = new NetRoom({ world, step: inputs => {
    const [lead, ...others] = inputs, commands = new Map<string, NetCommand>();
    for (const other of others) if (other.command !== null) commands.set(other.player, other.command);
    live.step(tickCommands([{ source: 'bots', commands: netTickCommands(lead?.command ?? null, lead?.acts ?? []) }], 8), commands);
  } });
  for (let index = 0; index < PLAYERS; index++) {
    const angle = index / PLAYERS * Math.PI * 2, at = { x: spawn.x + Math.cos(angle) * 3, y: spawn.y, z: spawn.z + Math.sin(angle) * 3 };
    const player = index === 0 ? leadPlayer(host) : host.addPlayer(`bot:${String(index)}`, at), link = directLoopback(), client = new NetClient(link.client);
    room.join(link.server, world.playerOf(player.id)); client.hello(); link.pump();
    bots.push({ id: player.id, client, link });
  }
  room.open(); for (const bot of bots) bot.link.pump();
  const starts = bots.map(bot => host.players.get(bot.id)?.position.clone()), ticks: number[] = [], target = [...host.entities.keys()][0];
  let down = 0;
  for (let tick = 0; tick < warm + timed; tick++) {
    bots.forEach((bot, index) => { bot.client.command(input(index, tick, target)); bot.client.flush(); bot.link.pump(); });
    const started = diagnosticNow(); room.tick(); const ms = diagnosticNow() - started;
    if (tick === warm) down = bots.reduce((sum, bot) => sum + bot.link.client.stats.recvBytes, 0);
    for (const bot of bots) bot.link.pump();
    if (tick >= warm) ticks.push(ms);
  }
  const sorted = ticks.slice().sort((a, b) => a - b), seconds = timed / 60;
  const moved = bots.filter((bot, index) => { const start = starts[index], now = host.players.get(bot.id)?.position; return start !== undefined && now !== undefined && now.distanceTo(start) > 1; }).length;
  bots.forEach(bot => {
    const { latest } = bot.client, player = host.players.get(bot.id);
    check(bot.client.dropped === 0, `${bot.id} dropped ${String(bot.client.dropped)} frames`);
    if (latest === null || player === undefined) throw new Error('No frame');
    check(Object.is(bot.client.owner(latest)['px'], player.position.x), `${bot.id} holds its own px`);
  });
  const last = bots.at(-1)?.client.latest;
  check(room.admission.refused === 0, `the room refused ${String(room.admission.refused)} commands`);
  // P1-E5.2c: what a client holds for a far creature is an old row, but a true one: it trails by what the body covers between sends.
  for (const bot of bots) {
    const frame = bot.client.latest, player = host.players.get(bot.id);
    if (frame === null || player === undefined) throw new Error('No frame');
    for (const entity of bot.client.entities.values()) {
      const sim = host.entities.get(entity.id), fields = bot.client.fields(frame, entity.handle);
      if (sim === undefined || fields === null) continue;
      const off = Math.hypot(Number(fields['x']) - sim.position.x, Number(fields['z']) - sim.position.z), limit = sim.position.distanceTo(player.position) > 59 ? 1.5 : 0.5;
      check(off < limit, `${bot.id} on ${entity.id}: expected ${String(off)} to be less than ${String(limit)}`);
    }
  }
  const wireBytes = bots.reduce((sum, bot) => sum + bot.link.client.stats.sentBytes + bot.link.client.stats.recvBytes, 0);
  return { tierSkipsPerFrame: room.stats.tierSkips / room.stats.frames, p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95), p99: percentile(sorted, 0.99), max: sorted.at(-1) ?? Infinity, creatures: host.entities.size,
    downPerClient: (bots.reduce((sum, bot) => sum + bot.link.client.stats.recvBytes, 0) - down) / PLAYERS / seconds, rowsSeen: last === null || last === undefined ? 0 : last.rows.size, moved, samples: ticks, wireBytes };
}
