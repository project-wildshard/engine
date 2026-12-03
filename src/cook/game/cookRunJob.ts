/** Meta FAST-ENGINE-RELEASE FER2h: one cook job, the child the worker supervises (`runJob`), apart from the worker's queue,
 * store, publish and sweep. With `cookJob.ts` and `cook-job.mjs` it is what the cook hash covers (`src/scripts/cookHash.ts`):
 * what a job is handed (its grant, its caches, its limits) can change its bytes; how the worker orders, stores or sweeps them
 * cannot. `cookWorker.ts` re-exports all of it. */
// oxlint-disable-next-line import/no-nodejs-modules -- The cook worker supervises its cooks.
import {execFile, spawn} from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {existsSync, mkdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {basename, dirname, join, resolve as resolvePath, sep} from 'node:path';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {promisify} from 'node:util';
import {Scope} from '@wildshard/engine/app/scope';
import {MAX_SHARDFILE_BYTES} from '@wildshard/format/uploadCaps';
import type {CookJobReport} from './cookJob';
import type {ExpectedCopy} from './cookProvenance';
import {installedRuntimeReads} from './installedRuntimeReads';

/** A failed job's stderr in one line: its first error line ahead of the rest, so a code frame or report-only lines printed
 *  before it can't push the message out of the 600 characters (SF7: three tries of Nine Dragon said only "Invalid spawn file"). */
export function stderrSummary(stderr: string): string {
  const lines = stderr.trim().split('\n'), error = lines.find(line => /^\w*Error(?: \[\w+\])?: /u.test(line));
  return [...error === undefined ? [] : [error], ...lines.filter(line => line !== error).slice(0, 6)].join(' | ').slice(0, 600);
}

export interface CookLimits {
  readonly seconds: number;
  /** Resident set of the whole child, watched from here. */
  readonly memoryMB: number;
  /** V8's heap; below `memoryMB`, since buffers sit outside it. */
  readonly heapMB: number;
  /** The job's shardfile cap, when `api-server`'s has moved past D31's. */
  readonly maxBytes?: number;
  /** Host CPU grant, including the job's coordinating thread. */
  readonly cpuSlots?: number;
}

export const DEFAULT_LIMITS: CookLimits = {seconds: 1500, memoryMB: 6144, heapMB: 4096};

export interface JobOutcomeOk {readonly kind: 'cooked'; readonly report: CookJobReport; readonly peakMB: number}
/** `copy`: COOK-READS-MIGRATED CM1, the stored copy was refused, not the shard; the worker cooks the raw upload instead. */
export interface JobOutcomeRefused {readonly kind: 'refused'; readonly reason: string; readonly check?: CookJobReport['check']; readonly copy?: true}
export interface JobOutcomeKilled {readonly kind: 'killed'; readonly reason: string}
export type JobOutcome = JobOutcomeOk | JobOutcomeRefused | JobOutcomeKilled;

export interface JobLauncher {
  /** Node flags and script of one job; reads cover the repo and its installed runtime dependencies. */
  readonly root: string;
  readonly versionedOutput?: boolean;
  readonly execPath: string;
  readonly loader: string;
  readonly script: string;
  /** The host's prefix, such as `unshare --net`; a job never sees a route out. */
  readonly wrap: readonly string[];
  readonly limits: CookLimits;
  /** This engine's renderer fingerprint (J262). A job can't run git under `--permission`, so the worker hands it over;
   *  without it every author preparation cooks as `stale`. */
  readonly renderer?: string;
  /** SP1b4: a folder of cook preparation sidecars, `<hash>/<renderer>.tar`, recorded on this host (SP1b3). A job reads
   *  only its own shard's, on this renderer. */
  readonly sidecars?: string;
}

// oxlint-disable-next-line typescript/strict-void-return -- promisify takes execFile's callback form; nothing is dropped.
const run = promisify(execFile);
/** The child's resident set, or 0 once it has gone. */
async function rssMB(pid: number): Promise<number> {
  try { return Number((await run('ps', ['-o', 'rss=', '-p', String(pid)])).stdout.trim()) / 1024 || 0; } catch { return 0; }
}
const CAPTURE_BYTES = 2_000_000;
/** SF6e: a failed job's whole captured stderr goes to `<scratch>/logs/<job>.stderr.log` beside its work folder, which the
 *  worker removes, so the error's full stack outlives the 600-character summary (Nalati's "Invalid spawn parts" hid its
 *  caller). Returns the file, or undefined when nothing was printed or it could not be written. */
export function keepJobStderr(work: string, stderr: string): string | undefined {
  if (stderr.trim() === '') return undefined;
  try {
    const logs = join(dirname(work), 'logs'), file = join(logs, `${basename(work)}.stderr.log`);
    mkdirSync(logs, {recursive: true}); writeFileSync(file, stderr);
    return file;
  } catch { return undefined; }
}
const COOK_PHASE = /^phase (validation|proof|textures|client-packs|server-packs|server-files) (\d{1,8})ms$/gmu;

/** One child. Its stdout is a report or a refusal; anything else, a crash or a limit, is `killed`. */
/** FORMAT-PRUNE FP27c: `armed` is the catalogue's word for the shard, which the job passes to validation (`COOK_ARMED`). */
export function runJob(launcher: JobLauncher, tarball: string, out: string, expectedSlug?: string, reportPhases?: (phases: string) => void, sidecar?: string, armed?: boolean, metadata?: Readonly<{shardVersion?: string | undefined; expected?: ExpectedCopy | undefined; readsCopies?: boolean | undefined; copyOf?: string | undefined; copyCapBytes?: number | undefined}>): Promise<JobOutcome> {
  const {root, execPath, loader, script, wrap, limits} = launcher, work = dirname(out);
  const granted = process.env['WS_CPU_SLOTS'];
  const slots = [limits.cpuSlots, granted === undefined ? undefined : Number(granted)].filter((value): value is number => value !== undefined);
  if (slots.some(value => !Number.isSafeInteger(value) || value < 1)) throw new Error('Invalid cook CPU grant');
  const cpuSlots = slots.length === 0 ? undefined : Math.min(...slots);
  const cache = partFolder(dirname(work)), encodes = encodeFolder(dirname(work));
  // Node takes a path that doesn't exist yet for a file, which would deny the folder.
  mkdirSync(cache, {recursive: true}); mkdirSync(encodes, {recursive: true});
  // FER2b: a named cache outside the jobs folder is granted on its own, read and write.
  const within = (folder: string, parent: string): boolean => folder.startsWith(parent + sep);
  const outside = [...within(cache, dirname(work)) ? [] : [`--allow-fs-read=${cache}`],
    ...within(encodes, cache) ? [] : [`--allow-fs-read=${encodes}`, `--allow-fs-write=${encodes}`]];
  const node = [execPath, '--permission', `--allow-fs-read=${root}`, ...installedRuntimeReads(launcher,root).map(path=>`--allow-fs-read=${path}`), `--allow-fs-read=${dirname(work)}`, `--allow-fs-write=${work}`, `--allow-fs-write=${cache}`, ...outside, ...sidecar === undefined ? [] : [`--allow-fs-read=${sidecar}`], '--allow-worker',
    `--max-old-space-size=${limits.heapMB}`, '--stack-size=4000', '--no-warnings', '--import', loader, script, tarball, out, ...expectedSlug === undefined ? [] : [expectedSlug]];
  const [command = '', ...args] = [...wrap, ...node];
  return new Promise(resolve => {
    // No credentials, no home: the cook's only inputs are its arguments. The encoders' caches survive jobs: a spawn part is
    // decoded against its hash before use, and a texture is read only as a whole KTX2 under a key naming its settings.
    const child = spawn(command, args, {cwd: work, env: {PATH: process.env['PATH'] ?? '', WILDSHARD_SPAWN_PART_CACHE: cache, COOK_ENCODE_CACHE: encodes, NODE_ENV: 'production', ...(launcher.versionedOutput === true ? {COOK_VERSIONED_OUTPUT: '1'} : {}), COOK_MAX_SHARDFILE_BYTES: String(limits.maxBytes ?? MAX_SHARDFILE_BYTES),
      ...(cpuSlots === undefined ? {} : {COOK_CPU_SLOTS: String(cpuSlots)}), ...(launcher.renderer === undefined ? {} : {COOK_RENDERER: launcher.renderer}), ...(sidecar === undefined ? {} : {COOK_SIDECAR: sidecar}), ...(armed === undefined ? {} : {COOK_ARMED: String(armed)}), ...(metadata?.shardVersion === undefined ? {} : {COOK_SHARD_VERSION: metadata.shardVersion}), ...(metadata?.expected === undefined ? {} : {COOK_EXPECTED_CHAIN: metadata.expected.chainId, COOK_EXPECTED_DIGEST: metadata.expected.digest}), ...(metadata?.readsCopies === true ? {COOK_READS_COPIES: '1'} : {}), ...(metadata?.copyOf === undefined ? {} : {COOK_COPY_OF: metadata.copyOf}), ...(metadata?.copyCapBytes === undefined ? {} : {COOK_COPY_CAP_BYTES: String(metadata.copyCapBytes)})}, stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '', stderr = '', peak = 0, why: string | undefined;
    const take = (text: string, kept: string): string => (kept + text).slice(-CAPTURE_BYTES);
    child.stdout.setEncoding('utf8').on('data', (text: string) => { stdout = take(text, stdout); });
    child.stderr.setEncoding('utf8').on('data', (text: string) => { stderr = take(text, stderr); });
    const kill = (reason: string): void => { why ??= reason; child.kill('SIGKILL'); };
    const scope = new Scope('cook job');
    const sample = async (pid: number): Promise<void> => {
      const mb = await rssMB(pid);
      peak = Math.max(peak, mb);
      if (mb > limits.memoryMB) kill(`past ${limits.memoryMB} MB resident`);
    };
    scope.timeout(limits.seconds * 1000, () => { kill(`past ${limits.seconds} s`); });
    scope.interval(250, () => { if (child.pid !== undefined) void sample(child.pid); });
    child.on('error', error => { scope.dispose(); resolve({kind: 'killed', reason: error.message}); });
    child.on('close', (code, signal) => {
      scope.dispose();
      const phases = [...stdout.matchAll(COOK_PHASE)].slice(-6).map(([, phase, elapsedMs]) => `${phase}@${elapsedMs}ms`);
      if (phases.length > 0) reportPhases?.(phases.join(', '));
      const resultFile = `${out}.result.json`;
      let last: string;
      try {
        if (existsSync(resultFile) && statSync(resultFile).size > 16_777_216) throw new Error('Cook result exceeds transport capacity');
        last = existsSync(resultFile) ? readFileSync(resultFile, 'utf8') : stdout.trim().split('\n').at(-1) ?? '';
      }
      catch { resolve({kind: 'killed', reason: 'Unreadable cook result'}); return; }
      if (why !== undefined) { resolve({kind: 'killed', reason: why}); return; }
      if (code === 3) { resolve(refusal(last)); return; }
      if (code === 0) {
        try { resolve({kind: 'cooked', report: JSON.parse(last) as CookJobReport, peakMB: peak}); }
        catch { resolve({kind: 'killed', reason: 'Invalid cook result'}); }
        return;
      }
      const log = keepJobStderr(work, stderr);
      resolve({kind: 'killed', reason: `exit ${code ?? signal ?? 'unknown'}: ${stderrSummary(stderr)}${log === undefined ? '' : ` (full stderr: ${log})`}`});
    });
  });
}
function refusal(line: string): JobOutcomeRefused {
  try {
    const value = JSON.parse(line) as {readonly refused?: unknown; readonly check?: CookJobReport['check']; readonly copy?: unknown};
    return {kind: 'refused', reason: typeof value.refused === 'string' ? value.refused : 'refused', ...(value.check === undefined ? {} : {check: value.check}), ...(value.copy === true ? {copy: true} : {})};
  } catch { return {kind: 'refused', reason: 'refused'}; }
}

/** SF21: the texture encode cache of the jobs under `jobs`: `COOK_ENCODE_CACHE` when the caller names one that outlives them
 *  (`zone-cook-entry.mjs` keeps one across its runs), else the jobs folder's own `cache/encodes`, which every try shares.
 *  @param {string} jobs */
export function encodeFolder(jobs: string): string {
  const named = process.env['COOK_ENCODE_CACHE'];
  return named === undefined || named === '' ? join(jobs, 'cache', 'encodes') : resolvePath(named);
}

/** Meta FAST-ENGINE-RELEASE FER2b: the spawn part (Brotli) cache of the jobs under `jobs`: `COOK_PART_CACHE` when the caller
 *  names one that outlives them (the MacBook's prefill keeps one under ~/.cache/wildshard/cook-cache), else the jobs folder's
 *  own `cache`. A part is read back only after it decodes to the hash it is kept under (`spawnParts.ts`).
 *  @param {string} jobs */
export function partFolder(jobs: string): string {
  const named = process.env['COOK_PART_CACHE'];
  return named === undefined || named === '' ? join(jobs, 'cache') : resolvePath(named);
}
