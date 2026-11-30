#!/usr/bin/env node
// PLAY-IN-30S (meta docs/plans/2026-11-28-opus-play-in-30s-PLAN.md, J546): time to PLAY on a phone, first visit and return
// visit, read from the loading card's own times. A headless WebKit phone (402x874 @3x) or a Chromium phone with its CPU
// slowed (`--browser chromium --throttle 4`) enters a zone through `enterZone`, behind ONE shaped link (TP12's MacBook
// measure: 20 MB/s, 30 ms): every response body of the page origin and the cook origin shares one bucket (link.ts).
// Developer's Hold at loading screen keeps the ready card up, so its Start, Download and Load are read as Jake's paste
// shows them. The link counts every response body by URL: fetched bytes against the manifest's wire bytes (TP11, no
// waste) and how busy the link was while the download ran.
//
//   node src/scripts/loading-flow/play30.mjs --work <zone-cook-entry kept work dir> [--zone pine-hollow]
//     [--browser webkit|chromium] [--throttle 4] [--mbps 160] [--latency 30] [--visits first,return] [--json out.json]
//   node src/scripts/loading-flow/play30.mjs --base http://127.0.0.1:<preview port>   a preview whose zone is baked in
//   node src/scripts/loading-flow/play30.mjs --preview <preview root>   the same, served here (CI's pinned client)
//   [--changed <preview url>]   TP10: a `changed` visit (`--visits first,return,changed`) reads this preview on the same
//     origin, as a return visit after a release whose cook changed the zone: the page origin's proxy points at it
//   [--measures out.json]   TP9: each visit's card total as budgets/cli.mjs measures (`boot/phone/<zone>/<visit>`,
//     `boot/phone-cpu4/<zone>/<visit>`); [--profile <prefix>] a Chromium main-thread profile per visit; [--console]
//   TP19: each visit first runs cpuProbe.mjs and reads the WebGL renderer. `--throttle N` slows Chromium to N times the
//     reference's CPU (bootHost.mjs, boot-reference.json: the MacBook the 30 s cap was set on), not N times this host's.
//     With --measures, a read from a software-drawn, virtualized or too-slow host is no phone's: it is written as
//     `boot/hosted*` keys (a regression line on that hardware, budgets/caps.json), never the phone's 30 s cap.
//     --no-host-check runs at the bare --throttle and judges nothing about the host; --angle metal|swiftshader (Chromium)
// `--work`: `zone-cook-entry.mjs --keep`'s work dir (its page build and cook); the cook is served from a second origin, as
// cooked.wildshard.io serves production, and the page bakes that shaped origin in.
import {cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer, request as forward, Agent} from 'node:http';
import {join, resolve} from 'node:path';
import {pipeline} from 'node:stream';
import {pipeline as flow} from 'node:stream/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {chromium, webkit} from '../browser-playwright.mjs';
import {KEYCHAIN_ARGS} from '../.kit/chromium-keychain.mjs';
import {developerSettings, NAME_ASKED, saveFixture, hideDeveloperOverlays} from '../debug-settings.mjs';
import {enterZone} from '../zone-entry.mjs';
import {bucket, shaped} from '../phone-loading/link.ts';
import {grantLoopback} from '../loopback-grant.mjs';
import {cpuProbe} from './cpuProbe.mjs';
import {calibratedThrottle, hostVerdict, readBootReference} from './bootHost.mjs';

const {values: o} = parseArgs({options: {work: {type: 'string'}, base: {type: 'string'}, preview: {type: 'string'}, zone: {type: 'string', default: 'pine-hollow'},
  browser: {type: 'string', default: 'webkit'}, throttle: {type: 'string', default: '1'}, mbps: {type: 'string', default: '160'},
  latency: {type: 'string', default: '30'}, visits: {type: 'string', default: 'first,return'}, json: {type: 'string'},
  timeout: {type: 'string', default: '180000'}, sw: {type: 'boolean', default: true}, alone: {type: 'boolean'}, 'copy-after': {type: 'string', default: '0'}, profile: {type: 'string'}, changed: {type: 'string'}, console: {type: 'boolean', default: false}, measures: {type: 'string'},
  angle: {type: 'string', default: process.platform === 'darwin' ? 'metal' : 'swiftshader'}, 'host-check': {type: 'boolean', default: true}}, allowNegative: true});
if ([o.work, o.base, o.preview].filter(value => value !== undefined).length !== 1) { console.error('usage: play30.mjs --work <zone-cook-entry work dir> | --base <preview url> | --preview <preview root> [...]'); process.exit(2); }
const rate = Number(o.mbps) * 1_000_000 / 8, latency = Number(o.latency), zone = o.zone ?? 'pine-hollow';

/** Every response body on the link, by origin and path: bytes, count, first and last grant (ms since the run's t0). */
const t0 = Date.now(), link = bucket(rate, undefined, () => undefined);
/** @type {{origin: string, path: string, status: number, bytes: number, at: number, end: number}[]} */
const bodies = [];
/** A reverse proxy for one origin on the shared link. @param {string} target */
function shapedOrigin(target) {
  let to = new URL(target);
  const agent = new Agent({keepAlive: true});
  const server = createServer((request, response) => {
    void (async () => {
      await sleep(latency);
      const row = {origin: to.host, path: request.url ?? '/', status: 0, bytes: 0, at: Date.now() - t0, end: 0};
      // TP11: WebKit offers Brotli only over HTTPS, so on this http link it took the parts as gzip (+13% bytes against Chromium's
      // Brotli); a phone on the real (HTTPS) origins gets Brotli, so the link asks for it as that phone does
      const encoding = String(request.headers['accept-encoding'] ?? ''), accept = /\bbr\b/u.test(encoding) || encoding === '' ? encoding : `br, ${encoding}`;
      const upstream = forward({agent, host: to.hostname, port: to.port, method: request.method, path: request.url,
        headers: {...request.headers, host: to.host, ...(accept === '' ? {} : {'accept-encoding': accept})}}, answer => {
        row.status = answer.statusCode ?? 502; bodies.push(row);
        response.writeHead(row.status, answer.headers);
        const count = async function* (/** @type {AsyncIterable<Buffer>} */ source) { for await (const chunk of source) { row.bytes += chunk.byteLength; row.end = Date.now() - t0; yield chunk; } };
        flow(answer, shaped(link), count, response).catch(() => { response.destroy(); });
      });
      upstream.once('error', () => { if (!response.headersSent) response.writeHead(502).end(); else response.destroy(); });
      pipeline(request, upstream, () => undefined);
    })();
  });
  return new Promise(done => { server.listen(0, '127.0.0.1', () => {
    const address = server.address(); if (address === null || typeof address === 'string') throw new Error('no port');
    done({url: `http://127.0.0.1:${address.port}`, close: () => { server.closeAllConnections(); server.close(); agent.destroy(); },
      // TP10: the same origin, another upstream (a release's build): the browser keeps its caches and service worker
      retarget: (/** @type {string} */ next) => { to = new URL(next); }});
  }); });
}

/** @type {(() => void)[]} */
const closers = [];
let base = o.base, cookHost = '';
/** @type {((next: string) => void) | null} */
let retarget = null;
try {
  if (o.work !== undefined) {
    // zone-cook-entry's attach (SA48's stored cook from a second origin), with the cook origin behind the shaped link
    await import('../bake-loader.mjs');
    const {folderStore} = await import('../../cook/game/packStore.ts');
    const {objectHeaders, indexKey} = await import('../../cook/game/cookWorker.ts');
    const {addStoredShards} = await import('../app-build/catalogue.ts');
    const {serve} = await import('../parity/serve.mjs');
    const work = resolve(o.work), tree = join(work, 'tree'), pristine = join(work, 'dist.pristine');
    const cookDir = readdirSync(work).filter(name => name.startsWith('cooked-') && existsSync(join(work, name, 'receipt.json'))).map(name => join(work, name))[0];
    if (cookDir === undefined || !existsSync(pristine)) throw new Error(`${work} holds no kept page build and cook (zone-cook-entry --keep)`);
    const receipt = JSON.parse(readFileSync(join(cookDir, 'receipt.json'), 'utf8')), store = folderStore(join(cookDir, 'store'));
    const pins = JSON.parse(readFileSync(join(tree, 'test/pins/catalogue.json'), 'utf8')), head = receipt.heads[0];
    const catalogue = {...pins, shards: pins.shards.map((/** @type {{slug: string}} */ shard) => shard.slug === head.slug ? {...shard, hash: head.hash} : shard)};
    const cook = createServer((request, response) => {
      const key = new URL(request.url ?? '/', 'http://127.0.0.1').pathname.slice(1);
      void store.get(key).then(bytes => {
        if (bytes === undefined) { response.writeHead(404, {'access-control-allow-origin': '*'}).end(); return; }
        const headers = objectHeaders(key);
        response.writeHead(200, {'content-type': headers.type, 'cache-control': headers.cache, 'access-control-allow-origin': '*',
          ...headers.encoding === undefined ? {} : {'content-encoding': headers.encoding}}).end(bytes);
      }).catch(() => { response.writeHead(404, {'access-control-allow-origin': '*'}).end(); });
    });
    await new Promise(done => { cook.listen(0, '127.0.0.1', () => { done(null); }); });
    closers.push(() => { cook.closeAllConnections(); cook.close(); });
    const cookAddress = cook.address(); if (cookAddress === null || typeof cookAddress === 'string') throw new Error('no cook port');
    cookHost = `127.0.0.1:${cookAddress.port}`;
    const cookShaped = await shapedOrigin(`http://${cookHost}`); closers.push(cookShaped.close);
    const dist = join(tree, 'dist'); rmSync(dist, {recursive: true, force: true}); cpSync(pristine, dist, {recursive: true});
    const tarball = join(work, 'cache', `${head.hash}.tar`);
    // a page rebuilt since the cook (a lane's own change) reads the cook's index under its own build: the same bytes
    const {build} = JSON.parse(readFileSync(join(dist, 'version.json'), 'utf8'));
    const aliased = {get: (/** @type {string} */ key) => store.get(key === indexKey(build, head.hash) ? indexKey(receipt.build, head.hash) : key)};
    const added = await addStoredShards(dist, receipt.heads, aliased, () => Promise.resolve(readFileSync(tarball)), {base: cookShaped.url, shards: []}, catalogue);
    if (!added.includes(zone)) throw new Error(`the cook attached ${added.join(', ')}, not ${zone}`);
    const preview = await serve(tree, '', true); closers.push(preview.close);
    const pageShaped = await shapedOrigin(preview.url); closers.push(pageShaped.close);
    base = pageShaped.url;
  } else {
    // --preview <root>: a built preview (its dist/), served here (CI's pinned client, budgets.yml TP9)
    if (o.preview !== undefined) {
      const {serve} = await import('../parity/serve.mjs');
      const preview = await serve(resolve(o.preview), '', true); closers.push(preview.close); base = preview.url;
    }
    const pageShaped = await shapedOrigin(/** @type {string} */ (base)); closers.push(pageShaped.close); base = pageShaped.url;
    retarget = pageShaped.retarget;
  }
  const engine = o.browser === 'chromium' ? chromium : webkit;
  const browser = await engine.launch({headless: true, ...(o.browser === 'chromium' ? {args: [...KEYCHAIN_ARGS, '--mute-audio', `--use-angle=${o.angle}`, '--ignore-gpu-blocklist', ...(o.angle === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : [])]} : {})});
  closers.unshift(() => { void browser.close(); });
  const context = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 3, hasTouch: true,
    ...(o.browser === 'chromium' ? {isMobile: true} : {}), serviceWorkers: o.sw ? 'allow' : 'block',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'});
  if (o.browser === 'chromium') await grantLoopback(context, new URL(/** @type {string} */ (base)).origin);
  await developerSettings(context, {tier: 'phone', volume: 0, holdLoading: true});
  await saveFixture(context, {scope: 'device', key: 'firstPlayDone', data: true});
  await saveFixture(context, NAME_ASKED);
  await context.addInitScript(hideDeveloperOverlays);
  // TP19: this host's unslowed probe, and the Chromium rate that makes it the reference's phone CPU
  const reference = readBootReference();
  let rate = Number(o.throttle);
  if (o['host-check'] && o.browser === 'chromium' && rate > 1) {
    const scratch = await browser.newPage(), bare = await scratch.evaluate(cpuProbe, 5);
    await scratch.close();
    rate = calibratedThrottle(rate, bare.ms, reference.probeMs.chromium);
    console.log(`host: unslowed probe ${bare.ms} ms against the reference's ${reference.probeMs.chromium} ms (${reference.host}): CPU slowed ${rate}x for cpu/${o.throttle}`);
  }
  /** @type {Record<string, unknown>[]} */
  const runs = [];
  /** @type {string[]} */
  const refused = [];
  for (const visit of (o.visits ?? 'first').split(',')) {
    if (visit === 'changed') {
      if (o.changed === undefined || retarget === null) throw new Error('a changed visit needs --changed <preview url> and --base or --preview');
      retarget(o.changed);
    }
    const page = await context.newPage();
    const cdp = o.browser === 'chromium' ? await context.newCDPSession(page) : null;
    if (cdp !== null && rate > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate});
    // TP19: how fast this page runs a fixed workload at its rate, and what draws WebGL here (a GPU or software)
    const probe = await page.evaluate(cpuProbe, 5);
    const gpu = await page.evaluate(() => { try { const gl = document.createElement('canvas').getContext('webgl2'); if (gl === null) return 'no webgl2';
      const info = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(info === null ? gl.RENDERER : info.UNMASKED_RENDERER_WEBGL)); } catch (error) { return `error ${String(error)}`; } });
    const host = hostVerdict({browser: o.browser ?? 'webkit', throttle: Number(o.throttle), gpu, probeMs: probe.ms}, reference);
    if (o['host-check'] && !host.ok) refused.push(`${visit}: ${host.why}`);
    // --profile <prefix>: the page's main thread, sampled from navigation to READY (Chromium), one .cpuprofile a visit
    if (cdp !== null && o.profile !== undefined) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', {interval: 500}); await cdp.send('Profiler.start'); }
    const from = bodies.length, started = Date.now();
    /** @type {string[]} */ const errors = [];
    page.on('pageerror', error => { errors.push(String(error.message).slice(0, 200)); });
    // --console: the page's warnings and errors, as they come (a stuck boot says why here)
    if (o.console) page.on('console', message => { if (message.type() === 'error' || message.type() === 'warning') process.stdout.write(`[${visit} ${message.type()}] ${message.text().slice(0, 400)}\n`); });
    // a stored cook has no grid entry rows, so its zone enters as a one-cell world (zone-cook-entry's way): the client flow
    await enterZone(page, {zone, base, flags: 'mute=1&skipintro=1', waitUntil: 'commit', timeout: Number(o.timeout), alone: o.alone ?? o.work !== undefined, unplaced: true});
    const ready = await page.waitForFunction(() => document.querySelector('.ws-load')?.getAttribute('data-ready') === 'true' && document.querySelector('.ws-load')?.getAttribute('data-total-ms') !== null,
      null, {timeout: Number(o.timeout), polling: 250}).then(() => true, () => false);
    const wall = Date.now() - started;
    if (cdp !== null && o.profile !== undefined) {
      const {profile} = /** @type {{profile: unknown}} */ (await cdp.send('Profiler.stop'));
      writeFileSync(`${o.profile}-${visit}.cpuprofile`, JSON.stringify(profile));
    }
    // the ready card's Copy diagnostics, as Jake pastes it: the clipboard write is caught on the page
    // --copy-after: the player reads the held card a while before copying (Jake's paste came some seconds after READY)
    if (ready && Number(o['copy-after']) > 0) await page.waitForTimeout(Number(o['copy-after']));
    const paste = ready ? await page.evaluate(async () => {
      let copied = '';
      Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: (/** @type {string} */ text) => { copied = text; return Promise.resolve(); }}});
      /** @type {HTMLElement | null} */ (document.querySelector('.ws-load-copy'))?.click();
      for (let at = 0; at < 20 && copied === ''; at++) await new Promise(resolve => { setTimeout(resolve, 50); });
      return copied;
    }).catch(() => '') : '';
    const card = await page.evaluate(() => {
      const root = document.querySelector('.ws-load'), ms = (/** @type {string} */ key) => Number(root?.getAttribute(`data-${key}-ms`));
      const timing = /** @type {any} */ (globalThis).__bootTiming, read = typeof timing?.read === 'function' ? timing.read() : timing;
      const download = typeof read?.work?.download === 'function' ? read.work.download() : null;
      const done = (read?.entries ?? []).filter((/** @type {any} */ e) => e.end !== null).map((/** @type {any} */ e) => ({op: e.operation, start: Math.round(e.start), ms: Math.round(e.end - e.start)}));
      const rows = [...document.querySelectorAll('.ws-load [data-el="suRows"] li, .ws-load [data-el="suRows"] > *')].map(el => (el.textContent ?? '').replace(/\s+/gu, ' ').trim()).filter(text => text !== '');
      // the spawn download's own parts: each has a `download:<part url>` progress counter (spawnDownload.ts bootProgress)
      const downloadParts = Object.keys(read?.counters ?? {}).filter(key => key.startsWith('download:')).map(key => new URL(key.slice('download:'.length), location.href).pathname);
      const otherTier = (read?.entries ?? []).filter((/** @type {any} */ e) => e.operation === 'download:other-tier').map((/** @type {any} */ e) => e.detail);
      // a boot that never reached READY: what the page shows instead (the title, an end card)
      const shows = {html: document.documentElement.className, text: (document.body?.innerText ?? '').replace(/\s+/gu, ' ').slice(0, 300)};
      // reads the download held for its whole set (not in the manifest): each stalls its step until the last byte (DL11)
      const unlisted = performance.getEntriesByType('measure').filter(e => e.name.startsWith('wildshard.prepare:unlisted:'))
        .map(e => ({path: e.name.slice('wildshard.prepare:unlisted:'.length), start: Math.round(e.startTime), ms: Math.round(e.duration)}));
      return {shows, unlisted, downloadParts, otherTier, controlled: navigator.serviceWorker?.controller !== null && navigator.serviceWorker?.controller !== undefined, total: ms('total'), start: ms('start'), download: ms('download'), load: ms('load'), snapshot: download, rows,
        stages: done.filter((/** @type {{op: string}} */ e) => e.op.startsWith('stage:') || e.op.startsWith('game-stage:') || e.op.startsWith('app:') || e.op.startsWith('download:')),
        waits: done.filter((/** @type {{op: string, ms: number}} */ e) => e.op.startsWith('wait:') && e.ms >= 200).sort((/** @type {{ms: number}} */ a, /** @type {{ms: number}} */ b) => b.ms - a.ms).slice(0, 15)};
    });
    // the link's view: every body this visit fetched, repeats by URL, wire against the manifest, and how busy it ran
    const mine = bodies.slice(from), fetched = mine.reduce((sum, row) => sum + row.bytes, 0);
    const byUrl = new Map(); for (const row of mine) { const key = `${row.origin}${row.path}`; const was = byUrl.get(key) ?? {n: 0, bytes: 0}; byUrl.set(key, {n: was.n + 1, bytes: was.bytes + row.bytes}); }
    const repeats = [...byUrl].filter(([, row]) => row.n > 1 && row.bytes > 0).map(([url, row]) => ({url, n: row.n, bytes: row.bytes})).sort((a, b) => b.bytes - a.bytes);
    // the download's window: its first part's request to its last part's last byte (a page read of a part later is not the download)
    const own = new Set(card.downloadParts), parts = mine.filter(row => row.bytes > 0 && own.has(row.path.replace(/^\/shards\/.+?\/(?:common|cooks\/[^/]+)\//u, '/'))), first = Math.min(...parts.map(row => row.at)), last = Math.max(...parts.map(row => row.end));
    const big = mine.filter(row => row.bytes > 0 && row.end > first && row.at < last);
    const inWindow = big.reduce((sum, row) => sum + row.bytes * Math.max(0, Math.min(last, row.end) - Math.max(first, row.at)) / Math.max(1, row.end - row.at), 0);
    const wire = card.snapshot?.wire?.totalBytes ?? null;
    // the zone's bytes: everything the cook origin answered (the page origin's are the engine's own: code, physics, the title)
    // a baked preview serves the zone from the page's origin: its bytes are the phone manifest's parts and files, and the
    // zone's own folders past them (a file the page reads that its manifest does not list)
    const manifestPath = mine.map(row => row.path.split('?')[0] ?? '').find(path => new RegExp(`^/assets/spawn/${zone}-(?:grid|client)-phone-[0-9a-f]+\\.json$`, 'u').test(path));
    const manifest = o.work === undefined && manifestPath !== undefined ? await fetch(new URL(manifestPath, base)).then(answer => answer.json()).catch(() => null) : null;
    const listed = new Set(manifest === null ? [] : [...manifest.parts.map((/** @type {{url: string}} */ part) => part.url), ...manifest.files.map((/** @type {{url: string}} */ file) => file.url.split('?')[0])]);
    const ownZone = (/** @type {string} */ path) => listed.has(path.split('?')[0] ?? '') || path.startsWith(`/assets/${zone}/`) || path.startsWith(`/shardfiles/${zone}/`);
    const unlisted = manifest === null ? [] : mine.filter(row => row.bytes > 0 && ownZone(row.path) && !listed.has(row.path.split('?')[0] ?? '')).map(row => ({path: row.path, bytes: row.bytes}));
    const zoneFetched = o.work !== undefined ? mine.filter(row => row.origin === cookHost).reduce((sum, row) => sum + row.bytes, 0)
      : mine.filter(row => ownZone(row.path)).reduce((sum, row) => sum + row.bytes, 0);
    const zoneWire = manifest?.wireBytes ?? null;
    const run = {visit, probe, gpu, rate, host, paste, zoneFetched, zoneWire, unlisted, ownParts: parts.reduce((sum, row) => sum + row.bytes, 0), browser: o.browser, throttle: Number(o.throttle), ready, wall, card, fetched, wire,
      waste: wire === null || wire === 0 ? null : fetched / wire - 1, requests: mine.length, repeats: repeats.slice(0, 10),
      linkBusy: parts.length === 0 ? null : inWindow / (rate * Math.max(1, last - first) / 1000), linkWindowMs: parts.length === 0 ? 0 : last - first, errors: errors.slice(0, 5)};
    runs.push(run);
    console.log(`${visit} (${o.browser}${Number(o.throttle) > 1 ? ` cpu/${o.throttle}` : ''}): ${ready ? 'PLAY' : 'NO PLAY'} card ${(card.total / 1000).toFixed(1)} s (start ${(card.start / 1000).toFixed(1)}, download ${(card.download / 1000).toFixed(1)}, load ${(card.load / 1000).toFixed(1)}), wall ${(wall / 1000).toFixed(1)} s; fetched ${(fetched / 1e6).toFixed(1)} MB in ${mine.length} requests${wire === null ? '' : ` against ${(wire / 1e6).toFixed(1)} MB wire (${((fetched / wire - 1) * 100).toFixed(1)}%)`}${o.work !== undefined ? `, zone ${(zoneFetched / 1e6).toFixed(1)} MB` : zoneWire === null ? '' : `, zone ${(zoneFetched / 1e6).toFixed(1)} MB against its manifest's ${(zoneWire / 1e6).toFixed(1)} MB (${((zoneFetched / zoneWire - 1) * 100).toFixed(1)}%), ${(unlisted.reduce((sum, row) => sum + row.bytes, 0) / 1e6).toFixed(2)} MB in ${unlisted.length} files it does not list`}; link busy ${run.linkBusy === null ? '-' : `${(run.linkBusy * 100).toFixed(0)}% of ${(run.linkWindowMs / 1000).toFixed(1)} s`}; repeats ${repeats.length}; cpu probe ${probe.ms} ms (${probe.times.join(' ')}) at ${rate}x; gpu ${gpu}; host ${host.ok ? 'reads a phone' : 'is no phone'}: ${host.why}`);
    await page.close();
  }
  // TP9: the budget measures (budgets/cli.mjs check), on the zone's pin
  if (o.measures !== undefined) {
    // TP19: a host that cannot stand in for a phone writes its read as `hosted`, and says why, instead of a phone's time
    const hosted = refused.length > 0;
    for (const why of refused) console.log(process.env.GITHUB_ACTIONS === 'true' ? `::notice title=Boot host is no phone::${why}; read as boot/hosted (a regression line), not the phone's 30 s cap` : `boot host is no phone: ${why}`);
    const {bootMeasures, bootProfile} = await import('./bootMeasures.mjs');
    const pins = JSON.parse(readFileSync('test/pins/catalogue.json', 'utf8')), pin = pins.shards.find((/** @type {{slug: string}} */ row) => row.slug === zone);
    writeFileSync(o.measures, `${JSON.stringify(bootMeasures(/** @type {any} */ (runs), {zone, profile: bootProfile(o.browser ?? 'webkit', Number(o.throttle), hosted), pin: pin?.hash, timeout: Number(o.timeout)}), null, 1)}\n`);
  }
  if (o.json !== undefined) writeFileSync(o.json, JSON.stringify({zone, mbps: Number(o.mbps), latency, runs, bodies}, null, 1));
} finally {
  for (const close of closers) { try { close(); } catch { /* closed */ } }
}
process.exit(process.exitCode ?? 0);
