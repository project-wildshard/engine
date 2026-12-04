#!/usr/bin/env node
// ENGINE-BENCHMARKS EB15 and EB16: the Node tick bench. It times the real room tick (`NetRoom.tick()` on a pinned product, 32 real
// NetClient bots over the real codec: test/fixtures/roomTick.ts, the loop `net-bots` asserts on) outside Vitest, one fresh Node
// process per run, says how noisy the host is, and compares two commits' server code.
//   node src/scripts/bench/tick.mjs <slug> [--runs 20] [--out <file.json>]    300 warm and 1,800 timed ticks a run
//   node src/scripts/bench/tick.mjs <slug> --smoke                            2 runs of 10 warm and 60 timed ticks
//   node src/scripts/bench/tick.mjs compare <A> <B> <slug> [--pairs 5] [--repeat 1] [--patch-b <file.patch>] [--out <file.json>]
//   node src/scripts/bench/tick.mjs <slug> --runs 1 --measures <file.json>   EB17: also write `save/<slug>/chars` for budgets
// Each run keeps every timed tick and reports its p50, p95, p99 and mean, the work's digest (SHA-256 of the serialized host
// snapshot after the last tick) and every byte the bots sent and heard. Across runs: the median of run medians and the noise,
// their relative MAD. Every run must do the same work: one digest and one byte count, or the bench exits 1.
// EB17: every run then saves the host (test/fixtures/bench/saveCycle.ts): snapshot, serialize, decode and restore, timed apart,
// and the serialized length. A restored host whose own save differs fails the run. The length is exact: `--measures` writes it
// as the budget `save/<slug>/chars` (budgets/caps.json, a soft line only, D5; budgets.yml judges it). The save times are read
// only through `compare`, which prints each step's median B/A ratio beside the tick verdict.
// The bundle is the checkout's own server code, built by build-server.mjs `--entry tick=test/fixtures/bench/tickEntry.ts` into
// tmp/bench/<tree>/ and rebuilt when any tracked file changed. Products are this checkout's pins (`pnpm pins`), found as
// `builtFolder` finds them.
// `compare` (EB16) exports both commits (any ref; fetched when missing) to tmp/bench/trees/ with `git archive`, as mmo-bots.mjs
// `--server-from` does, copies this checkout's harness (HARNESS) into each so an older commit runs today's loop, installs and
// builds each with its own build-server.mjs, then runs them ABBA (A B, B A, ...) for `--pairs` pairs under one admission, on
// this checkout's products. The verdict (tick-stats.mjs `compareVerdict`): **faster** or **slower** when the median pair ratio
// is past max(2 %, 3 x the pair ratios' noise) and 4 of 5 pairs agree, else **no change**; different digests or wire bytes read
// **not the same work**. The noise is the spread of the pair ratios, not of the run medians (D7, Jake 2026-12-03 "2+3").
// It is a coarse tool (D7). The smallest change it reliably catches on hosted macOS, measured as the line 9 of 10 compares
// stay under (20 compares a slug, 10 A against A and 10 with the planted 1 ms, runs 47228843977, 47235505856, 47235651014
// and 47235655614, 2026-12-03): driftwood-isle about 17 %, sunscar-dunes about 22 %. A smaller change can read slower,
// but a no change verdict does not rule it out. The planted 1 ms per tick (about 30 to 45 % on these hosts) read slower
// 10 of 10 on Driftwood and 9 of 10 on Sunscar; A against A read no change 9 of 10 and 10 of 10. `--patch-b` applies a patch to B's tree first: a scratch commit that never leaves the runner (EB16's planted 1 ms).
// How a lane proves a server speed-up with it (a tool, never a push gate, D4): profile, make the change in a scratch commit,
// compare its parent against it on hosted macOS (bench.yml, `mode: compare`; `--smoke`-sized local runs only), and keep the
// change only on a **faster** verdict with the owning tests green. bench.yml also compares every release tag with the one
// before (D3).
// Load (meta ENGINE-BENCHMARKS, Jake's MacBook hit load 50 on 2026-12-03): the whole bench holds one cpu-admission slot, and it
// refuses to time while the 1-minute load is over cores / 4 plus one (the bench's own process), waiting up to --settle seconds
// (default 180) for it to fall. A run during which the load crossed that line is marked `disturbed`. `--smoke` proves the
// bench works, not a time: it never refuses. Timing verdicts run on GitHub-hosted macOS (.github/workflows/bench.yml, D2), a VM
// of its own whose load reads 37 to 40 on 3 cores (`loadApplies`): there the load is recorded, not applied.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { readBuiltShardfile } from '../built-folder.mjs';
import { pinnedContentKeys } from '../shard-size-gate.mjs';
import { holdCpu } from '../cpu-admission.mjs';
import { abba, across, compareVerdict, median, summarize } from './tick-stats.mjs';

export const ROOT = resolve(import.meta.dirname, '..', '..', '..');
/** The harness files a bench bundle is built from; EB16 copies them into an exported commit, so an older commit runs today's loop. */
export const HARNESS = ['test/fixtures/roomTick.ts', 'test/fixtures/bench/tickEntry.ts', 'test/fixtures/bench/saveCycle.ts'];
export const FULL = { warm: 300, ticks: 1800 }, SMOKE = { warm: 10, ticks: 60, runs: 2 };
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/u;

/** The load a timed run may start under and stay under: a quarter of the cores, plus one for the bench itself.
 * @param {number} [cores] */
export const loadLine = (cores = availableParallelism()) => cores / 4 + 1;
/** A GitHub-hosted runner is a VM of its own, and its load says nothing about other work: hosted macOS read a 1-minute load of
 *  37 to 40 on 3 cores while the bench alone ran (bench.yml run 47205358424). There the line is recorded, never applied.
 * @param {NodeJS.ProcessEnv} [env] */
export const loadApplies = (env = process.env) => env['RUNNER_ENVIRONMENT'] !== 'github-hosted';
const sleep = (/** @type {number} */ ms) => new Promise(done => { setTimeout(done, ms); });

/** Wait for the 1-minute load to fall under the line, up to `settle` seconds; throws when it never does.
 * @param {number} settle @param {(row: Record<string, unknown>) => void} note */
export async function settleLoad(settle, note) {
  const line = loadLine(), until = Date.now() + settle * 1000;
  if (!loadApplies()) return loadavg()[0] ?? 0;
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

/** @typedef {{ snapshotMs: number, serializeMs: number, decodeMs: number, restoreMs: number, chars: number, restoredDigest: string }} SaveRow */
/** EB17's timed save steps. */
export const SAVE_STEPS = /** @type {const} */ (['snapshotMs', 'serializeMs', 'decodeMs', 'restoreMs']);

/** EB17: the save's length as a budget measure, keyed by the pin it was measured on. @param {string} slug @param {number} chars */
export function saveMeasures(slug, chars) {
  return { measures: { [`save/${slug}/chars`]: { value: chars, contentKey: pinnedContentKeys(ROOT)[slug] ?? 'engine' } } };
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
      const row = /** @type {{ samples: number[], digest: string, wireBytes: number, creatures: number, moved: number, save: SaveRow }} */ (JSON.parse(line));
      if (row.save.restoredDigest !== row.digest) { fail(new Error(`the restored host's save differs: ${row.save.restoredDigest} after ${row.digest}`)); return; }
      done({ ...summarize(row.samples), samples: row.samples, digest: row.digest, wireBytes: row.wireBytes, creatures: row.creatures, moved: row.moved, save: row.save,
        load: Number(peak.toFixed(2)), disturbed: loadApplies() && peak > loadLine() });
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

/** A commit, as a full SHA; fetched from origin when this clone lacks it. @param {string} ref */
export function commitOf(ref) {
  if (!/^[\w./-]{1,100}$/u.test(ref) || ref.startsWith('-')) throw new Error(`not a commit or tag: ${ref}`);
  const resolveRef = () => execFileSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd: ROOT, encoding: 'utf8' }).trim();
  try { return resolveRef(); } catch { execFileSync('git', ['fetch', '--quiet', 'origin', ref], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] }); }
  try { return resolveRef(); } catch { return execFileSync('git', ['rev-parse', 'FETCH_HEAD^{commit}'], { cwd: ROOT, encoding: 'utf8' }).trim(); }
}

/** EB16: `sha`'s tree with this checkout's harness (and `patch`, if any) in tmp/bench/trees/, installed and built once; returns
 * its bundle. @param {string} sha @param {string | undefined} patch @param {(row: Record<string, unknown>) => void} note */
export function commitBundle(sha, patch, note) {
  const harness = createHash('sha256');
  for (const path of HARNESS) harness.update(readFileSync(join(ROOT, path)));
  const patchBytes = patch === undefined ? undefined : readFileSync(resolve(patch));
  if (patchBytes !== undefined) harness.update(patchBytes);
  const key = `${sha.slice(0, 12)}-${harness.digest('hex').slice(0, 12)}`, tree = join(ROOT, 'tmp/bench/trees', key), out = join(tree, 'tmp/bench-bundle'), bundle = join(out, 'tick.mjs');
  if (existsSync(join(tree, '.bench-ready'))) return bundle;
  rmSync(tree, { recursive: true, force: true });
  mkdirSync(tree, { recursive: true });
  const begun = performance.now();
  execFileSync('tar', ['-x', '-C', tree], { input: execFileSync('git', ['archive', sha], { cwd: ROOT, maxBuffer: 1 << 30 }) });
  for (const path of HARNESS) { mkdirSync(dirname(join(tree, path)), { recursive: true }); copyFileSync(join(ROOT, path), join(tree, path)); }
  if (patchBytes !== undefined) {
    // The tree sits inside this checkout, where a plain `git apply` skips every path outside the folder: stop git finding the repo.
    const env = { ...process.env, GIT_CEILING_DIRECTORIES: dirname(tree) };
    execFileSync('git', ['apply', '--whitespace=nowarn', '-'], { cwd: tree, input: patchBytes, env, stdio: ['pipe', 'ignore', 'inherit'] });
    execFileSync('git', ['apply', '--reverse', '--check', '-'], { cwd: tree, input: patchBytes, env, stdio: ['pipe', 'ignore', 'inherit'] });
  }
  // As mmo-bots.mjs: CI=1 keeps the install non-interactive; --config.ci=false keeps the global store on, which pnpm drops under ci.
  execFileSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--ignore-scripts', '--reporter=silent', '--config.ci=false'], { cwd: tree, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, CI: '1' } });
  buildBundle(tree, out, key);
  writeFileSync(join(tree, '.bench-ready'), `${sha}\n`);
  note({ step: 'built', commit: sha, ...(patch === undefined ? {} : { patch }), seconds: Math.round((performance.now() - begun) / 1000) });
  return bundle;
}

/** A run as a compare report keeps it: no samples. @param {Record<string, unknown>} run */
const brief = ({ samples: _samples, ...rest }) => rest;

/** EB16: `repeat` compares of A against B, `pairs` ABBA pairs each, on one host under one admission.
 * @param {{ a: string, b: string, slug: string, pairs: number, repeat: number, patch?: string | undefined, size: { warm: number, ticks: number }, smoke: boolean, settle: number, note: (row: Record<string, unknown>) => void }} options */
export async function compare({ a, b, slug, pairs, repeat, patch, size, smoke, settle, note }) {
  const product = productOf(slug), shaA = commitOf(a), shaB = commitOf(b);
  const bundles = { A: commitBundle(shaA, undefined, note), B: commitBundle(shaB, patch, note) }, compares = [];
  for (let round = 0; round < repeat; round++) {
    /** @type {{ a: any, b: any }[]} */
    const done = [];
    for (const order of abba(pairs)) {
      /** @type {Record<string, any>} */
      const pair = {};
      for (const side of order) {
        if (!smoke) await settleLoad(settle, note);
        pair[side] = await runOnce(bundles[side], product, size);
      }
      done.push({ a: pair['A'], b: pair['B'] });
      note({ step: 'pair', slug, compare: round + 1, pair: done.length, a: round4(pair['A'].p50), b: round4(pair['B'].p50), ratio: round4(pair['B'].p50 / pair['A'].p50) });
    }
    const verdict = compareVerdict(done), save = Object.fromEntries(SAVE_STEPS.map(step => [step, round4(median(done.map(pair => pair.b.save[step] / pair.a.save[step])))]));
    compares.push({ ...verdict, save, pairs: done.map(pair => ({ a: brief(pair.a), b: brief(pair.b) })) });
    console.info(`compare ${slug} A ${a} (${shaA.slice(0, 9)}) B ${b} (${shaB.slice(0, 9)})${patch === undefined ? '' : ' + patch'}: ${verdict.verdict}, median ratio ${verdict.ratio.toFixed(4)} `
      + `(line ${(verdict.line * 100).toFixed(2)} %, pair noise ${(verdict.noise * 100).toFixed(2)} %, run noise ${(verdict.runNoise * 100).toFixed(2)} %), ${String(verdict.agree)} of ${String(pairs)} pairs agree; `
      + `save B/A ${SAVE_STEPS.map(step => `${step.replace('Ms', '')} ${String(save[step])}`).join(', ')}`);
  }
  if (repeat > 1) {
    /** @type {Map<string, number>} */
    const tally = new Map();
    for (const row of compares) tally.set(row.verdict, (tally.get(row.verdict) ?? 0) + 1);
    const counts = [...tally].map(([verdict, count]) => `${verdict} ${String(count)}`).join(', ');
    console.info(`compare ${slug} A ${a} B ${b}${patch === undefined ? '' : ' + patch'}: ${String(repeat)} compares: ${counts}`);
  }
  return { slug, ...size, a: { ref: a, sha: shaA }, b: { ref: b, sha: shaB, ...(patch === undefined ? {} : { patch }) }, pairs, compares };
}
const round4 = (/** @type {number} */ value) => Number(value.toFixed(4));

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { runs: { type: 'string' }, smoke: { type: 'boolean', default: false }, out: { type: 'string' }, settle: { type: 'string', default: '180' },
    pairs: { type: 'string', default: '5' }, repeat: { type: 'string', default: '1' }, 'patch-b': { type: 'string' }, measures: { type: 'string' } } });
  const isCompare = positionals[0] === 'compare', [slug] = isCompare ? positionals.slice(3) : positionals;
  if (slug === undefined || positionals.length !== (isCompare ? 4 : 1)) throw new Error('usage: tick.mjs <slug> [--runs 20] [--smoke] [--out file.json] | tick.mjs compare <A> <B> <slug> [--pairs 5] [--repeat 1] [--patch-b file]');
  const smoke = values.smoke, runs = Number(values.runs ?? (smoke ? SMOKE.runs : 20)), settle = Number(values.settle), pairs = Number(values.pairs), repeat = Number(values.repeat);
  if (!Number.isInteger(runs) || runs < 1 || runs > 200 || !Number.isFinite(settle) || settle < 0) throw new Error('--runs is 1 to 200, --settle a number of seconds');
  if (!Number.isInteger(pairs) || pairs < 1 || pairs > 50 || !Number.isInteger(repeat) || repeat < 1 || repeat > 20) throw new Error('--pairs is 1 to 50, --repeat 1 to 20');
  const note = (/** @type {Record<string, unknown>} */ row) => { console.info(JSON.stringify({ at: 'tick', ...row })); };
  productOf(slug);
  const size = smoke ? { warm: SMOKE.warm, ticks: SMOKE.ticks } : FULL;
  const host = { platform: process.platform, arch: process.arch, cores: availableParallelism(), node: process.version };
  const grant = await holdCpu(1, { inherit: true });
  try {
    if (isCompare) {
      const [, a = '', b = ''] = positionals;
      const result = await compare({ a, b, slug, pairs, repeat, patch: values['patch-b'], size, smoke, settle, note });
      if (values.out !== undefined) writeFileSync(resolve(values.out), `${JSON.stringify({ host, ...result })}\n`);
      return;
    }
    const key = treeKey(), out = join(ROOT, 'tmp/bench', key);
    mkdirSync(out, { recursive: true });
    const bundle = existsSync(join(out, 'tick.mjs')) ? join(out, 'tick.mjs') : buildBundle(ROOT, out, key);
    note({ step: 'built', tree: key, cores: availableParallelism(), line: loadLine() });
    const result = await series({ bundle, slug, runs, size, smoke, settle, note });
    const report = { tree: key, host, ...result };
    if (values.out !== undefined) writeFileSync(resolve(values.out), `${JSON.stringify(report)}\n`);
    const { summary } = result, first = result.runs[0];
    if (values.measures !== undefined && first !== undefined && summary.sameWork) writeFileSync(resolve(values.measures), `${JSON.stringify(saveMeasures(slug, first.save.chars))}\n`);
    console.info(`tick ${slug}: ${String(runs)} runs of ${String(size.ticks)} ticks, median of run medians ${summary.median.toFixed(3)} ms, noise ${(summary.noise * 100).toFixed(2)} %, `
      + `${summary.sameWork ? `one digest ${String(summary.digests[0]).slice(0, 12)}, ${String(summary.wireBytes[0])} wire bytes` : `NOT THE SAME WORK: ${String(summary.digests.length)} digests, ${String(summary.wireBytes.length)} byte counts`}`
      + `${result.runs.some(run => run.disturbed) ? `, ${String(result.runs.filter(run => run.disturbed).length)} disturbed` : ''}`
      + `${first === undefined ? '' : `; save ${String(first.save.chars)} chars, ${SAVE_STEPS.map(step => `${step.replace('Ms', '')} ${median(result.runs.map(run => run.save[step])).toFixed(1)} ms`).join(', ')}`}`);
    if (!summary.sameWork) process.exitCode = 1;
  } finally { await grant.release(); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
