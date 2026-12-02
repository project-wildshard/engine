#!/usr/bin/env node
// Meta FAST-ENGINE-RELEASE FER2g (grill Q3, Q8, Q21): cook ahead on every green main, so a release's prefill finds every
// pinned zone's index already made. A LaunchAgent on the MacBook (J482) runs this every 10 minutes: it takes the newest main
// commit whose `ci` passed, and when that commit's cook (src/cook/game/cook-version.json) lacks indexes, it cooks them from a
// clean clone at that commit with that commit's own cook-prefill.mjs, under cook.lock (which the train's prefill shares). It
// skips while desktop-gpu.lock is held (a GPU measurement runs; Q21: no other pause), while main-watch says main is red, and
// (FER14, v0.1.108) while release.lock is held: a release in flight owns the cooked indexes it prefilled.
// A cook writes `cook-ahead DONE <sha> ...` or `cook-ahead RED <sha> ...`; meta's Alarms list shows the red. FER17: then it
// rehearses that green main once (release-rehearsal.mjs, in its clone), and the release timer and train cut only a PASS.
//
//   node src/scripts/cook-ahead.mjs [--dry-run]       the decision; cooks nothing (the default)
//   node src/scripts/cook-ahead.mjs --live            decide, and cook when due (the LaunchAgent)
//   node src/scripts/cook-ahead.mjs --install [--live] install io.wildshard.cook-ahead (a dry run unless --live)
import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DESKTOP_GPU_LOCK} from './memory/iphone/locks.mjs';
import {lockPath, running, takeLock} from './release-lock.mjs';
import {rehearsalVerdict} from './release-rehearsal.mjs';
import {mainGreen} from './release-now.mjs';

export const LANE = 'cook-ahead';
export const LABEL = 'io.wildshard.cook-ahead';
/** The lock a cook of the pinned zones holds on this Mac: this script's and the train's prefill (`cook-prefill.mjs`). */
export const cookLockPath = (env = process.env) => env.WS_COOK_LOCK ?? join(homedir(), '.cache', 'wildshard', 'cook.lock');

/**
 * Cook ahead now? Every gate is cheap except `missing`, which a caller reads only once the others pass.
 * @param {{ gpuHeld: boolean, green: boolean | undefined, newest?: { sha: string, cookHash: string }, holder?: { tag: string, lane: string },
 *   release?: { tag: string, lane: string }, missing?: number }} input
 * @returns {{ cook: boolean, why: string }}
 */
export function decideAhead({gpuHeld, green, newest, holder, release, missing}) {
  if (gpuHeld) return {cook: false, why: 'desktop-gpu.lock is held: a GPU measurement runs'};
  if (release !== undefined) return {cook: false, why: `release ${release.tag} is in flight (${release.lane})`};
  if (green === false) return {cook: false, why: 'engine main is red'};
  if (newest === undefined) return {cook: false, why: 'no green main ci run'};
  if (holder !== undefined) return {cook: false, why: `cook.lock is held by ${holder.lane} (cook ${holder.tag.slice(0, 12)})`};
  if (missing === undefined) return {cook: false, why: `cook ${newest.cookHash.slice(0, 12)} not checked yet`};
  if (missing === 0) return {cook: false, why: `every pinned zone has an index at cook ${newest.cookHash.slice(0, 12)} (${newest.sha.slice(0, 10)})`};
  return {cook: true, why: `${missing} pinned zone(s) lack an index at cook ${newest.cookHash.slice(0, 12)} (${newest.sha.slice(0, 10)})`};
}

/**
 * The train's prefill and cook.lock: it waits only for a cook-ahead run cooking its own cook hash (that run makes exactly the
 * indexes it needs), and otherwise cooks beside it. The prefill a cook-ahead run starts itself (`parent`) never waits.
 * @param {{ pid: number, tag: string, lane: string } | undefined} holder @param {string} cookHash @param {number} [parent]
 * @returns {'wait' | 'go'}
 */
export const prefillWait = (holder, cookHash, parent) =>
  (holder !== undefined && holder.pid !== parent && holder.lane === LANE && holder.tag === cookHash ? 'wait' : 'go');

/** Is a `/usr/bin/lockf` lock held by another process right now? @param {string} file */
export function lockfHeld(file) {
  if (!existsSync(file)) return false;
  return spawnSync('/usr/bin/lockf', ['-s', '-k', '-t', '0', file, 'true'], {stdio: 'ignore'}).status !== 0;
}

/**
 * launchd starts a job with PATH=/usr/bin:/bin:/usr/sbin:/sbin, where `gh` and `pnpm` are missing: cook-ahead's first live
 * run on 11-30 died on `spawnSync gh ENOENT`. The plist sets it.
 * @param {string} home
 */
export const launchdPath = (home) => [join(home, 'Library/pnpm'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');

/** The plist: every 10 minutes, a dry run unless installed --live. @param {string} root @param {string} home @param {boolean} live */
export function aheadPlist(root, home, live) {
  const x = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const log = x(join(home, '.cache/wildshard/cook-ahead.log'));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n` +
    `<key>Label</key><string>${LABEL}</string>\n` +
    `<key>ProgramArguments</key><array><string>${x(join(home, '.nvm/nvm-exec'))}</string><string>node</string><string>${x(join(root, 'src/scripts/cook-ahead.mjs'))}</string><string>${live ? '--live' : '--dry-run'}</string></array>\n` +
    `<key>EnvironmentVariables</key><dict><key>NODE_VERSION</key><string>default</string><key>WS_LANE_NAME</key><string>${LANE}</string><key>BROWSER</key><string>none</string><key>PATH</key><string>${x(launchdPath(home))}</string></dict>\n` +
    `<key>WorkingDirectory</key><string>${x(root)}</string>\n<key>StandardOutPath</key><string>${log}</string><key>StandardErrorPath</key><string>${log}</string>\n` +
    `<key>StartInterval</key><integer>600</integer><key>RunAtLoad</key><true/><key>LowPriorityIO</key><true/><key>Nice</key><integer>10</integer>\n</dict></plist>\n`;
}

// --- CLI ---

const RECEIPTS = join(homedir(), '.cache/wildshard/lane-receipts.log');
const receipt = (text) => { mkdirSync(dirname(RECEIPTS), {recursive: true}); appendFileSync(RECEIPTS, `${new Date().toISOString().slice(11, 16)} UTC ${LANE} ${text}\n`); };
const run = (cwd, command, args, options = {}) => execFileSync(command, args, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000, ...options}).trim();

/** The newest main commit whose `ci` passed, and its cook hash. @param {string} clone */
function newestGreen(clone) {
  const sha = run(clone, 'gh', ['run', 'list', '--repo', 'project-wildshard/engine', '--workflow', 'ci.yml', '--branch', 'main', '--status', 'success', '-L', '1', '--json', 'headSha', '-q', '.[0].headSha']);
  if (!/^[0-9a-f]{40}$/u.test(sha)) return undefined;
  run(clone, 'git', ['fetch', '--quiet', 'origin', 'main']);
  const recipe = JSON.parse(run(clone, 'git', ['show', `${sha}:src/cook/game/cook-version.json`]));
  return {sha, cookHash: String(recipe.cookHash), cookVersion: String(recipe.cookVersion)};
}

async function main(argv) {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const home = homedir();
  if (argv.includes('--install')) {
    if (process.platform !== 'darwin') throw new Error('Cook ahead installs only on the MacBook (J482)');
    const file = join(home, 'Library/LaunchAgents', `${LABEL}.plist`), domain = `gui/${process.getuid?.()}`;
    writeFileSync(file, aheadPlist(root, home, argv.includes('--live')));
    execFileSync('plutil', ['-lint', file], {stdio: 'ignore'});
    spawnSync('launchctl', ['bootout', `${domain}/${LABEL}`], {stdio: 'ignore'});
    execFileSync('launchctl', ['bootstrap', domain, file], {stdio: 'ignore'});
    console.log(`Installed ${LABEL}, every 10 minutes, ${argv.includes('--live') ? 'LIVE: it cooks' : 'dry run: it cooks nothing'}; log ~/.cache/wildshard/cook-ahead.log`);
    return 0;
  }
  const live = argv.includes('--live');
  const work = join(home, '.cache', 'wildshard', 'cook-ahead'), clone = join(work, 'engine');
  if (!existsSync(join(clone, '.git'))) {
    mkdirSync(work, {recursive: true});
    run(work, 'git', ['clone', '--quiet', '--no-checkout', run(root, 'git', ['remote', 'get-url', 'origin']), clone], {timeout: 900_000});
  }
  const log = existsSync(RECEIPTS) ? readFileSync(RECEIPTS, 'utf8') : '';
  const lock = cookLockPath();
  const base = {gpuHeld: lockfHeld(join(root, 'tmp', DESKTOP_GPU_LOCK)), green: mainGreen(log), holder: running(lock), release: running(lockPath())};
  let decision = decideAhead(base);
  /** @type {ReturnType<typeof newestGreen>} */ let newest;
  if (!base.gpuHeld && base.green !== false && base.holder === undefined && base.release === undefined) {
    newest = newestGreen(clone);
    decision = decideAhead({...base, newest});
    if (newest !== undefined) {
      run(clone, 'git', ['checkout', '--quiet', '--force', '--detach', newest.sha]);
      run(clone, 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--silent'], {timeout: 900_000});
      const check = spawnSync(process.execPath, ['--import', './src/scripts/bake-loader.mjs', 'src/scripts/cook-prefill.mjs', '--check'], {cwd: clone, encoding: 'utf8'});
      const count = /(\d+) zone\(s\) have no index/u.exec(`${check.stdout}${check.stderr}`)?.[1];
      decision = decideAhead({...base, newest, missing: check.status === 0 ? 0 : count === undefined ? undefined : Number(count)});
      if (check.status !== 0 && count === undefined) decision = {cook: false, why: `the index check failed: ${`${check.stderr}`.trim().split('\n').at(-1) ?? ''}`};
    }
  }
  console.log(`${new Date().toISOString()} cook-ahead ${live ? 'live' : 'dry run'}: ${decision.cook ? 'COOK' : 'nothing'}: ${decision.why}`);
  // FER17: a green main whose indexes are all there is rehearsed once; its PASS is what a cut needs.
  const rehearse = () => {
    if (newest === undefined || rehearsalVerdict(existsSync(RECEIPTS) ? readFileSync(RECEIPTS, 'utf8') : '', newest.sha) !== undefined) return;
    const tried = spawnSync(process.execPath, ['--import', './src/scripts/bake-loader.mjs', 'src/scripts/release-rehearsal.mjs', newest.sha, '--checkout', clone, '--receipt'],
      {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, WS_LANE_NAME: LANE}, timeout: 1_800_000, maxBuffer: 64 * 1024 * 1024});
    appendFileSync(join(home, '.cache/wildshard/cook-ahead.log'), `${tried.stdout}${tried.stderr}`);
  };
  if (!decision.cook || !live || newest === undefined) {
    if (live && newest !== undefined && /^every pinned zone has an index/u.test(decision.why)) rehearse();
    return 0;
  }
  const taken = takeLock({file: lock, pid: process.pid, tag: newest.cookHash, lane: LANE});
  if (!taken.ok) { console.log(taken.message); return 0; }
  const cookEnv = join(home, '.config', 'wildshard', 'cook.env'), scratch = join(work, 'prefill');
  const started = Date.now();
  const cook = spawnSync(process.execPath, [...existsSync(cookEnv) ? [`--env-file=${cookEnv}`] : [], '--import', './src/scripts/bake-loader.mjs',
    'src/scripts/cook-prefill.mjs', `--scratch=${scratch}`], {cwd: clone, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, WS_COOK_LOCK_PID: String(process.pid)}, maxBuffer: 64 * 1024 * 1024});
  const minutes = ((Date.now() - started) / 60_000).toFixed(1);
  appendFileSync(join(home, '.cache/wildshard/cook-ahead.log'), `${cook.stdout}${cook.stderr}`);
  const at = `${newest.sha.slice(0, 10)} cook ${newest.cookVersion} ${newest.cookHash.slice(0, 12)}`;
  if (cook.status === 0) { receipt(`DONE ${at}: cooked ahead in ${minutes} min (meta FAST-ENGINE-RELEASE FER2g)`); rehearse(); }
  else receipt(`RED ${at}: ${(`${cook.stderr}`.trim().split('\n').filter(Boolean).at(-1) ?? `exit ${cook.status}`).slice(0, 160)}; log ~/.cache/wildshard/cook-ahead.log`);
  return cook.status === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
