#!/usr/bin/env node
// Meta FAST-ENGINE-RELEASE FER8 (Jake: "we should have production fail fast if borked"): before any build, tag or upload,
// prove every input production needs, from its file on this Mac, with one cheap read each. On 11-26 the production page
// built twice without its signing key and a deleted ADMIN_TOKEN turned the pointers job red; each was found an hour in.
// The train (release-train.ts, before the cut) and the release timer (its first step) run it; a lane can run it alone.
// Every item runs at once and the whole check refuses inside 30 s, naming every failed item. It prints one line per item,
// `PASS`, `MISSING` or `BROKEN`, and never a value.
//
//   node src/scripts/release-preflight.mjs production vX.Y.Z
import {execFile} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {PUBLIC_ROOMS, RELEASE_PUBLIC_KEY} from './page-release/flow.mjs';
import {releasePublicKey} from './server-release/sign.mjs';

export const REPO = 'project-wildshard/engine';
export const BOX = 'wildshard-agent';
export const WORKER = 'wildshard-play';
export const SIGNING_KEY_FILE = '~/.config/wildshard/e7-release-signing.pem';
/** Each item's own bound; the whole run is under 30 s because every item runs at once. */
export const ITEM_MS = 25_000;

/**
 * @typedef {{status: number | null, stdout: string, stderr: string, timedOut: boolean}} Ran
 * @typedef {{home: string, readFile: (path: string) => string | undefined, run: (file: string, args: string[], timeoutMs: number) => Promise<Ran>,
 *   fetchStatus: (url: string) => Promise<number>, workflow: string, wrangler: string, pinnedKey?: string,
 *   browsers?: () => {total: number, releaseSlots: number, holders: number[], outside: number[]}}} PreflightDeps
 * @typedef {{item: string, status: 'PASS' | 'MISSING' | 'BROKEN', detail?: string}} Result
 */

const last = (/** @type {Ran} */ ran) => `${ran.stderr}\n${ran.stdout}`.split('\n').map(line => line.trim()).filter(Boolean).at(-1) ?? `exit ${ran.status}`;
/** @param {string} item @param {Ran} ran @param {string} what @returns {Result} */
const ranOk = (item, ran, what) => (ran.timedOut ? {item, status: 'BROKEN', detail: `${what} did not answer in time`}
  : ran.status === 0 ? {item, status: 'PASS'} : {item, status: 'BROKEN', detail: `${what} failed: ${last(ran)}`});

/** The secret names a workflow reads (`secrets.NAME`), GitHub's own token aside. @param {string} text */
export const workflowSecrets = text => [...new Set([...text.matchAll(/\bsecrets\.([A-Z][A-Z0-9_]*)\b/gu)].map(match => match[1] ?? ''))]
  .filter(name => name !== '' && name !== 'GITHUB_TOKEN').sort();

/**
 * Every production item, each a function that never throws.
 * @param {PreflightDeps} deps @returns {{item: string, check: () => Promise<Result>}[]}
 */
export function productionChecks(deps) {
  const ssh = (/** @type {string} */ command, /** @type {number} */ ms) => deps.run('ssh', ['-o', 'BatchMode=yes', '-o', `ConnectTimeout=${Math.floor(ms / 1000) - 2}`, BOX, command], ms);
  return [
    {item: 'signing key', check: () => {
      const pem = deps.readFile(SIGNING_KEY_FILE.replace(/^~/u, deps.home));
      if (pem === undefined) return Promise.resolve({item: 'signing key', status: 'MISSING', detail: `${SIGNING_KEY_FILE} does not exist`});
      let key;
      try { key = releasePublicKey(pem); } catch { return Promise.resolve({item: 'signing key', status: 'BROKEN', detail: `${SIGNING_KEY_FILE} does not parse as an Ed25519 key`}); }
      return Promise.resolve(key === (deps.pinnedKey ?? RELEASE_PUBLIC_KEY) ? {item: 'signing key', status: 'PASS'}
        : {item: 'signing key', status: 'BROKEN', detail: `${SIGNING_KEY_FILE}'s public key is not the pinned RELEASE_PUBLIC_KEY`});
    }},
    {item: 'cloudflare login', check: async () => ranOk('cloudflare login', await deps.run(deps.wrangler, ['whoami'], ITEM_MS), 'wrangler whoami')},
    {item: `cloudflare ${WORKER}`, check: async () => {
      const ran = await deps.run(deps.wrangler, ['versions', 'list', '--name', WORKER, '--json'], ITEM_MS);
      const result = ranOk(`cloudflare ${WORKER}`, ran, `wrangler versions list --name ${WORKER}`);
      if (result.status !== 'PASS') return result;
      try { if (JSON.parse(ran.stdout).length > 0) return result; } catch { /* below */ }
      return {item: `cloudflare ${WORKER}`, status: 'BROKEN', detail: `wrangler lists no version of ${WORKER}`};
    }},
    {item: 'github login', check: async () => ranOk('github login', await deps.run('gh', ['auth', 'status'], ITEM_MS), 'gh auth status')},
    {item: 'github secrets', check: async () => {
      const wanted = workflowSecrets(deps.workflow);
      const [repo, env] = await Promise.all([
        deps.run('gh', ['secret', 'list', '-R', REPO, '--json', 'name', '-q', '.[].name'], ITEM_MS),
        deps.run('gh', ['secret', 'list', '-R', REPO, '--env', 'production', '--json', 'name', '-q', '.[].name'], ITEM_MS)]);
      for (const ran of [repo, env]) if (ran.status !== 0 || ran.timedOut) return ranOk('github secrets', ran, 'gh secret list');
      const held = new Set(`${repo.stdout}\n${env.stdout}`.split('\n').map(line => line.trim()).filter(Boolean));
      const missing = wanted.filter(name => !held.has(name));
      return missing.length === 0 ? {item: 'github secrets', status: 'PASS', detail: `${wanted.length} names`}
        : {item: 'github secrets', status: 'MISSING', detail: `server-release.yml reads ${missing.join(', ')}, which neither the repo nor the production environment holds`};
    }},
    {item: `ssh ${BOX}`, check: async () => ranOk(`ssh ${BOX}`, await ssh('true', 20_000), `ssh ${BOX}`)},
    {item: 'cook config', check: async () => ranOk('cook config', await ssh('sudo -n /usr/local/sbin/wildshard-config show cook', ITEM_MS), 'wildshard-config show cook')},
    {item: 'cook health', check: async () => ranOk('cook health', await ssh('curl -fsS --max-time 5 http://127.0.0.1:8792/health', ITEM_MS), "the cook's /health")},
    ...PUBLIC_ROOMS.map(url => ({item: `rooms ${url}`, check: async () => {
      let status;
      try { status = await deps.fetchStatus(url); } catch (error) { return /** @type {Result} */ ({item: `rooms ${url}`, status: 'BROKEN', detail: `unreachable: ${error instanceof Error ? error.message : String(error)}`}); }
      return /** @type {Result} */ (status === 200 ? {item: `rooms ${url}`, status: 'PASS'} : {item: `rooms ${url}`, status: 'BROKEN', detail: `answered ${status}`});
    }})),
    // FER19: v0.1.109 found its browser slots full five minutes into local QA. Report it here, from the release's side.
    ...(deps.browsers === undefined ? [] : [{item: 'browser slots', check: () => {
      const status = /** @type {NonNullable<PreflightDeps['browsers']>} */ (deps.browsers)(), held = status.total - status.outside.length;
      return Promise.resolve(/** @type {Result} */ (held < status.releaseSlots
        ? {item: 'browser slots', status: 'PASS', detail: `${status.releaseSlots - held} of ${status.releaseSlots} free for the release; ${status.outside.length} outside the ledger not counted`}
        : {item: 'browser slots', status: 'BROKEN', detail: `the ledger's browsers hold all ${status.releaseSlots} slots (holders ${status.holders.join(', ')}); local QA would wait`}));
    }}]),
  ];
}

/**
 * Run every check at once, each bounded by `ITEM_MS`.
 * @param {{item: string, check: () => Promise<Result>}[]} checks @param {number} [ms]
 * @returns {Promise<{pass: boolean, results: Result[], lines: string[]}>}
 */
export async function preflight(checks, ms = ITEM_MS) {
  const results = await Promise.all(checks.map(({item, check}) => {
    /** @type {ReturnType<typeof setTimeout> | undefined} */ let timer;
    const late = new Promise(done => { timer = setTimeout(() => done({item, status: 'BROKEN', detail: `no answer in ${ms / 1000} s`}), ms); });
    const ran = check().catch(error => ({item, status: 'BROKEN', detail: error instanceof Error ? error.message : String(error)}));
    return /** @type {Promise<Result>} */ (Promise.race([ran, late]).finally(() => clearTimeout(timer)));
  }));
  const lines = results.map(row => `${row.status} ${row.item}${row.detail === undefined ? '' : `: ${row.detail}`}`);
  return {pass: results.every(row => row.status === 'PASS'), results, lines};
}

// --- CLI ---

/** @param {string} file @param {string[]} args @param {number} timeoutMs @returns {Promise<Ran>} */
const runFile = (file, args, timeoutMs) => new Promise(done => {
  execFile(file, args, {encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: {...process.env, NO_COLOR: '1'}}, (error, stdout, stderr) => {
    const code = /** @type {{code?: unknown, killed?: boolean} | null} */ (error);
    done({status: error === null ? 0 : typeof code?.code === 'number' ? code.code : 1, stdout: String(stdout), stderr: String(stderr), timedOut: code?.killed === true});
  });
});

/** @param {string[]} argv */
async function main(argv) {
  const [channel, tag] = argv;
  if (channel !== 'production' || tag === undefined || !/^v\d+\.\d+\.\d+$/u.test(tag)) {
    console.error('usage: node src/scripts/release-preflight.mjs production vX.Y.Z');
    return 2;
  }
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const {agentFetch} = await import('./agent-requests.mjs');
  const started = Date.now();
  const {pass, lines} = await preflight(productionChecks({
    home: homedir(),
    readFile: path => (existsSync(path) ? readFileSync(path, 'utf8') : undefined),
    run: runFile,
    fetchStatus: async url => (await agentFetch(url, {cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(20_000)})).status,
    workflow: readFileSync(join(root, '.github/workflows/server-release.yml'), 'utf8'),
    wrangler: join(root, 'node_modules/.bin/wrangler'),
    browsers: (await import('./browser-usage.mjs')).browserStatus,
  }));
  for (const line of lines) console.log(line);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (pass) { console.log(`release-preflight ${channel} ${tag}: PASS in ${seconds} s`); return 0; }
  console.error(`release-preflight ${channel} ${tag}: REFUSED in ${seconds} s: ${lines.filter(line => !line.startsWith('PASS')).length} item(s) failed (meta FAST-ENGINE-RELEASE FER8)`);
  return 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
