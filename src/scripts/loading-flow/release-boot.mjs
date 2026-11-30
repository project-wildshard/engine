#!/usr/bin/env node
// PLAY-IN-30S TP20 (meta docs/plans/2026-11-28-opus-play-in-30s-PLAN.md; meta PLAY-IN-30S D2): the phone's 30 s boot cap is read on the
// MacBook once per engine release (J482), on that release's client, since GitHub's hosted runners draw WebGL in software
// and read Pine 3 to 4 times slower (TP19). It runs play30.mjs as budgets.yml's boot job does (WebKit first and return,
// Chromium CPU/4 first) and logs one `RED budget` receipt per `boot/phone*` key over its hard cap, naming the key, its ms
// and the release tag. It never holds the release (J444): release-train.ts starts it detached once the release is
// prepared, and nothing waits on it. Under the cap it logs no receipt; its measures and log stay in the release's
// evidence folder.
//
//   node src/scripts/loading-flow/release-boot.mjs --tag vX.Y.Z (--ci <main ci run id> | --preview <preview root>)
//     [--cap <ms>]  judge every phone key against this cap instead of budgets/caps.json (a test, or a forced proof)
//     [--out <dir>] keep boot-webkit.json and boot-cpu4.json here (else they go with the run's scratch)   [--receipts <file>]   [--zone pine-hollow]
//
// `--ci`: the main CI run the release was cut from (its `memory-pinned-client`, the same client budgets.yml reads; it
// lives a day). The download and its unpacked preview live in tmp/<lane>/ and are removed when the read ends.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { capFor, readCaps } from '../budgets/files.mjs';

export const RECEIPTS = join(homedir(), '.cache/wildshard/lane-receipts.log');
const TAG = /^v\d+\.\d+\.\d+$/u;
const PHONE = /^boot\/phone[^/]*\//u;
const shown = (/** @type {number} */ value) => Math.round(value).toLocaleString('en-US');

/**
 * The RED receipt texts a release's boot read earns: one per `boot/phone*` key over its hard cap (its caps.json entry, or
 * `cap` when given), with the key, its ms and the release tag. Hosted keys are CI's (meta PLAY-IN-30S D2), never judged here. Pure.
 * @param {Record<string, {value: number}>} measures play30's `--measures` file's `measures`, merged
 * @param {{caps: Record<string, any>}} caps budgets/caps.json
 * @param {{tag: string, cap?: number, ci?: number}} o
 * @returns {string[]}
 */
export function phoneBootReds(measures, caps, { tag, cap, ci }) {
  if (!TAG.test(tag)) throw new Error(`release-boot: ${tag} is no release tag`);
  const out = [];
  for (const [key, { value }] of Object.entries(measures)) {
    if (!PHONE.test(key)) continue;
    const entry = capFor(caps, key);
    const hard = cap ?? entry?.hard;
    if (typeof hard !== 'number' || !(value > hard)) continue;
    const decision = cap === undefined ? entry?.decision ?? 'no J-number' : 'forced cap';
    out.push(`RED budget ${key} over-hard: ${shown(value)} ms, over its ${shown(hard)} ms hard cap (${decision}) release ${tag}${ci === undefined ? '' : ` client ci ${ci}`}`);
  }
  return out;
}

/** One receipt line, as the log's other lanes write it. @param {string} lane @param {string} text @param {Date} [now] */
export const receiptLine = (lane, text, now = new Date()) => `${now.toISOString().slice(11, 16)} UTC ${lane} ${text}\n`;

/** The keys a read wrote that are no phone's (a host play30 refused: software GL or a slow CPU). @param {Record<string, unknown>} measures */
export const hostedKeys = measures => Object.keys(measures).filter(key => key.startsWith('boot/') && !PHONE.test(key));

/** @param {string} cwd @param {string} file @param {string[]} args @returns {Promise<number>} */
function run(cwd, file, args) {
  return new Promise((done, fail) => {
    const child = spawn(file, args, { cwd, stdio: 'inherit' });
    child.once('error', fail);
    child.once('close', code => { done(code ?? 1); });
  });
}

async function main() {
  const { values: o } = parseArgs({ options: { tag: { type: 'string' }, ci: { type: 'string' }, preview: { type: 'string' }, cap: { type: 'string' },
    out: { type: 'string' }, receipts: { type: 'string', default: RECEIPTS }, zone: { type: 'string', default: 'pine-hollow' } } });
  const tag = o.tag ?? '', ci = o.ci === undefined ? undefined : Number(o.ci), cap = o.cap === undefined ? undefined : Number(o.cap);
  if (!TAG.test(tag) || (o.ci === undefined) === (o.preview === undefined) || (ci !== undefined && !(Number.isSafeInteger(ci) && ci > 0))
    || (cap !== undefined && !(cap > 0))) {
    console.error('usage: release-boot.mjs --tag vX.Y.Z (--ci <main ci run id> | --preview <preview root>) [--cap <ms>] [--out <dir>] [--receipts <file>]');
    process.exit(2);
  }
  const lane = process.env.WS_LANE_NAME ?? 'release';
  if (!/^[a-z0-9][a-z0-9_-]*$/u.test(lane)) throw new Error('release-boot: use a simple WS_LANE_NAME');
  const receipts = resolve(o.receipts ?? RECEIPTS);
  const note = (/** @type {string} */ text) => { mkdirSync(resolve(receipts, '..'), { recursive: true }); appendFileSync(receipts, receiptLine(lane, text)); console.log(text); };
  const root = resolve(import.meta.dirname, '../../..');
  mkdirSync(join(root, 'tmp', lane), { recursive: true });
  const work = mkdtempSync(join(root, 'tmp', lane, `release-boot-${tag}-`));
  const out = o.out === undefined ? work : resolve(o.out);
  mkdirSync(out, { recursive: true });
  /** @type {() => void} */
  let unlock = () => undefined;
  try {
    let preview = o.preview === undefined ? '' : resolve(o.preview);
    if (ci !== undefined) {
      const client = join(work, 'client');
      if (await run(root, 'gh', ['run', 'download', String(ci), '-R', 'project-wildshard/engine', '-n', 'memory-pinned-client', '-D', client]) !== 0) {
        note(`NOTE ${tag} phone boot unread: main CI ${ci}'s memory-pinned-client did not download (it lives a day); read it with --preview`);
        return;
      }
      if (await run(client, 'tar', ['-xf', 'client.tar']) !== 0) throw new Error(`release-boot: ${client}/client.tar did not unpack`);
      rmSync(join(client, 'client.tar'), { force: true });
      preview = join(client, 'tmp/memory-ledger/preview');
    }
    if (!existsSync(join(preview, 'dist'))) throw new Error(`release-boot: ${preview} holds no built preview (dist/)`);
    // Meta QA 11-25 row 60: a load-time read holds desktop-gpu.lock, so lanes' heavy runs never share the GPU with it
    const { holdDesktopGpu } = await import('../memory/iphone/locks.mjs');
    unlock = await holdDesktopGpu(line => { console.log(`release-boot: ${line}`); });
    const play30 = join(root, 'src/scripts/loading-flow/play30.mjs');
    const webkit = join(out, 'boot-webkit.json'), cpu4 = join(out, 'boot-cpu4.json');
    const zone = o.zone ?? 'pine-hollow';
    await run(root, process.execPath, [play30, '--preview', preview, '--zone', zone, '--visits', 'first,return', '--measures', webkit]);
    await run(root, process.execPath, [play30, '--preview', preview, '--zone', zone, '--browser', 'chromium', '--throttle', '4', '--visits', 'first', '--measures', cpu4]);
    /** @type {Record<string, {value: number}>} */
    const measures = {};
    for (const file of [webkit, cpu4]) if (existsSync(file)) Object.assign(measures, JSON.parse(readFileSync(file, 'utf8')).measures);
    const reads = Object.entries(measures).map(([key, { value }]) => `${key} ${shown(value)} ms`).join(', ');
    console.log(`release-boot ${tag}: ${reads === '' ? 'nothing read' : reads}`);
    const hosted = hostedKeys(measures);
    if (Object.keys(measures).length === 0 || hosted.length > 0) {
      note(`NOTE ${tag} phone boot unread: ${hosted.length > 0 ? `this host is no phone (${hosted.join(', ')}); the MacBook reads it` : 'play30 wrote no measures'}`);
      return;
    }
    for (const text of phoneBootReds(measures, readCaps(root), { tag, ...(cap === undefined ? {} : { cap }), ...(ci === undefined ? {} : { ci }) })) note(text);
  } finally {
    unlock();
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(() => { process.exit(process.exitCode ?? 0); }, error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
