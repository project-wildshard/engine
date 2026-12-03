#!/usr/bin/env node
// ENGINE-BENCHMARKS EB15: the Node tick bench. It times the real room tick (`NetRoom.tick()` on a pinned product, 32 real
// NetClient bots over the real codec: test/fixtures/roomTick.ts, the loop `net-bots` asserts on) outside Vitest, one fresh Node
// process per run, and says how noisy the host is.
//   node src/scripts/bench/tick.mjs <slug> [--runs 20] [--out <file.json>]    300 warm and 1,800 timed ticks a run
//   node src/scripts/bench/tick.mjs <slug> --smoke                            2 runs of 10 warm and 60 timed ticks
// Each run keeps every timed tick and reports its p50, p95, p99 and mean, the work's digest (SHA-256 of the serialized host
// snapshot after the last tick) and every byte the bots sent and heard. Across runs: the median of run medians and the noise,
// their relative MAD. Every run must do the same work: one digest and one byte count, or the bench exits 1.
// The bundle is the checkout's own server code, built by build-server.mjs `--entry tick=test/fixtures/bench/tickEntry.ts` into
// tmp/bench/<tree>/ and rebuilt when any tracked file changed. Products are this checkout's pins (`pnpm pins`), found as `builtFolder` finds them.
// Load (meta ENGINE-BENCHMARKS, Jake's MacBook hit load 50 on 2026-12-03): the whole bench holds one cpu-admission slot, and it
// refuses to time while the 1-minute load is over cores / 4 plus one (the bench's own process), waiting up to --settle seconds
// (default 180) for it to fall. A run during which the load crossed that line is marked `disturbed`. `--smoke` proves the
// bench works, not a time: it never refuses. Timing verdicts run on GitHub-hosted macOS (.github/workflows/bench.yml, D2).
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { readBuiltShardfile } from '../built-folder.mjs';
import { holdCpu } from '../cpu-admission.mjs';
import { across, summarize } from './tick-stats.mjs';

export const ROOT = resolve(import.meta.dirname, '..', '..', '..');
/** The harness files a bench bundle is built from; EB16 copies them into an exported commit, so an older commit runs today's loop. */
export const HARNESS = ['test/fixtures/roomTick.ts', 'test/fixtures/bench/tickEntry.ts'];
export const FULL = { warm: 300, ticks: 1800 }, SMOKE = { warm: 10, ticks: 60, runs: 2 };
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/u;

/** The load a timed run may start under and stay under: a quarter of the cores, plus one for the bench itself.
 * @param {number} [cores] */
export const loadLine = (cores = availableParallelism()) => cores / 4 + 1;
const sleep = (/** @type {number} */ ms) => new Promise(done => { setTimeout(done, ms); });

/** Wait for the 1-minute load to fall under the line, up to `settle` seconds; throws when it never does.
 * @param {number} settle @param {(row: Record<string, unknown>) => void} note */
export async function settleLoad(settle, note) {
  const line = loadLine(), until = Date.now() + settle * 1000;
  for (;;) {
    const load = loadavg()[0] ?? 0;
    if (load <= line) return load;
    if (Date.now() >= until) throw new Error(`load ${load.toFixed(2)} stayed over the line ${line.toFixed(2)} for ${String(settle)} s: not timing on a busy host`);
    note({ step: 'waiting for load', load: Number(load.toFixed(2)), line });
    await sleep(5000);
  }
}

/** A bench bundle for the tree at `tree`, built once per tree content into `out`; returns the bundle's tick.mjs.
 * @param {string} tree @param {string} out @param {string} build */
export function buildBundle(tree, out, build) {
  const entry = join(out, 'tick.mjs');
  execFileSync(process.execPath, ['src/scripts/build-server.mjs', '--build', build, '--out', out, '--entry', 'tick=test/fixtures/bench/tickEntry.ts'], { cwd: tree, stdio: ['ignore', 'ignore', 'inherit'] });
  if (!existsSync(entry)) throw new Error(`build-server wrote no ${entry}`);
  return entry;
}

/** The checkout's tree identity: HEAD plus a hash of the tracked diff, so an edited tree rebuilds. */
function treeKey() {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const diff = execFileSync('git', ['diff', 'HEAD', '--binary'], { cwd: ROOT, maxBuffer: 1 << 30 });
  const untracked = HARNESS.filter(path => existsSync(join(ROOT, path))).map(path => readFileSync(join(ROOT, path)));
  return `${head.slice(0, 12)}-${createHash('sha256').update(diff).update(Buffer.concat(untracked)).digest('hex').slice(0, 12)}`;
}

/** One run: a fresh Node process on the bundle. @param {string} bundle @param {string} product @param {{ warm: number, ticks: number }} size */
export function runOnce(bundle, product, size) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [bundle, JSON.stringify({ product, ...size })], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
    /** @type {Buffer[]} */
    const chunks = [];
    let peak = loadavg()[0] ?? 0;
    const watch = setInterval(() => { peak = Math.max(peak, loadavg()[0] ?? 0); }, 1000);
    child.stdout.on('data', (/** @type {Buffer} */ chunk) => { chunks.push(chunk); });
    child.once('error', fail);
    child.once('close', code => {
      clearInterval(watch);
      peak = Math.max(peak, loadavg()[0] ?? 0);
      if (code !== 0) { fail(new Error(`tick run exited ${String(code)}`)); return; }
      const line = Buffer.concat(chunks).toString().trim().split('\n').at(-1) ?? '';
      const row = /** @type {{ samples: number[], digest: string, wireBytes: number, creatures: number, moved: number }} */ (JSON.parse(line));
      done({ ...summarize(row.samples), samples: row.samples, digest: row.digest, wireBytes: row.wireBytes, creatures: row.creatures, moved: row.moved,
        load: Number(peak.toFixed(2)), disturbed: peak > loadLine() });
    });
  });
}

/** The product folder this checkout's pins installed for `slug`, found as the tests find it (`builtFolder`). @param {string} slug */
export function productOf(slug) {
  if (!SLUG.test(slug)) throw new Error(`not a slug: ${slug}`);
  return readBuiltShardfile(ROOT, slug);
}

/** `runs` runs of one bundle on one slug, with the across-run figures. Throws when the runs did different work.
 * @param {{ bundle: string, slug: string, runs: number, size: { warm: number, ticks: number }, smoke: boolean, settle: number, note: (row: Record<string, unknown>) => void }} options */
export async function series({ bundle, slug, runs, size, smoke, settle, note }) {
  const product = productOf(slug), rows = [];
  for (let index = 0; index < runs; index++) {
    if (!smoke) await settleLoad(settle, note);
    const row = /** @type {Awaited<ReturnType<typeof runOnce>> & Record<string, unknown>} */ (await runOnce(bundle, product, size));
    note({ step: 'run', slug, run: index + 1, p50: round(row.p50), p95: round(row.p95), p99: round(row.p99), mean: round(row.mean), digest: row.digest.slice(0, 12), wireBytes: row.wireBytes, load: row.load, ...(row.disturbed ? { disturbed: true } : {}) });
    rows.push(row);
  }
  const summary = across(rows);
  return { slug, ...size, summary, runs: rows };
}
const round = (/** @type {number} */ value) => Number(value.toFixed(4));

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { runs: { type: 'string' }, smoke: { type: 'boolean', default: false }, out: { type: 'string' }, settle: { type: 'string', default: '180' } } });
  const [slug] = positionals;
  if (slug === undefined || positionals.length !== 1) throw new Error('usage: tick.mjs <slug> [--runs 20] [--smoke] [--out file.json]');
  const smoke = values.smoke, runs = Number(values.runs ?? (smoke ? SMOKE.runs : 20)), settle = Number(values.settle);
  if (!Number.isInteger(runs) || runs < 1 || runs > 200 || !Number.isFinite(settle) || settle < 0) throw new Error('--runs is 1 to 200, --settle a number of seconds');
  const note = (/** @type {Record<string, unknown>} */ row) => { console.info(JSON.stringify({ at: 'tick', ...row })); };
  productOf(slug);
  const grant = await holdCpu(1, { inherit: true });
  try {
    const key = treeKey(), out = join(ROOT, 'tmp/bench', key);
    mkdirSync(out, { recursive: true });
    const bundle = existsSync(join(out, 'tick.mjs')) ? join(out, 'tick.mjs') : buildBundle(ROOT, out, key);
    note({ step: 'built', tree: key, cores: availableParallelism(), line: loadLine() });
    const size = smoke ? { warm: SMOKE.warm, ticks: SMOKE.ticks } : FULL;
    const result = await series({ bundle, slug, runs, size, smoke, settle, note });
    const report = { tree: key, host: { platform: process.platform, arch: process.arch, cores: availableParallelism(), node: process.version }, ...result };
    if (values.out !== undefined) writeFileSync(resolve(values.out), `${JSON.stringify(report)}\n`);
    const { summary } = result;
    console.info(`tick ${slug}: ${String(runs)} runs of ${String(size.ticks)} ticks, median of run medians ${summary.median.toFixed(3)} ms, noise ${(summary.noise * 100).toFixed(2)} %, `
      + `${summary.sameWork ? `one digest ${String(summary.digests[0]).slice(0, 12)}, ${String(summary.wireBytes[0])} wire bytes` : `NOT THE SAME WORK: ${String(summary.digests.length)} digests, ${String(summary.wireBytes.length)} byte counts`}`
      + `${result.runs.some(run => run.disturbed) ? `, ${String(result.runs.filter(run => run.disturbed).length)} disturbed` : ''}`);
    if (!summary.sameWork) process.exitCode = 1;
  } finally { await grant.release(); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
