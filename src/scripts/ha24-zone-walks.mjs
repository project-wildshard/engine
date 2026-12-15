#!/usr/bin/env node
// Meta HOST-AUDIT HA24 (Wave 4): "every live zone runs on staging on a phone with two players". For each zone a staging
// catalogue grid cell places (or `--zones`, each needing a cell), one after another: the Simulator's Safari walks it on a
// real touch (staging-phones-proof.mjs --device=safari --zone, under sim-lane.sh: one Simulator machine-wide) while one
// headless Chromium page with a phone's screen (staging-peer.mjs, under browser-lane.sh) enters the same zone as the second
// player; each must draw the other and read the other's chat line (XR-9). `--solo` walks the phone alone. J205: staging
// only. The receipt is <out>/receipt.json, each zone's reports and shots under <out>/<slug>/.
//   node src/scripts/ha24-zone-walks.mjs --out=<dir> [--zones=<slug>,<slug>] [--solo] [--dry-run] [--peer-wait=<min>]
// Exit 0: every zone passed; 1: a zone failed (the receipt names its failed steps).
import { agentFetch as fetch } from './agent-requests.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CATALOGUE = 'https://api.wildshard.io/api/catalogue.json?channel=staging', DEVICE = 'wildshard-iphone';
/** @param {string} name @param {string} fallback */
const flag = (name, fallback) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const out = resolve(flag('out', 'tmp/ha24-zone-walks')), solo = process.argv.includes('--solo'), dry = process.argv.includes('--dry-run');
const peerWait = flag('peer-wait', '12');
if (!/^\d{1,2}$/u.test(peerWait)) throw new Error('--peer-wait is whole minutes');

const catalogue = /** @type {{ shards: { slug: string, name: string, revision: number }[], grid?: { cells?: { slug: string }[] } }} */ (await (await fetch(CATALOGUE, { cache: 'no-store', signal: AbortSignal.timeout(30_000) })).json());
// A zone is walkable only where a grid cell places it: `shards` also lists heads with no cell (off-grid drafts such as a
// solo placement), which the page refuses as NOT-IN-WORLD by design (OF3, J498; engine journal 2026-12-12-placed-plots.md).
const cells = new Set((catalogue.grid?.cells ?? []).map(cell => cell.slug));
const live = new Map(catalogue.shards.filter(shard => cells.has(shard.slug)).map(shard => [shard.slug, shard]));
const named = flag('zones', '').split(',').filter(slug => slug !== '');
for (const slug of named) {
  if (!catalogue.shards.some(shard => shard.slug === slug)) throw new Error(`${slug} is not live on staging`);
  if (!cells.has(slug)) throw new Error(`${slug} has no grid cell on staging: the page refuses it (NOT-IN-WORLD), nothing to walk`);
}
const zones = (named.length > 0 ? named : [...live.keys()]).map(slug => /** @type {{ slug: string, name: string, revision: number }} */ (live.get(slug)));

/** The children still running, by label. @type {Map<string, import('node:child_process').ChildProcess>} */
const running = new Map();
/** Stop a child and everything it started (its own process group). @param {import('node:child_process').ChildProcess} child */
const stop = child => { try { if (child.pid !== undefined) process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ } };
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) process.on(signal, () => { for (const child of running.values()) stop(child); process.exit(130); });
/** One command to its end, its lines prefixed; `seen` hears each line. @param {string} label @param {string[]} command
 * @param {(line: string) => void} [seen] @returns {Promise<number>} */
const run = (label, command, seen = () => undefined) => new Promise(done => {
  const child = spawn(command[0] ?? '', command.slice(1), { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  running.set(label, child); child.on('close', () => { running.delete(label); });
  const echo = (/** @type {Buffer} */ chunk) => { for (const line of chunk.toString().split('\n')) if (line !== '') { console.log(`  [${label}] ${line}`); seen(line); } };
  child.stdout.on('data', echo); child.stderr.on('data', echo);
  child.on('close', status => { done(status ?? 1); });
});
/** @param {string} file */
const report = file => existsSync(file) ? /** @type {{ steps: { ok: boolean, step: string, item?: string }[] }} */ (JSON.parse(readFileSync(file, 'utf8'))) : null;

/** @type {{ slug: string, revision: number, phone: number, peer: number | null, failed: string[] }[]} */
const rows = [];
mkdirSync(out, { recursive: true });
for (const zone of zones) {
  const tag = `h${Date.now().toString(36).slice(-5)}`, dir = join(out, zone.slug);
  const phone = ['src/scripts/sim-lane.sh', 'run', '--max', '30', DEVICE, 'node', 'src/scripts/staging-phones-proof.mjs', '--device=safari', `--zone=${zone.slug}`, `--tag=${tag}`, `--out=${dir}`, `--peer-wait=${peerWait}`, ...solo ? ['--solo'] : []];
  const peer = ['src/scripts/browser-lane.sh', 'node', 'src/scripts/staging-peer.mjs', `--zone=${zone.slug}`, `--tag=${tag}`, `--out=${dir}`, `--minutes=${String(Number(peerWait) + 10)}`];
  console.log(`${zone.slug} r${String(zone.revision)} (${zone.name}), tag ${tag}`);
  if (dry) { console.log(`  phone: ${phone.join(' ')}`); if (!solo) console.log(`  peer:  ${peer.join(' ')}`); continue; }
  mkdirSync(dir, { recursive: true });
  // The peer goes first and the phone waits for it to stand in the zone: a booted Simulator takes the CPU ledger's browser
  // slots, so a peer launched beside it can wait out its five-minute admission (2026-12-11, Pine).
  /** @type {Promise<number | null>} */
  let peerRun = Promise.resolve(null);
  if (!solo) {
    let stands = () => undefined;
    const standing = new Promise(resolve => { stands = () => { resolve(true); }; });
    peerRun = run('peer', peer, line => { if (line.startsWith('ok   peer in ')) stands(); });
    if (await Promise.race([standing, peerRun.then(() => false)]) !== true) { rows.push({ slug: zone.slug, revision: zone.revision, phone: 1, peer: await peerRun, failed: ['peer never stood in the zone'] }); console.log(`FAIL ${zone.slug}: the peer never stood in the zone`); continue; }
  }
  // A phone that failed never says its chat line, so the peer would wait out its --minutes: stop it now.
  const phoneRun = run('phone', phone).then(code => { const left = running.get('peer'); if (code !== 0 && left !== undefined) stop(left); return code; });
  const [phoneCode, peerCode] = await Promise.all([phoneRun, peerRun]);
  const failed = [report(join(dir, 'report-safari.json')), report(join(dir, 'report-peer.json'))]
    .flatMap(each => each?.steps.filter(step => !step.ok).map(step => `${step.item ?? 'peer'} ${step.step}`) ?? []);
  rows.push({ slug: zone.slug, revision: zone.revision, phone: phoneCode, peer: peerCode, failed });
  console.log(`${phoneCode === 0 && (peerCode ?? 0) === 0 ? 'PASS' : 'FAIL'} ${zone.slug}${failed.length === 0 ? '' : `: ${failed.join('; ')}`}`);
  writeFileSync(join(out, 'receipt.json'), JSON.stringify({ schema: 'ha24-zone-walks/1', at: new Date().toISOString(), solo, rows }, null, 1));
}
if (dry) process.exit(0);
const passed = rows.filter(row => row.phone === 0 && (row.peer ?? 0) === 0).length;
console.log(`${String(passed)}/${String(rows.length)} zones passed`);
process.exit(passed === rows.length ? 0 : 1);
