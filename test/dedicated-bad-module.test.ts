// WASM-HOST H24 (MMO audit M10): one bad module stops only itself. One worker runs two cells, as on the box, the same code
// `cellWorker.ts` runs over a real MessageChannel. Cell A hosts the fixture module four times, failing every tick a
// different way: it traps, it writes invalid output, it names a retired actor, it spends its whole fuel. It also asks a
// return program that refuses every request. Each is disabled after three strikes; both cells tick on and the worker
// never says `failed`. Before H24 the retired actor and the return program each ended the worker, and with it the process
// (Q77). W2: the two cells' return programs hold separate memories, where a page's stateless modules share one. H24b adds
// the last two: a caller reading a channel its module never wrote, and a v2 spawn script whose actor retired under it.
import { afterEach, expect, test, vi } from 'vitest';
import { NetClient } from '../src/client/engine/net/client';
import { runCells } from '../src/server/host/dedicated/cellHost';
import type { WorkerNews } from '../src/server/host/dedicated/cellProtocol';
import type { DedicatedRoom } from '../src/server/host/dedicated/dedicatedRoom';
import { SCRIPT_STRIKES } from '../src/shared/engine/script/scriptFault';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { directLoopback, type DirectLoopback } from '../src/test/engine/netLoopback';
import { BAD_MODES, badModuleBytes, badOwner, retiringSpawn, type BadMode, type BadOwner } from './fixtures/badModules';
import { folderInput } from './fixtures/dedicated/roomBench';
import { GAMEPLAY_SLICE } from './fixtures/gameplaySlice';
import { lendLiveNalati, liveRiding } from './fixtures/livePlains';
import type { Scope } from '../src/shared/engine/app/scope';

const A = 'driftwood-isle', B = 'nalati-grasslands';
const stops: (() => void)[] = [];
afterEach(() => { for (const stop of stops.splice(0)) stop(); });

/** WASM-HOST H13: the riding guest on its ABI v2 module, lent from the pin to the cell that runs it. */
function legacyApproach(scope: Scope): unknown { lendLiveNalati(scope); return liveRiding.approach; }

test('one bad module in one cell is disabled after three strikes while both cells and their worker play on', { timeout: 150_000 }, async () => {
  const bytes = await badModuleBytes(), news: WorkerNews[] = [], rooms = new Map<string, DedicatedRoom>(), links: DirectLoopback[] = [];
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = (event: MessageEvent<WorkerNews>): void => { news.push(event.data); };
  const worker = runCells(port2 as never, { slugs: [A, B], build: 'h24', bootId: () => 'h24', load: () => folderInput(GAMEPLAY_SLICE), memory: () => process.memoryUsage(),
    booted: (slug, room) => { rooms.set(slug, room); } });
  const pump = setInterval(() => { for (const link of links) link.pump(); }, 20);
  stops.push(() => { clearInterval(pump); worker.dispose(); port1.close(); });
  await vi.waitFor(() => { expect(news.map(row => row.kind)).toContain('booted'); }, { timeout: 120_000, interval: 50 });
  const a = rooms.get(A), b = rooms.get(B);
  if (a === undefined || b === undefined) throw new Error('A cell did not open');

  // W2: the same stateless module in two shards' cells on one worker holds two memories
  const program = ReturnProgram.native(a.host, legacyApproach(a.host.scope)), twin = ReturnProgram.native(b.host, legacyApproach(b.host.scope));
  expect(program).not.toBe(twin); expect(program.memory).not.toBe(twin.memory);

  const owners = new Map<BadMode, BadOwner>();
  for (const mode of Object.keys(BAD_MODES) as BadMode[]) {
    const owner = badOwner(bytes, mode); owners.set(mode, owner);
    a.host.onStep(`h24.${mode}`, () => { owner.step(); });
  }
  // An observation the guest reads and nobody sends: refused inside the guest, every tick
  a.host.onStep('h24.return', () => { program.project('select', {}); });
  // H24b: a caller reads a channel the module never wrote (select writes index and active, never attempts), as the riding
  // population reads `attempts` of its begin signal
  const quiet = ReturnProgram.native(a.host, legacyApproach(a.host.scope)), observed = { count: 0, px: 0, py: 0, pz: 0, bonded: 0, argymaq: 0 };
  a.host.onStep('h24b.channel', () => { quiet.need(quiet.project('select', observed, undefined, []), 'attempts'); });
  // H24b: a v2 spawn script whose actor its roster retires, stepped from inside cell A's tick
  const spawn = await retiringSpawn(); stops.push(() => { spawn.host.dispose(); });
  let spawnTicks = 0;
  a.host.onStep('h24b.spawn', () => { spawn.host.advance(1/60); if (++spawnTicks === 30) spawn.retire(); });

  // A seat in each cell wakes it: a cell with nobody in it takes no ticks
  for (const [slug, room] of [[A, a], [B, b]] as const) {
    const link = directLoopback(), client = new NetClient(link.client);
    room.seat({ device: slug, name: slug, body: `p.${slug}`, doc: null, seq: 0 }, link.server, () => { client.hello('h24', { player: slug, name: slug }); link.pump(); });
    link.pump(); links.push(link);
  }
  await vi.waitFor(() => { expect(a.taken > 0 && b.taken > 0).toBe(true); }, { timeout: 10_000, interval: 20 });
  const from = { a: a.host.state.tick, b: b.host.state.tick };

  await vi.waitFor(() => {
    for (const owner of owners.values()) expect(owner.batch.disabled).toBe(true);
    expect(program.disabled).toBe(true); expect(quiet.disabled).toBe(true); expect(spawn.failures()).toBe(SCRIPT_STRIKES);
  }, { timeout: 10_000, interval: 20 });
  // A second of play after the last strike
  const disabledAt = { a: a.host.state.tick, b: b.host.state.tick };
  await vi.waitFor(() => { expect(a.host.state.tick - disabledAt.a).toBeGreaterThanOrEqual(60); expect(b.host.state.tick - disabledAt.b).toBeGreaterThanOrEqual(60); }, { timeout: 10_000, interval: 20 });

  expect(news.filter(row => row.kind === 'failed')).toEqual([]);
  for (const [mode, owner] of owners) expect({ mode, failures: owner.batch.failures }).toEqual({ mode, failures: SCRIPT_STRIKES });
  expect(program.strikes).toBe(SCRIPT_STRIKES); expect(quiet.strikes).toBe(SCRIPT_STRIKES);
  expect(spawn.runner.failure).toBe('Retired v2 actor identity'); expect(spawn.calls()).toBeGreaterThan(0);
  expect(a.host.state.tick - from.a).toBeGreaterThan(60); expect(b.host.state.tick - from.b).toBeGreaterThan(60);
  // B never heard of A's module; A's other steps ran every tick
  expect(b.host.scriptFaults).toBe(0); expect(a.host.scriptFaults).toBeGreaterThanOrEqual(SCRIPT_STRIKES);
});
