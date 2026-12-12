#!/usr/bin/env node
// Meta HOST-AUDIT HA24 (Wave 4): the second player of a zone's two-player phone walk. One headless Chromium page with a
// phone's screen and touch enters `--zone` on staging as `XR Android <tag>`, the name staging-phones-proof.mjs's XR-9 waits
// for, so the Simulator's Safari (`--device=safari --zone=<slug> --tag=<tag>`) and this page meet in one room: each must
// draw the other (`modelled`) and read the other's chat line. J205: staging only, every socket guarded to the staging door.
// Headless, muted, rAF capped (journey-proof's capFrames). Run under browser-lane.sh, beside the phone's sim-lane run:
//   src/scripts/browser-lane.sh node src/scripts/staging-peer.mjs --zone=<slug> --tag=<run> --out=<dir> [--minutes=15]
// Exit 0: it drew the phone and heard it say so; 1: it did not, in `--minutes`.
import { agentFetch as fetch } from './agent-requests.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from './browser-playwright.mjs';
import { KEYCHAIN_ARGS } from './.kit/chromium-keychain.mjs';
import { saveFixture } from './debug-settings.mjs';
import { capFrames } from './journey-proof.mjs';
import { chatLinePattern, guardStagingSockets, playerNameSource } from './staging-proof-lines.mjs';
import { enterZone } from './zone-entry.mjs';

const BASE = 'https://staging.wildshard.io', DOOR = 'wss://rooms-staging.wildshard.io';
/** @param {string} name @param {string} fallback */
const flag = (name, fallback) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const zone = flag('zone', ''), tag = flag('tag', ''), out = resolve(flag('out', 'tmp/staging-peer')), minutes = Number(flag('minutes', '15'));
if (!/^[a-z0-9-]{1,40}$/u.test(zone) || !/^[a-z0-9]{1,10}$/u.test(tag) || !(minutes > 0 && minutes <= 60)) throw new Error('usage: staging-peer.mjs --zone=<slug> --tag=<run> --out=<dir> [--minutes=1..60]');
const me = `XR Android ${tag}`, phone = `XR iOS ${tag}`;
mkdirSync(out, { recursive: true });
/** @type {{ step: string, ok: boolean, detail?: unknown }[]} */
const steps = [];
const note = (/** @type {string} */ step, /** @type {boolean} */ ok, /** @type {unknown} */ detail = undefined) => { steps.push({ step, ok, ...detail === undefined ? {} : { detail } }); console.log(`${ok ? 'ok  ' : 'FAIL'} peer ${step}${detail === undefined ? '' : ` ${JSON.stringify(detail).slice(0, 300)}`}`); };
const sleep = (/** @type {number} */ ms) => new Promise(done => { setTimeout(done, ms); });

const version = /** @type {{ build: string }} */ (await (await fetch(`${BASE}/version.json`, { cache: 'no-store', signal: AbortSignal.timeout(30_000) })).json());
const browser = await chromium.launch({ headless: true, args: [...KEYCHAIN_ARGS, '--mute-audio', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] });
let code = 1;
/** The page, for the shot and the words a stop leaves. @type {import('playwright').Page | null} */
let shown = null;
try {
  const context = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await context.addInitScript(guardStagingSockets, DOOR);
  await context.addInitScript(capFrames);
  await saveFixture(context, { scope: 'global', key: 'settings', data: { music: false, sfx: false, volume: 0 }, merge: true });
  const page = await context.newPage();
  shown = page;
  page.on('pageerror', error => { console.log(`peer page error: ${error.message.slice(0, 200)}`); });
  await enterZone(page, { zone, base: BASE, flags: 'mute=1&nolock=1&skipintro=1', timeout: 90_000 });
  await page.locator('#ws-name-box input').waitFor({ timeout: 120_000 });
  await page.locator('#ws-name-box input').fill(me);
  await page.locator('#ws-name-box button[type=submit]').click();
  await page.waitForFunction(() => typeof window.__workerClient === 'function' && window.__wildshard?.world?.player !== undefined, undefined, { timeout: 240_000 });
  await page.evaluate(() => { window.__wildshard?.world?.hud.enterNow(); });
  await page.waitForFunction(() => (window.__workerClient?.().frames ?? 0) > 30, undefined, { timeout: 120_000 });
  if (await page.evaluate(() => window.__wildshard?.world?.game.app.clock.paused === true)) await page.getByRole('button', { name: /^resume$/iu }).click();
  const seat = await page.evaluate(() => ({ build: String(Reflect.get(globalThis, '__WS_BUILD_ID__')), own: window.__workerClient?.().own ?? '' }));
  note(`in ${zone} on the staging build`, seat.build === version.build && seat.own !== '', seat);
  await page.screenshot({ path: join(out, 'peer-in-play.png') });

  // XR-9's other side: wait for the phone's body and Name, tell it, and wait to be told.
  const end = Date.now() + minutes * 60_000, sees = new RegExp(playerNameSource(phone), 'u');
  const drawn = async () => /** @type {readonly { name: string, modelled: boolean }[]} */ (await page.evaluate(() => (window.__onlinePlayers?.() ?? []).map(row => ({ name: row.name, modelled: row.modelled }))));
  let rows = await drawn();
  while (!rows.some(row => sees.test(row.name) && row.modelled) && Date.now() < end) { await sleep(1000); rows = await drawn(); }
  const saw = rows.some(row => sees.test(row.name) && row.modelled);
  note(`draws ${phone} (body and Name, in the same room)`, saw, rows);
  if (saw) {
    await page.screenshot({ path: join(out, 'peer-sees-the-phone.png') });
    const ack = `xr9 ${me} saw ${phone}`, heard = chatLinePattern(phone, `xr9 ${phone} saw ${me}`);
    let told = false, said = 0;
    while (Date.now() < end) {
      if (Date.now() - said > 20_000) { await page.locator('#ws-chat input').fill(ack); await page.locator('#ws-chat input').press('Enter'); said = Date.now(); }
      if (heard.test(await page.locator('#ws-chat').textContent() ?? '')) { told = true; break; }
      await sleep(1000);
    }
    note(`${phone} says it draws ${me} too`, told);
    // stay a while so the phone hears the last line
    if (told) await sleep(20_000);
  }
  code = steps.every(each => each.ok) ? 0 : 1;
} catch (error) {
  const said = await shown?.evaluate(() => (document.body?.innerText ?? '').replace(/\s+/gu, ' ').slice(0, 300)).catch(() => '') ?? '';
  await shown?.screenshot({ path: join(out, 'peer-stopped.png') }).catch(() => undefined);
  note('the peer stopped', false, { error: String(error).slice(0, 400), shows: said });
} finally {
  writeFileSync(join(out, 'report-peer.json'), JSON.stringify({ zone, me, phone, build: version.build, steps }, null, 1));
  await browser.close();
}
console.log(code === 0 ? 'PASS' : 'FAIL');
process.exit(code);
