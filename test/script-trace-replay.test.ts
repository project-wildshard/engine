// WASM-HOST H17 (W13, W22): the same admitted bytes give the same sim and projection outputs on V8 and JavaScriptCore.
// A dedicated room (the door and its cell on this thread, real sockets) seats two players on a pin whose v2 guests run
// on the server, with the script trace armed (`scriptTrace.ts`); each traced call is then replayed from the admitted
// bytes alone in Node and in headless WebKit, and every memory hash and fuel remainder must equal the cell's.
// `WS_SCRIPT_TRACE=<file>[,<file>]` replays traces a local replica of the release bundle wrote instead
// (`mmo-bots.mjs replica --script-trace`). Main's ci installs Chromium only, so the WebKit half runs where WebKit is.
// oxlint-disable-next-line import/no-nodejs-modules -- The trace files and the WebKit check are on this disk.
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { build } from 'vite';
import { webkit } from '../src/scripts/browser-playwright.mjs';
import { armScriptTrace, takeScriptTrace, type ScriptTraceV2 } from '../src/shared/engine/script/scriptTrace';
import { replayScriptTraceV2, type ReplayedTraceV2 } from './fixtures/script/scriptTraceReplay';
import { roomBench, type RoomBench } from './fixtures/dedicated/roomBench';
import { RoomBot } from './fixtures/dedicated/roomBot';

const CELL = 'nalati-grasslands', HAVE_WEBKIT = existsSync(webkit.executablePath());
let bench: RoomBench | null = null, traces: { readonly name: string; readonly trace: ScriptTraceV2 }[] = [];

/** What a replay must equal: the cell's own hashes and fuel. */
const recorded = (trace: ScriptTraceV2): ReplayedTraceV2 => ({ modules: trace.modules.map(row => ({ hash: row.hash, image: row.image,
  calls: row.calls.map(call => ({ before: call.before, after: call.after, remaining: call.remaining })) })) });

beforeAll(async () => {
  const files = process.env['WS_SCRIPT_TRACE']?.split(',').filter(file => file !== '') ?? [];
  if (files.length > 0) { traces = files.map(file => ({ name: file, trace: JSON.parse(readFileSync(file, 'utf8')) as ScriptTraceV2 })); return; }
  armScriptTrace(60);
  const bots: RoomBot[] = [];
  try {
    bench = await roomBench({ cells: [CELL], workers: 1 });
    for (const seat of ['a', 'b']) {
      const bot = new RoomBot(bench.url, 'bench', `device:${seat}`, seat.toUpperCase(), 0, 0, { cell: CELL, spawn: true });
      bot.thumb = tick => ({ viewTick: 0, steer: { keyX: 0, keyY: 1, stickX: 0, stickY: 0 }, yaw: tick / 90 + (seat === 'a' ? 0 : Math.PI), pitch: 0, buttons: 0 });
      bots.push(bot);
    }
    for (const bot of bots) expect(await bot.arrived(60_000)).toBe(true);
    await new Promise(resolve => { setTimeout(resolve, 4000); });
  } finally {
    traces = [{ name: `${CELL} room`, trace: takeScriptTrace() }];
    for (const bot of bots) bot.drop();
  }
}, 180_000);
afterAll(async () => { await bench?.close(); });

test('the cell traced v2 guest calls with two seats', () => {
  for (const { name, trace } of traces) {
    expect(trace.modules.length, `${name}: modules`).toBeGreaterThan(0);
    expect(trace.modules.reduce((sum, row) => sum + row.calls.length, 0), `${name}: calls`).toBeGreaterThan(0);
  }
});

test('Node replays every traced call to the same bytes', async () => {
  for (const { name, trace } of traces) expect(await replayScriptTraceV2(trace), name).toEqual(recorded(trace));
}, 120_000);

test.skipIf(!HAVE_WEBKIT)('headless WebKit replays every traced call to the same bytes', async () => {
  const out = await build({ configFile: false, logLevel: 'silent', build: { write: false, minify: false,
    lib: { entry: 'test/fixtures/script/scriptTraceReplay.ts', name: 'ScriptTraceReplay', formats: ['iife'], fileName: () => 'replay.js' } } });
  const result = Array.isArray(out) ? out[0] : out;
  if (result === undefined || !('output' in result)) throw new Error('vite returned a watcher');
  const code = result.output.find(chunk => chunk.type === 'chunk')?.code;
  if (code === undefined) throw new Error('Missing replay bundle');
  const browser = await webkit.launch({ headless: true });
  try {
    const page = await browser.newPage();
    // localhost is a secure context, so WebKit's crypto.subtle is there; the page never reaches the network
    await page.route('http://localhost/replay', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>replay</title>' }));
    await page.goto('http://localhost/replay');
    await page.addScriptTag({ content: code });
    for (const { name, trace } of traces) {
      const replayed = await page.evaluate(async input =>
        (globalThis as unknown as { ScriptTraceReplay: { replayScriptTraceV2: typeof replayScriptTraceV2 } }).ScriptTraceReplay.replayScriptTraceV2(input), trace);
      expect(replayed, `${name} in WebKit`).toEqual(recorded(trace));
    }
  } finally { await browser.close(); }
}, 180_000);
