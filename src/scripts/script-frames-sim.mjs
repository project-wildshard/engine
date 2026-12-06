#!/usr/bin/env node
// WASM-HOST H14 (W12, W21): the script time a page spends per displayed frame, on the iOS Simulator's Safari (the bar) or
// headless WebKit or Chromium (a lane's check before it). Once asked (`window.__scriptFrames`, clientWorker.ts) the page
// records its own script time each frame (every view program from its samples to its landed channels) and the in-page
// server records its per tick (every decision call, its frame and commit), each split by module. After the warm-up this
// drains both for the reading and lines them up by time: a frame's total is its own script time plus the ticks that
// ended inside it. `--group <label>=<module id>,…` reads a subset as well (the demo's ring A: the 20-binding bar).
//
//   node src/scripts/script-frames-sim.mjs --base=http://127.0.0.1:4400/ --shard=script-demo --out=tmp/<lane>/w12 \
//        [--warm=300] [--read=120] [--browser=simulator|webkit|chromium] [--group=20=script-demo.ring-a.decision,shard.script-demo.ring-a-view]
//        [--dist=<the served folder, when the base is a preview-server the registry does not list>]
// The Simulator run holds src/scripts/sim-lane.sh (one booted device machine-wide, muted, shut down after) and reads the
// page through Web Inspector (ios_webkit_debug_proxy), as crossroads-rig/sim-probe.mjs does. Writes <out>/<label>.json
// (every sample) and <out>/summary.json (per group: frames, p50, p95, p99, max ms, frames over 1 ms).
// A Simulator reading runs on the Mac's CPU: it is the plan's bar (W21), not phone evidence.
import { agentUrl } from './agent-marker.mjs';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve as resolvePath, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fixtureStorageCode, saveFixtureCode } from './debug-settings.mjs';
import { oneCellPage } from './zone-entry.mjs';
import { KEYCHAIN_ARGS } from './.kit/chromium-keychain.mjs';

const ROOT = resolvePath(new URL('../..', import.meta.url).pathname);
const argv = process.argv.slice(2);
/** @typedef {{ origin: number, at: number[], ms: number[], tags: Record<string, number[]> }} Thread */
/** @typedef {{ out: string, base: string, shard: string, warm: number, read: number, dist?: string }} Opts */
/** @typedef {(expression: string, fallback?: unknown) => Promise<any>} Evaluate */
/** @typedef {{ frames: number, update: number, render: number, buckets: Record<string, number>, subs: Record<string, number>, other?: Record<string, number> }} Split */
/** @typedef {{ isolated: boolean, timerStepMs: number | null, rafHz: number | null, page: Thread, worker: Thread | null, split: Split | null, userAgent: string | null }} Sample */
/** @param {string} name @param {string} d */
const flag = (name, d) => { const a = argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : d; };
/** @param {string} name */
const flags = (name) => argv.filter((x) => x.startsWith(`--${name}=`)).map((x) => x.slice(name.length + 3));
const DEVICE = 'wildshard-iphone';
const DRAIN_EVERY_S = 30;

/** The quantile `p` of `values` (nearest rank). @param {readonly number[]} values @param {number} p @returns {number | null} */
export function quantile(values, p) {
  if (values.length === 0) return null;
  const s = [...values].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(s.length * p) - 1))] ?? null;
}

/**
 * Line up a page's frames and its worker's ticks: each frame's own script ms plus every tick that ended after the frame
 * before it and by it (absolute times, from each thread's origin). `tags` (null: every module) limits both to some modules.
 * @param {Thread} page
 * @param {Thread | null} worker
 * @param {readonly string[] | null} tags
 * @returns {{ totals: number[], pageOnly: number[], workerOnly: number[] }}
 */
export function frameTotals(page, worker, tags) {
  // a tag names a module or every module under it: a decision row's bindings are `<row>.actor.<name>` (the demo's rings)
  /** @param {Thread} thread @returns {string[]} */
  const named = (thread) => tags === null ? [] : Object.keys(thread.tags).filter((key) => tags.some((tag) => key === tag || key.startsWith(`${tag}.`)));
  /** @type {Map<Thread, string[]>} */
  const keys = new Map();
  keys.set(page, named(page));
  if (worker !== null) keys.set(worker, named(worker));
  /** @param {Thread} thread @param {number} index @returns {number} */
  const pick =(thread, index) => tags === null ? thread.ms[index] ?? 0 : (keys.get(thread) ?? []).reduce((sum, key) => sum + (thread.tags[key]?.[index] ?? 0), 0);
  const totals = [], pageOnly = [], workerOnly = [];
  let tick = 0;
  const ticks = worker === null ? [] : worker.at.map((at) => worker.origin + at);
  for (let i = 0; i < page.at.length; i++) {
    const end = page.origin + (page.at[i] ?? 0);
    let sim = 0;
    while (worker !== null && tick < ticks.length && (ticks[tick] ?? 0) <= end) { if (i > 0) sim += pick(worker, tick); tick++; }
    if (i === 0) continue; // the first frame's interval starts before the drain
    const own = pick(page, i);
    totals.push(own + sim); pageOnly.push(own); workerOnly.push(sim);
  }
  return { totals, pageOnly, workerOnly };
}

/** p50, p95, p99, max and frames over 1 ms of each series. @param {{ totals: number[], pageOnly: number[], workerOnly: number[] }} series */
export function summarize(series) {
  /** @param {number[]} values */
  const one = (values) => ({ frames: values.length, p50: quantile(values, 0.5), p95: quantile(values, 0.95), p99: quantile(values, 0.99),
    max: values.length === 0 ? null : Math.max(...values), over1ms: values.filter((v) => v > 1).length });
  return { total: one(series.totals), page: one(series.pageOnly), worker: one(series.workerOnly) };
}

/** Concatenate drained chunks of one thread (each chunk's tags padded to its length). @param {Thread[]} chunks @returns {Thread} */
function join2(chunks) {
  /** @type {Thread} */
  const out = { origin: chunks[0]?.origin ?? 0, at: [], ms: [], tags: {} };
  for (const chunk of chunks) {
    const base = out.at.length, shift = chunk.origin - out.origin;
    for (const tag of Object.keys(chunk.tags)) out.tags[tag] ??= new Array(base).fill(0);
    for (let i = 0; i < chunk.at.length; i++) {
      out.at.push((chunk.at[i] ?? 0) + shift); out.ms.push(chunk.ms[i] ?? 0);
      for (const [tag, column] of Object.entries(out.tags)) column.push(chunk.tags[tag]?.[i] ?? 0);
    }
  }
  return out;
}

/** Sum the page's frame splits over the read (null when the fps panel owned frameCost for any of it). @param {(Split | null)[]} splits @returns {Split | null} */
export function joinSplits(splits) {
  if (splits.length === 0 || splits.some((split) => split === null)) return null;
  /** @type {Split} */
  const out = { frames: 0, update: 0, render: 0, buckets: {}, subs: {}, other: {} };
  for (const split of /** @type {Split[]} */ (splits)) {
    out.frames += split.frames; out.update += split.update; out.render += split.render;
    for (const [name, ms] of Object.entries(split.buckets)) out.buckets[name] = (out.buckets[name] ?? 0) + ms;
    for (const [name, ms] of Object.entries(split.subs)) out.subs[name] = (out.subs[name] ?? 0) + ms;
    const other = out.other ?? {};
    for (const [name, ms] of Object.entries(split.other ?? {})) other[name] = (other[name] ?? 0) + ms;
  }
  return out;
}
/** A split's means, ms per frame (H10 reads physics, H11 the animals' pose). @param {Split | null} split */
export function splitMeans(split) {
  if (split === null || split.frames === 0) return null;
  /** @param {number} ms */
  const per = (ms) => Math.round(ms / split.frames * 1000) / 1000;
  /** @param {Record<string, number>} row */
  const each = (row) => Object.fromEntries(Object.entries(row).map(([name, ms]) => [name, per(ms)]));
  // the update time outside the buckets, by part: its ten largest
  const other = Object.fromEntries(Object.entries(each(split.other ?? {})).sort((a, b) => b[1] - a[1]).slice(0, 10));
  return { frames: split.frames, update: per(split.update), render: per(split.render), buckets: each(split.buckets), subs: each(split.subs), other };
}

/** Drain the page's script frames: the page keeps the answer in a global and this polls it (no promise crosses Web
 *  Inspector). */
/** @param {Evaluate} evaluate @returns {Promise<{ page: Thread, worker: Thread | null, split: Split | null }>} */
async function drainFrames(evaluate) {
  await evaluate('window.__w12Drained = null; window.__scriptFrames().then((d) => { window.__w12Drained = JSON.stringify(d); }, (e) => { window.__w12Drained = JSON.stringify({ error: String(e) }); }); 1');
  for (let i = 0; i < 100; i++) {
    const text = await evaluate('window.__w12Drained', null);
    if (typeof text === 'string') { const drained = JSON.parse(text); if (drained.error) throw new Error(`the page's drain failed: ${drained.error}`); return drained; }
    await sleep(100);
  }
  throw new Error('the page did not drain its script frames in 10 s');
}

/** The pins a measurement page carries (G386, as frame-floor's Simulator helper): the seed, and KTX2 textures with the
 *  capability probe skipped, since the iOS Simulator samples the transcoder's ASTC / ETC2 mips wrong where a phone does not. */
const HARNESS_PINS = { seed: 357, capture: null, textures: 'ktx2', ktx2Probe: 'skip' };
/** A cold launch, as frame-floor's helper starts: a page the last run left mid-session would open on the title's "ended
 *  unexpectedly" notice and wait for a tap. */
const COLD_LAUNCH = `try{${fixtureStorageCode('session')}.removeItem('life.alive');${fixtureStorageCode('device')}.removeItem('life.alive.once');}catch{}`;
/** On a preview this machine serves (`serve-build.sh`'s registry names its folder), write a copy of the entry page that
 *  boots `shard` alone, one cell, with the harness pins: Safari's inspector cannot run a script before the page's own.
 *  `served` names the folder outright (`--dist`: an isolated preview-server over a build's dist). Null when the base is not
 *  a local preview (the title's arrival enters the shard instead).
 *  @param {string} base @param {string} shard @param {string} [served] @returns {string | null} the helper's path under the base */
export function helperPage(base, shard, served) {
  const url = new URL(base), registry = join(process.env.HOME ?? '', '.dev-servers', url.port);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || (served === undefined && !existsSync(registry))) return null;
  const folder = served ?? readFileSync(registry, 'utf8').trim().split(' ')[2];
  if (folder === undefined) return null;
  const dist = existsSync(join(folder, 'dist', 'index.html')) ? join(folder, 'dist') : folder, name = `w12-${shard}.html`;
  // the title enters the one cell the arrival names (CHUNK-PARAM CP17), as the hosted path's written arrival does
  const arrival = { slug: shard, mode: 'enter', at: Date.now() };
  const enter = `${saveFixtureCode({ scope: 'session', key: 'titleArrival', data: arrival })};${saveFixtureCode({ scope: 'device', key: 'titleArrival.once', data: arrival })}`;
  const html = readFileSync(join(dist, 'index.html'), 'utf8').replace('<head>', `<head><script>${COLD_LAUNCH};${enter};window.__wildshardHarness=${JSON.stringify(HARNESS_PINS)};</script>`);
  // a proof shard on a test channel has no grid cell (H14's demo): it sits at the origin, as `wildshard dev` seats one
  writeFileSync(join(dist, name), oneCellPage(html, shard, { unplaced: true }));
  return name;
}

/** Enter the shard, warm up, read: the page's `evaluate` is Web Inspector's (Simulator) or Playwright's. */
/** @param {Evaluate} evaluate @param {string} base @param {Opts} opts @param {(line: string) => void} say @returns {Promise<Sample>} */
async function reading(evaluate, base, opts, say) {
  const helper = helperPage(base, opts.shard, opts.dist), arrival = { slug: opts.shard, mode: 'enter', at: Date.now() };
  // the title enters the shard the tap names (CHUNK-PARAM CP17): write it until the page says it took (Web Inspector's
  // first commands can land before its page target is known)
  for (let tries = 0; helper === null; tries++) {
    const wrote = await evaluate(`${saveFixtureCode({ scope: 'session', key: 'titleArrival', data: arrival })};${saveFixtureCode({ scope: 'device', key: 'titleArrival.once', data: arrival })};1`, null);
    if (wrote === 1) break;
    if (tries === 20) throw new Error('the page never took the shard\'s arrival');
    await sleep(1000);
  }
  if (helper !== null) {
    // a local preview's origin is the bench's own: start it empty, so an earlier run the lane killed mid-session (an
    // unexpected end, its grid recovery) cannot hold this boot on the title
    for (let tries = 0; tries < 30 && (await evaluate('1', 0)) !== 1; tries++) await sleep(1000); // Web Inspector knows its page
    await evaluate('window.__w12Fresh = 0; localStorage.clear(); sessionStorage.clear(); Promise.all(['
      + '(indexedDB.databases ? indexedDB.databases() : Promise.resolve([])).then((all) => Promise.all(all.map((db) => new Promise((done) => { const r = indexedDB.deleteDatabase(db.name); r.onsuccess = r.onerror = r.onblocked = done; })))), '
      + '(globalThis.caches ? caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))) : null), '
      + '(navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then((all) => Promise.all(all.map((r) => r.unregister()))) : null)'
      + ']).then(() => { window.__w12Fresh = 1; }, () => { window.__w12Fresh = 1; }); 1');
    for (let tries = 0; tries < 50 && (await evaluate('window.__w12Fresh', 0)) !== 1; tries++) await sleep(200);
    say(`entering through ${helper} (one cell, an emptied origin, harness pins ${JSON.stringify(HARNESS_PINS)})`);
  }
  // Web Inspector's first commands can land before its page target is known: navigate until the page has left version.json
  for (let tries = 0; ; tries++) {
    const went = await evaluate(`location.pathname.endsWith('version.json') ? (location.href = ${JSON.stringify(agentUrl(`${base}${helper ?? ''}?skipintro=1&nolock=1&mute=1`))}, 0) : 1`, 0);
    if (went === 1) break;
    if (tries === 30) throw new Error('the page never left version.json');
    await sleep(1000);
  }
  await sleep(2000);
  const loadStart = Date.now();
  for (;;) {
    const v = JSON.parse(await evaluate('JSON.stringify({ world: Boolean(window.__wildshard?.world), frames: typeof window.__scriptFrames === "function", loading: Boolean(document.querySelector(".ws-load")), err: document.querySelector("#wserr .msg")?.textContent ?? null, stack: document.querySelector("#wserr .stack")?.textContent?.slice(0, 2000) ?? null })', 'null') ?? 'null');
    if (v?.err) throw new Error(`the game's error screen: ${v.err}\n${v.stack ?? ''}`);
    if (v?.world && v.frames && !v.loading) break;
    if (Date.now() - loadStart > 300_000) throw new Error(`the load did not finish in 300 s: ${JSON.stringify(v)}`);
    await sleep(500);
  }
  if ((await evaluate('document.querySelector("#hud")?.classList.contains("intro") === true')) === true) await evaluate('document.querySelector(".ws-menu-play")?.click(); 1');
  const isolated = await evaluate('globalThis.crossOriginIsolated === true', false);
  // the timer's step: the smallest non-zero difference between successive reads
  const step = await evaluate('(() => { let best = Infinity, last = performance.now(); for (let i = 0; i < 20000; i++) { const t = performance.now(); if (t > last) best = Math.min(best, t - last); last = t; } return best; })()', null);
  say(`entered in ${((Date.now() - loadStart) / 1000).toFixed(1)} s; cross-origin isolated ${isolated}; timer step ${step} ms; warm-up ${opts.warm} s`);
  // the warm-up drains too (the worker keeps 8192 ticks), and throws its samples away
  for (let left = opts.warm; left > 0; left -= DRAIN_EVERY_S) { await sleep(Math.min(left, DRAIN_EVERY_S) * 1000); await drainFrames(evaluate); }
  const chunks = [];
  const rafStart = await evaluate('(() => { window.__w12Raf = 0; (function tick() { window.__w12Raf++; requestAnimationFrame(tick); })(); return performance.now(); })()', 0);
  for (let left = opts.read; left > 0; left -= DRAIN_EVERY_S) {
    await sleep(Math.min(left, DRAIN_EVERY_S) * 1000);
    const drained = await drainFrames(evaluate);
    chunks.push(drained);
    say(`read ${opts.read - left + Math.min(left, DRAIN_EVERY_S)} of ${opts.read} s: ${drained.page.at.length} frames, ${drained.worker?.at.length ?? 0} ticks`);
  }
  const raf = JSON.parse(await evaluate('JSON.stringify({ frames: window.__w12Raf, at: performance.now() })', 'null') ?? 'null');
  const userAgent = await evaluate('navigator.userAgent', null);
  // leave the world the way a player does, so the next run's boot does not read an unexpected end
  await evaluate(`location.href = ${JSON.stringify(agentUrl(`${base}version.json`))}; 1`);
  await sleep(3000);
  const workers = chunks.flatMap((c) => c.worker === null ? [] : [c.worker]);
  const page = join2(chunks.map((c) => c.page)), worker = workers.length === chunks.length ? join2(workers) : null;
  return { isolated, timerStepMs: step, rafHz: raf === null ? null : Math.round(raf.frames / ((raf.at - rafStart) / 1000) * 10) / 10, page, worker,
    split: joinSplits(chunks.map((c) => c.split ?? null)), userAgent };
}

/** Write the samples and the summary of every group. */
/** @param {string} out @param {string} label @param {Sample} sample @param {[string, string[]][]} groups @param {Record<string, unknown>} extra */
function report(out, label, sample, groups, extra) {
  writeFileSync(join(out, `${label}.json`), JSON.stringify(sample));
  const modules = [...new Set([...Object.keys(sample.page.tags), ...Object.keys(sample.worker?.tags ?? {})])].sort();
  const result = { label, ...extra, isolated: sample.isolated, timerStepMs: sample.timerStepMs, rafHz: sample.rafHz, userAgent: sample.userAgent,
    ticks: sample.worker?.at.length ?? 0, modules, split: splitMeans(sample.split), all: summarize(frameTotals(sample.page, sample.worker, null)), groups: /** @type {Record<string, ReturnType<typeof summarize>>} */ ({}) };
  for (const [name, tags] of groups) result.groups[name] = summarize(frameTotals(sample.page, sample.worker, tags));
  return result;
}

/** @param {string} base @returns {Promise<string>} */
async function inspectorPage(base) {
  for (let i = 0; i < 30; i++) {
    try {
      const pages = await (await fetch('http://127.0.0.1:9232/json')).json();
      const page = /** @type {{ url?: unknown, webSocketDebuggerUrl: string }[]} */ (pages).find((p) => typeof p.url === 'string' && p.url.startsWith(base));
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* the proxy is still starting */ }
    await sleep(1000);
  }
  throw new Error(`no Safari page on ${base} in the Web Inspector list`);
}
/** Web Inspector's Runtime.evaluate over ios_webkit_debug_proxy, through its Target multiplexing (sim-probe.mjs). */
/** @param {string} wsUrl */
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  /** @type {string | null} */
  let target = null;
  /** @type {Map<number, { resolve: (value: any) => void, reject: (error: Error) => void }>} */
  const pending = new Map();
  /** @param {string} method @param {Record<string, unknown>} params @returns {Promise<any>} */
  const send = (method, params = {}) => {
    const id = ++seq;
    const p = new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); });
    const message = { id, method, params };
    ws.send(JSON.stringify(target ? { id: ++seq, method: 'Target.sendMessageToTarget', params: { targetId: target, message: JSON.stringify(message) } } : message));
    return p;
  };
  /** @param {any} m */
  const inner = (m) => { const p = m.id ? pending.get(m.id) : undefined; if (p) { pending.delete(m.id); if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); } };
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data));
    if (m.method === 'Target.targetCreated' && m.params.targetInfo.type === 'page') { target = m.params.targetInfo.targetId; return; }
    if (m.method === 'Target.didCommitProvisionalTarget') { target = m.params.newTargetId; return; }
    if (m.method === 'Target.dispatchMessageFromTarget') { inner(JSON.parse(m.params.message)); return; }
    inner(m);
  });
  const opened = new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });
  /** @type {Evaluate} */
  const evaluate = async (expression, fallback = null) => {
    try {
      const r = await Promise.race([send('Runtime.evaluate', { expression, returnByValue: true }), sleep(20_000).then(() => null)]);
      return r?.result?.value ?? fallback;
    } catch { return fallback; }
  };
  return { opened, evaluate, close: () => { ws.close(); } };
}

/** @param {{ opts: Opts }} plan */
async function driveSimulator(plan) {
  const udid = process.env.SIM_UDID;
  if (!udid) throw new Error('--drive runs inside src/scripts/sim-lane.sh run (SIM_UDID)');
  const { opts } = plan, say = (/** @type {string} */ s) => { console.log(`[simulator] ${s}`); };
  await sleep(20_000); // a freshly booted device settles first
  spawnSync('xcrun', ['simctl', 'terminate', udid, 'com.apple.mobilesafari']);
  await sleep(3000);
  execFileSync('xcrun', ['simctl', 'openurl', udid, agentUrl(`${opts.base}version.json`)]);
  await sleep(6000);
  const sock = execFileSync('xcrun', ['simctl', 'getenv', udid, 'RWI_LISTEN_SOCKET'], { encoding: 'utf8' }).trim();
  const proxy = spawn('ios_webkit_debug_proxy', ['-s', `unix:${sock}`, '-c', 'null:9221,:9232-9240', '-F'], { stdio: 'ignore' });
  let page = null;
  try {
    page = connect(await inspectorPage(opts.base));
    await page.opened;
    const sample = await reading(page.evaluate, opts.base, opts, say);
    writeFileSync(join(opts.out, 'simulator.sample.json'), JSON.stringify(sample));
  } finally {
    page?.close(); proxy.kill();
    const png = join(opts.out, 'simulator.png');
    spawnSync('xcrun', ['simctl', 'io', udid, 'screenshot', png]);
    spawnSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '70', '-Z', '900', png, '--out', join(opts.out, 'simulator.jpg')]);
    spawnSync('rm', ['-f', png]);
  }
}

/** @param {string} browserName @param {Opts} opts @returns {Promise<Sample>} */
async function runPlaywright(browserName, opts) {
  const { chromium, webkit } = await import('./browser-playwright.mjs');
  const say = (/** @type {string} */ s) => { console.log(`[${browserName}] ${s}`); };
  const browser = browserName === 'chromium'
    ? await chromium.launch({ headless: true, args: [...KEYCHAIN_ARGS, '--use-angle=metal', '--enable-gpu'] })
    : await webkit.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: browserName === 'chromium', hasTouch: true });
    const tab = await context.newPage();
    await tab.goto(agentUrl(`${opts.base}version.json`));
    /** @type {Evaluate} */
    const evaluate = async (expression, fallback = null) => {
      try { return await tab.evaluate(expression) ?? fallback; } catch { return fallback; }
    };
    return await reading(evaluate, opts.base, opts, say);
  } finally { await browser.close(); }
}

async function main() {
  if (argv.includes('--drive')) { await driveSimulator(JSON.parse(readFileSync(flag('plan', ''), 'utf8'))); return; }
  if (!flag('out', '') || !flag('shard', '')) throw new Error('--out=<dir> and --shard=<slug> are required');
  const out = resolvePath(flag('out', ''));
  mkdirSync(out, { recursive: true });
  const opts = { out, base: flag('base', 'http://127.0.0.1:4400/'), shard: flag('shard', ''), warm: Number(flag('warm', '300')), read: Number(flag('read', '120')), ...(flag('dist', '') === '' ? {} : { dist: resolvePath(flag('dist', '')) }) };
  const groups = flags('group').map((g) => { const at = g.indexOf('='); return /** @type {[string, string[]]} */ ([g.slice(0, at), g.slice(at + 1).split(',')]); });
  const browserName = flag('browser', 'simulator');
  let sample;
  if (browserName === 'simulator') {
    writeFileSync(join(out, 'plan.json'), JSON.stringify({ opts }, null, 1));
    const max = Math.ceil((opts.warm + opts.read) / 60) + 10;
    spawnSync('bash', [join(ROOT, 'src/scripts/sim-lane.sh'), 'run', '--max', String(max), DEVICE, process.execPath, join(ROOT, 'src/scripts/script-frames-sim.mjs'), '--drive', `--plan=${join(out, 'plan.json')}`], { stdio: 'inherit' });
    const file = join(out, 'simulator.sample.json');
    if (!existsSync(file)) throw new Error('the Simulator run wrote no sample');
    sample = JSON.parse(readFileSync(file, 'utf8'));
  } else sample = await runPlaywright(browserName, opts);
  const summary = report(out, browserName, sample, groups, { tool: 'src/scripts/script-frames-sim.mjs', date: new Date().toISOString(), base: opts.base, shard: opts.shard, warmS: opts.warm, readS: opts.read });
  writeFileSync(join(out, 'summary.json'), `${JSON.stringify(summary, null, 1)}\n`);
  console.log(JSON.stringify(summary, null, 1).slice(0, 4000));
}

if (process.argv[1] === new URL(import.meta.url).pathname) await main();
