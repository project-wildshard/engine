// WASM-HOST H21 (W26): where a cell's tick goes with 32 players in it, for the script budget. One pin boots alone as a
// dedicated room (the door and its cell on this thread, real sockets), 32 bots walk, jump and dodge, and the V8 sampling
// profiler runs for a window. Each sample is put in one bucket: guest Wasm, the script host's own parts (host-port reads,
// observation fill, batch marshalling, reset copies), a native host family by its source folder, or the rest. A reading,
// not a gate: it runs only with WS_SCRIPT_PROFILE=<pin>[,<pin>] and writes tmp/script-profile/<pin>.json.
// oxlint-disable-next-line import/no-nodejs-modules -- the reading is written to disk.
import { mkdirSync, writeFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- the V8 sampling profiler.
import { Session } from 'node:inspector/promises';
import { expect, test } from 'vitest';
import { NET_BUTTONS } from '../src/shared/engine/input/netButtons';
import { roomBench } from './fixtures/dedicated/roomBench';
import { RoomBot } from './fixtures/dedicated/roomBot';

const SEATS = 32, WARM_MS = 6000, PROFILE_MS = Number(process.env['WS_SCRIPT_PROFILE_SECONDS'] ?? 15) * 1000;
const pins = process.env['WS_SCRIPT_PROFILE']?.split(',').filter(slug => slug !== '') ?? [];

interface Node { id: number; callFrame: { functionName: string; url: string }; children?: number[] }
interface Profile { nodes: Node[]; samples: number[]; timeDeltas: number[]; startTime: number; endTime: number }

/** A guest entry: every sample under one of these is script time, as the H21 meter counts it. */
const ENTRY = (frame: Node['callFrame']): boolean =>
  (frame.url.endsWith('/script/moduleV2.ts') && frame.functionName.endsWith('run'))
  || (frame.url.endsWith('/script/decisionModuleV2.ts') && /(?:invoke|rewind)$/u.test(frame.functionName))
  || (frame.url.endsWith('/script/host.ts') && frame.functionName.endsWith('runCall'))
  || (frame.url.endsWith('/script/viewLane.ts') && frame.functionName.endsWith('call'));
const path = (url: string): string => { const at = url.indexOf('/src/'); return at === -1 ? url.replace(/^file:\/\/.*\/node_modules\//u, 'node_modules/') : url.slice(at + 1); };
/** The bucket of one leaf frame. */
function bucket(frame: Node['callFrame']): string {
  const { url, functionName: name } = frame, file = path(url);
  if (url.startsWith('wasm://')) return /rapier|raw|rapier_wasm/iu.test(name) || url.includes('rapier') ? 'physics (rapier wasm)' : `wasm ${url.slice(-8)}`;
  if (name === '(garbage collector)') return 'gc';
  if (name === '(idle)' || name === '(program)' || name === '(root)') return name;
  if (/\/script\/(?:queries|queriesV2)\.ts$/u.test(file) || /ws_read|ws_list/u.test(name)) return 'script: host-port reads';
  if (/\/script\/(?:observationsV2|observationColumnsV2|inputInboxV2)\.ts$/u.test(file)) return 'script: observation fill';
  if (/\/script\/(?:ownedSimBatchV2|simBatchV2|groupStepV2|groupBankV2|decisionModuleV2)\.ts$/u.test(file) || /scriptWireV2|scriptAbiV1|script-abi-ids/u.test(url)) return 'script: batch marshalling';
  if (/rewind/u.test(name) || /\/script\/fixedMemory\.ts$/u.test(file)) return 'script: reset copies';
  if (/\/engine\/script\//u.test(file) || /shard-format|@wildshard\/format/u.test(url)) return `script host: ${file.split('/').at(-1) ?? file}`;
  const game = /^src\/(?:server|shared)\/game\/([^/]+)\//u.exec(file);
  if (game !== null) return `native: ${game[1] ?? ''}`;
  if (file.startsWith('test/') || file.includes('/client/')) return 'bots';
  const engine = /^src\/(?:server|shared)\/engine\/([^/]+)\//u.exec(file);
  if (engine !== null) return `engine: ${engine[1] ?? ''}`;
  if (file.startsWith('src/server/host/')) return 'room and cell host';
  if (file.startsWith('node:') || file === '' ) return 'node internals';
  return file.startsWith('node_modules/') ? `lib: ${file.split('/')[1] ?? ''}` : `other: ${file}`;
}

test.skipIf(pins.length === 0)('script budget profile', { timeout: 3_600_000 }, async () => {
  mkdirSync('tmp/script-profile', { recursive: true });
  for (const slug of pins) {
    const bench = await roomBench({ cells: [slug], workers: 1, seats: SEATS, socketsPerIp: 64, connectsPerMinute: 1000, readingMs: 1000 });
    const bots: RoomBot[] = [], session = new Session();
    try {
      for (let i = 0; i < SEATS; i++) {
        const bot = new RoomBot(bench.url, 'bench', `device:${String(i)}`, `Bot ${String(i)}`, 0, 0, { cell: slug, spawn: true });
        bot.thumb = tick => ({ viewTick: 0, steer: { keyX: 0, keyY: 1, stickX: 0, stickY: 0 }, yaw: (tick + i * 40) / 120, pitch: 0,
          buttons: (tick % 120 === 0 ? NET_BUTTONS.jump : 0) | (tick % 180 === 90 ? NET_BUTTONS.dodge : 0) });
        bots.push(bot);
      }
      const seated = (await Promise.all(bots.map(bot => bot.arrived(60_000)))).filter(Boolean).length;
      await new Promise(resolve => { setTimeout(resolve, WARM_MS); });
      // WS_SCRIPT_PROFILE_OFF=1: the reading alone, with no sampler in the tick
      const sampled = process.env['WS_SCRIPT_PROFILE_OFF'] !== '1';
      if (sampled) { session.connect(); await session.post('Profiler.enable'); await session.post('Profiler.setSamplingInterval', { interval: 100 }); }
      const from = bench.lines.length; if (sampled) await session.post('Profiler.start');
      await new Promise(resolve => { setTimeout(resolve, PROFILE_MS); });
      const { profile } = sampled ? await session.post('Profiler.stop') as unknown as { profile: Profile } : { profile: { nodes: [], samples: [], timeDeltas: [], startTime: 0, endTime: 0 } satisfies Profile };
      const byId = new Map(profile.nodes.map(node => [node.id, node])), parent = new Map<number, number>();
      for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
      const inScript = new Map<number, boolean>();
      const scripted = (id: number): boolean => {
        const known = inScript.get(id); if (known !== undefined) return known;
        const node = byId.get(id), up = parent.get(id);
        const value = node !== undefined && (ENTRY(node.callFrame) || (up !== undefined && scripted(up))); inScript.set(id, value); return value;
      };
      const all = new Map<string, number>(), script = new Map<string, number>(), files = new Map<string, number>(), scriptLines = new Map<string, number>();
      profile.samples.forEach((id, index) => {
        const node = byId.get(id), ms = (profile.timeDeltas[index + 1] ?? 0) / 1000; if (node === undefined) return;
        const name = bucket(node.callFrame); all.set(name, (all.get(name) ?? 0) + ms);
        if (scripted(id)) { script.set(name, (script.get(name) ?? 0) + ms); const line = `${path(node.callFrame.url)}:${String((node as unknown as { callFrame: { lineNumber: number } }).callFrame.lineNumber + 1)} ${node.callFrame.functionName}`; scriptLines.set(line, (scriptLines.get(line) ?? 0) + ms); }
        const file = `${path(node.callFrame.url)} ${node.callFrame.functionName}`; files.set(file, (files.get(file) ?? 0) + ms);
      });
      const windows = bench.lines.slice(from).filter(line => line['at'] === 'worker');
      const sorted = (map: Map<string, number>, top = 60): Record<string, number> => Object.fromEntries([...map].sort((a, b) => b[1] - a[1]).slice(0, top).map(([key, ms]) => [key, Number(ms.toFixed(1))]));
      const row = { slug, seated, profileMs: PROFILE_MS, ticks: PROFILE_MS / 1000 * 60, all: sorted(all), script: sorted(script), scriptLines: sorted(scriptLines, 40), leaves: sorted(files, 80),
        windows: windows.map(line => ({ players: line['players'], cellMs: line['cellMs'], scriptMs: line['scriptMs'], p95: line['p95'], drops: line['drops'] })) };
      if (sampled) writeFileSync(`tmp/script-profile/${slug}.cpuprofile`, JSON.stringify(profile));
      writeFileSync(`tmp/script-profile/${slug}.json`, `${JSON.stringify(row, null, 1)}\n`);
      expect(seated).toBe(SEATS);
    } finally { if (process.env['WS_SCRIPT_PROFILE_OFF'] !== '1') session.disconnect(); for (const bot of bots) bot.drop(); await bench.close(); }
  }
});
