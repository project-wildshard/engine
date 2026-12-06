// WASM-HOST H2b, the page half: the same charged / executed reading as src/scripts/wasm-fuel-ratio.ts for the v2 modules
// only a page runs (view programs and `.page` projections). It bundles test/fixtures/v2Meter.ts into an init script that
// swaps every shipped v2 module for its counting build before the game's own code runs, enters each zone the way a
// player does (zone-entry.mjs) on a running `pnpm dev`, plays it idle for `--seconds`, and prints the table.
//
//   node src/scripts/dev.mjs --shard nalati-grasslands --saves memory --no-watch --port 4462   (in the background)
//   node --import ./src/scripts/bake-loader.mjs src/scripts/wasm-fuel-ratio-page.ts --base=http://127.0.0.1:4462 \
//     --zones=nalati-grasslands,driftwood-isle,nine-dragon-stack [--seconds=60] [--costs=split|path] [--out=<file.json>]
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { admitScriptV2 } from '@wildshard/format/scriptAdmissionV2';
import { chromium } from './browser-playwright.mjs';
import { KEYCHAIN_ARGS } from './.kit/chromium-keychain.mjs';
import { enterZone } from './zone-entry.mjs';
import type { V2Call } from '../../test/fixtures/v2Meter.ts';

const root = resolve(import.meta.dirname, '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map((s) => { const m = /^--(base|zones|seconds|out|split|costs)=(.+)$/u.exec(s); if (!m?.[1] || m[2] === undefined) throw new Error(`Unknown argument ${s}`); return [m[1], m[2]]; }));
const base = args['base'] ?? 'http://127.0.0.1:4462', zones = (args['zones'] ?? 'nalati-grasslands').split(','), seconds = Number(args['seconds'] ?? 60);
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const modules: Record<string, number[]> = {}, rows = new Map<string, { product: string; lane: string }>();
for (const slug of readdirSync(join(root, 'out')).sort()) {
  const wasm = join(root, 'out', slug, 'blobs/wasm');
  if (!existsSync(wasm)) continue;
  for (const name of readdirSync(wasm)) {
    const bytes = Uint8Array.from(readFileSync(join(wasm, name)));
    let lane: string; try { lane = admitScriptV2(bytes).lane; } catch { continue; }
    const hash = sha256(bytes); modules[hash] = [...bytes];
    if (!rows.has(hash)) rows.set(hash, { product: slug, lane });
  }
}
const dist = join(root, 'tmp/wasm-fuel-ratio-page');
mkdirSync(dist, { recursive: true });
await build({ configFile: false, root, publicDir: false, logLevel: 'warn', build: { outDir: dist, emptyOutDir: true, minify: false, target: 'es2022',
  lib: { entry: join(root, 'test/fixtures/v2Meter.ts'), formats: ['iife'], name: 'WasmMeter', fileName: () => 'meter.js' } } });
const init = `${readFileSync(join(dist, 'meter.js'), 'utf8')}
const lanes = ${JSON.stringify(Object.fromEntries([...rows].map(([hash, row]) => [hash, row.lane])))}, costs = ${JSON.stringify(args['costs'] ?? (args['split'] === '1' ? 'split' : ''))};
globalThis.__v2meter = WasmMeter.meterV2(new Map(Object.entries(${JSON.stringify(modules)}).map(([k, v]) => [k, Uint8Array.from(v)])),
  costs === 'split' ? () => WasmMeter.v2SplitCosts : costs === 'path' ? key => WasmMeter.v2LaneCosts(lanes[key]) : undefined);`;

const browser = await chromium.launch({ args: [...KEYCHAIN_ARGS, '--use-angle=metal', '--ignore-gpu-blocklist'] });
const calls = new Map<string, V2Call[]>();
try {
  for (const zone of zones) {
    const context = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
    await context.addInitScript(init);
    const page = await context.newPage();
    page.on('pageerror', (e) => { console.error(`${zone}: ${e.message}`); });
    await enterZone(page, { zone, base });
    // a fresh tab is asked for a name first: skip it, as a player may
    await page.getByRole('button', { name: /skip/iu }).click({ timeout: 60_000 }).catch(() => undefined);
    await page.waitForTimeout(seconds * 1000);
    await page.screenshot({ path: join(dist, `${zone}.jpg`), quality: 60 });
    const read = await page.evaluate(() => [...(Reflect.get(globalThis, '__v2meter') as { calls: Map<string, V2Call[]> }).calls]);
    for (const [hash, log] of read) calls.set(hash, [...calls.get(hash) ?? [], ...log]);
    console.info(`${zone}: ${read.reduce((sum, [, log]) => sum + log.length, 0)} calls`);
    await context.close();
  }
} finally { await browser.close(); }

const pct = (values: readonly number[], q: number): number => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0; };
const table = [...rows].map(([hash, row]) => {
  const log = calls.get(hash) ?? [], work = log.filter(call => call.entry !== 'ws_init' && !call.trapped && call.executed > 0);
  const ratios = work.map(call => call.charged / call.executed), charged = work.reduce((sum, call) => sum + call.charged, 0), executed = work.reduce((sum, call) => sum + call.executed, 0);
  return { product: row.product, module: hash.slice(0, 8), lane: row.lane, calls: work.length, traps: log.filter(call => call.trapped).length,
    ratio: executed > 0 ? charged / executed : null, min: ratios.length > 0 ? Math.min(...ratios) : 0, p50: pct(ratios, 0.5), p99: pct(ratios, 0.99), max: ratios.length > 0 ? Math.max(...ratios) : 0,
    chargedP99: pct(work.map(call => call.charged), 0.99), executedP99: pct(work.map(call => call.executed), 0.99),
    /** fuel charges run per 1,000 instructions executed: what a finer split would add to */
    chargesPerK: executed > 0 ? work.reduce((sum, call) => sum + call.charges, 0) / executed * 1000 : 0 };
});
for (const row of table) console.info([row.product.padEnd(18), row.module, row.lane.padEnd(7), String(row.calls).padStart(6), String(row.traps).padStart(3),
  row.ratio === null ? '   -  ' : row.ratio.toFixed(2).padStart(6), row.min.toFixed(2).padStart(6), row.p50.toFixed(2).padStart(6), row.p99.toFixed(2).padStart(6), row.max.toFixed(2).padStart(6),
  String(row.chargedP99).padStart(8), String(row.executedP99).padStart(8), row.chargesPerK.toFixed(1).padStart(6)].join(' '));
if (args['out'] !== undefined) writeFileSync(resolve(args['out']), `${JSON.stringify({ zones, seconds, table }, null, 2)}\n`);
