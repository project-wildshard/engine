// WASM-HOST H0: the Wasm boundary bench (src/client/engine/calibrate/wasm.ts) on one device, without the calibration's
// GPU sweep or preheat. It reads every installed pin's shipped v1 decision and v2 modules (out/<slug>, from
// `node src/scripts/pins.ts install`), builds calibration/wasm.html with Vite, serves it cross-origin isolated (µs timers)
// with each module's bytes, and waits for the page to post its reading.
//
//   node --import ./src/scripts/bake-loader.mjs src/scripts/wasm-bench.ts --device=chromium|webkit|simulator --out=<file.json>
//
// chromium and webkit are Playwright's headless builds (muted, mock keychain). simulator opens the page in the booted
// Simulator's Safari: run it inside `src/scripts/sim-lane.sh run wildshard-iphone …`, which sets $SIM_UDID and shuts the
// device down after. The reading carries the engine sha, each module's sha256 and the browser's user agent.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { build } from 'vite';
import { rapierAlias } from '../../vite/rapier.ts';
import { loadHeadlessFolder } from '../server/host/headlessFolder.ts';
import { productCalibrationRows } from '../client/game/shardfile/calibrationRows.ts';
import { chromium, webkit } from './browser-playwright.mjs';
import { KEYCHAIN_ARGS } from './.kit/chromium-keychain.mjs';
import type { CalibrationScript } from '../client/engine/calibrate/wasm.ts';

const root = resolve(import.meta.dirname, '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map((s) => { const m = /^--(device|out|timeout)=(.+)$/u.exec(s); if (!m?.[1] || m[2] === undefined) throw new Error(`Unknown argument ${s}`); return [m[1], m[2]]; }));
const device = args['device'] ?? 'chromium';
if (!['chromium', 'webkit', 'simulator'].includes(device)) throw new Error(`Unknown device ${device}`);
const out = resolve(args['out'] ?? join(root, 'tmp/wasm-bench', `${device}.json`));
const timeoutMs = Number(args['timeout'] ?? 900) * 1000;
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

// The shipped modules, from the installed pins.
const rows: CalibrationScript[] = [];
for (const slug of readdirSync(join(root, 'out')).sort()) {
  if (!existsSync(join(root, 'out', slug, 'shard.json'))) continue;
  try { rows.push(...await productCalibrationRows(slug, await loadHeadlessFolder(join(root, 'out', slug)))); }
  catch (error) { rows.push({ product: slug, script: '', module: '', bytes: new Uint8Array(0), states: 0, params: 0, error: error instanceof Error ? error.message : String(error) }); }
}
// Each v2 projection module's shipped host row (the first JSON object in its product that names its hash as `artifact`).
const projections = new Map<string, unknown>();
const visit = (value: unknown): void => {
  if (value === null || typeof value !== 'object') return;
  const artifact: unknown = Reflect.get(value, 'artifact'), hash: unknown = artifact !== null && typeof artifact === 'object' ? Reflect.get(artifact, 'hash') : undefined;
  if (typeof hash === 'string' && Array.isArray(Reflect.get(value, 'signals')) && !projections.has(hash)) projections.set(hash, value);
  for (const child of Object.values(value)) visit(child);
};
const jsonFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? jsonFiles(join(dir, e.name)) : e.name.endsWith('.json') ? [join(dir, e.name)] : []);
for (const slug of new Set(rows.filter(row => row.lane === 'project').map(row => row.product))) {
  for (const file of jsonFiles(join(root, 'out', slug))) { try { visit(JSON.parse(readFileSync(file, 'utf8'))); } catch { /* not JSON data */ } }
}
const modules = rows.map((row, i) => { const sha256 = createHash('sha256').update(row.bytes).digest('hex'), projection = row.lane === 'project' ? projections.get(sha256) : undefined;
  return { ...row, url: `/bench/module/${i}`, sha256, ...projection === undefined ? {} : { projection } }; });
console.info(`wasm-bench: ${modules.length} rows (${modules.filter(r => r.lane === undefined && r.error === undefined).length} v1, ${modules.filter(r => r.lane !== undefined).length} v2)`);

// The page, built on its own (no game entry, no Developer tool).
const dist = join(root, 'tmp/wasm-bench/dist');
await build({ configFile: false, root, logLevel: 'warn', resolve: { alias: rapierAlias }, define: { __BUILD_ID__: JSON.stringify(sha) },
  build: { outDir: dist, emptyOutDir: true, target: 'es2022', rolldownOptions: { input: { bench: join(root, 'calibration/wasm.html') } } } });
const rapier = readFileSync(createRequire(join(root, 'package.json')).resolve('@dimforge/rapier3d-simd/rapier_wasm3d_bg.wasm'));
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };

let settle: (value: Record<string, unknown>) => void = () => undefined;
const reading = new Promise<Record<string, unknown>>((done) => { settle = done; });
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://bench');
  const send = (status: number, type: string, body: string | Uint8Array): void => {
    res.writeHead(status, { 'content-type': type, 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cache-control': 'no-store' }); res.end(body);
  };
  if (req.method === 'POST' && url.pathname === '/bench/result') {
    const chunks: Buffer[] = []; req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => { send(200, 'text/plain', 'ok'); settle(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>); });
    return;
  }
  if (url.pathname === '/bench/modules.json') { send(200, TYPES['.json'] ?? '', JSON.stringify({ rows: modules.map(({ bytes: _bytes, sha256: _hash, ...row }) => row) })); return; }
  const module = /^\/bench\/module\/(\d+)$/u.exec(url.pathname);
  if (module?.[1] !== undefined) { const row = modules[Number(module[1])]; if (row) { send(200, 'application/wasm', row.bytes); return; } }
  if (url.pathname === '/assets/physics/rapier.wasm') { send(200, 'application/wasm', rapier); return; }
  const path = url.pathname === '/' ? '/calibration/wasm.html' : url.pathname, file = resolve(dist, `.${path}`);
  if (file.startsWith(dist) && existsSync(file)) { send(200, TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file)); return; }
  send(404, 'text/plain', 'not found');
});
await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
const address = server.address(), port = typeof address === 'object' && address ? address.port : 0;
const page = `http://127.0.0.1:${port}/calibration/wasm.html`;

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const timer = setTimeout(() => { settle({ ok: false, error: `no reading in ${timeoutMs / 1000} s` }); }, timeoutMs);
try {
  if (device === 'simulator') {
    const udid = process.env['SIM_UDID'];
    if (!udid) throw new Error('Run inside src/scripts/sim-lane.sh run wildshard-iphone (it sets $SIM_UDID)');
    execFileSync('xcrun', ['simctl', 'openurl', udid, page]);
  } else {
    browser = device === 'chromium' ? await chromium.launch({ args: [...KEYCHAIN_ARGS, '--use-angle=metal'] }) : await webkit.launch();
    const tab = await browser.newPage();
    tab.on('pageerror', (e) => { console.error(e.message); });
    await tab.goto(page, { waitUntil: 'domcontentloaded' });
  }
  const result = await reading;
  const file = { device, measuredAt: new Date().toISOString(), engineSha: sha, browser: browser?.version() ?? null, ...result,
    modules: modules.map(({ product, module, lane, sha256, bytes }) => ({ product, module, abi: lane ?? 'v1', sha256, bytes: bytes.length })) };
  mkdirSync(resolve(out, '..'), { recursive: true });
  writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);
  console.info(`wasm-bench: ${device} ${result['ok'] === true ? 'reading' : 'FAILED'} → ${out}`);
  if (result['ok'] !== true) process.exitCode = 1;
} finally { clearTimeout(timer); await browser?.close(); server.close(); }
