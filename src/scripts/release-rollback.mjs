#!/usr/bin/env node
// One-command rollback (meta LEAN-RELEASE LR6, D2; amends J514 to one step back). `release.sh --rollback` flips a channel
// back to the previous release: its signed release file (a new serial naming the previous build, rebuilt from that build
// exactly as the publisher builds it, so its bundle, shards, cook and save epoch are the previous release's own), then its
// page alias (the Workers version the previous release uploaded, which the Worker keeps), then on production the API's
// pointers. It waits for the rooms and the domain to serve the previous build, runs production's static Doctor, and writes
// `ROLLBACK vX.Y.Z to vX.Y.W`. The cook is untouched: before any flip it proves the previous build still admits every zone
// (its server book, and each zone's cooked index and server pack at the previous release's cook; indexes keep one verdict row
// per validator since 14f72d0ad), and refuses naming the zone that would not. An agent decides when (D2); it holds
// release.lock, so it never runs inside a release. `--to vX.Y.Z` names the target instead; a newer one rolls forward.
//
//   WS_LANE_NAME=<lane> src/scripts/release.sh --rollback [--channel staging] [--to vX.Y.Z] [--dry-run]
//
// Production rolls back only on an agent's word (D2): never as a test. Staging is where it is proved.
import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {homedir, tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {CHANNELS, RELEASE_PUBLIC_KEY} from './page-release/flow.mjs';
import {CONFIG, WORKERS} from './page-release/hosts/workers.mjs';
import {serverPacksReady} from './server-release/publish.mjs';
import {publication, readPublication, releaseCook, releaseShards, signRelease} from './server-release/sign.mjs';
import {dropOnExit, takeLock} from './release-lock.mjs';

const HOUR = 3_600_000;
const VERSION = /^v\d+\.\d+\.\d+$/u;

/**
 * The previous release's file, rebuilt as the publisher builds it (publish.mjs main): the target build's own pins, save epoch
 * and cook, the bundle its release tag holds, and the current file's channel, socket, items and next serial.
 * @param {import('../shared/host/releaseRows.ts').ReleaseFile} current
 * @param {{build: string, show: (path: string) => string, bundle: {name: string, sha256: string}}} target
 */
export function targetRelease(current, {build, show, bundle}) {
  const shards = releaseShards(JSON.parse(show('test/pins/shardfiles.json')), current.shards.map(shard => shard.slug).join(','));
  const saveEpoch = Number(JSON.parse(show('save-epoch.json')).saveEpoch);
  const rest = {...current};
  delete rest.cook;
  return publication({...rest, serial: current.serial + 1, engineBuild: build, saveEpoch, shards, bundle,
    ...releaseCook(shards, () => JSON.parse(show('src/cook/game/cook-version.json')))});
}

/**
 * Why the flip may not go, or undefined. A lower or different save epoch, or a save format change between the builds, would
 * hand the target saves it cannot read.
 * @param {{current: {engineBuild: string, saveEpoch: number}, target: {engineBuild: string, saveEpoch: number}, related: boolean,
 *   savesChanged: boolean, zones: string | null, page: string | undefined}} input
 */
export function rollbackGap({current, target, related, savesChanged, zones, page}) {
  if (target.engineBuild === current.engineBuild) return `the channel already serves ${current.engineBuild.slice(0, 10)}`;
  if (!related) return 'the target is not on the current build\'s line of history';
  if (target.saveEpoch !== current.saveEpoch) return `the save epoch moved (${target.saveEpoch} to ${current.saveEpoch}); the target cannot read these saves`;
  if (savesChanged) return 'saves.lock.json changed between the builds; the target cannot read these saves';
  if (zones !== null) return `the target build would not admit every zone: ${zones}`;
  if (page === undefined) return `the Worker keeps no page version tagged ${target.engineBuild.slice(0, 10)}`;
  return undefined;
}

/** Every flip, in order, as the dry run prints it. @param {{channel: 'staging' | 'production', from: string, to: string,
 *  serial: number, fromBuild: string, toBuild: string, page: string, worker: string}} plan */
export function rollbackFlips({channel, from, to, serial, fromBuild, toBuild, page, worker}) {
  const word = rollingForward(from, to) ? 'ROLLFORWARD' : 'ROLLBACK';
  return [
    `1. release file: sign ${channel}.json serial ${serial + 1} naming ${toBuild.slice(0, 10)} (${to}); it names ${fromBuild.slice(0, 10)} (${from}) at serial ${serial}`,
    `2. rooms: wait for ${CHANNELS[channel].health} to serve ${toBuild.slice(0, 10)} at serial ${serial + 1}`,
    `3. page: wrangler versions deploy ${page}@100% (${worker}, tag ${toBuild.slice(0, 10)}); wait for ${CHANNELS[channel].origin} to serve it`,
    ...(channel === 'production' ? [
      '4. pointers: production-pointers.mjs moves the API\'s production pointers to the signed file',
      `5. static Doctor: e7-doctor-proof.mjs ${CHANNELS.production.origin} ${toBuild.slice(0, 10)} --human-static`,
    ] : []),
    `${channel === 'production' ? 6 : 4}. receipt: ${word} ${from} to ${to} (${channel}); the cook is untouched`,
  ];
}

/** @param {string} from @param {string} to */
function rollingForward(from, to) {
  const [a, b] = [from, to].map(tag => tag.slice(1).split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((a?.[i] ?? 0) !== (b?.[i] ?? 0)) return (b?.[i] ?? 0) > (a?.[i] ?? 0);
  return false;
}

// --- CLI ---

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const git = (/** @type {string[]} */ args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000}).trim();
const ancestor = (/** @type {string} */ a, /** @type {string} */ b) => spawnSync('git', ['merge-base', '--is-ancestor', a, b], {cwd: root}).status === 0;
const wrangler = (/** @type {string[]} */ args) => execFileSync(join(root, 'node_modules/.bin/wrangler'), args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000});
const wait = (/** @type {number} */ ms) => new Promise(done => { setTimeout(done, ms); });

/** The version tag at a build, else undefined. @param {string} build */
function versionAt(build) {
  return git(['tag', '--points-at', build]).split('\n').find(tag => VERSION.test(tag));
}

/** The newest version tag whose build is a proper ancestor of `build`. @param {string} build */
function previousVersion(build) {
  const tags = git(['tag', '--list', 'v*', '--sort=-v:refname']).split('\n').filter(tag => VERSION.test(tag));
  return tags.find(tag => { const at = git(['rev-parse', `${tag}^{commit}`]); return at !== build && ancestor(at, build); });
}

/** @param {string} url */
async function json(url) {
  // No cache-busting query: the rooms' tailnet /health answers 404 to one.
  const response = await fetch(url, {cache: 'no-store', headers: {'cache-control': 'no-cache'}, signal: AbortSignal.timeout(15_000)});
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return /** @type {any} */ (await response.json());
}

/** Sign the target file, after reading the channel again. @param {'staging' | 'production'} channel
 * @param {import('../shared/host/releaseRows.ts').ReleaseFile} current @param {import('../shared/host/releaseRows.ts').ReleaseFile} target
 * @param {string} toBuild */
async function signTarget(channel, current, target, toBuild) {
  const again = readPublication(JSON.stringify(await json(CHANNELS[channel].release)), RELEASE_PUBLIC_KEY);
  if (again.serial !== current.serial || again.engineBuild !== current.engineBuild) throw new Error(`${channel}.json moved while this ran; run it again`);
  const keyFile = join(homedir(), '.config/wildshard/e7-release-signing.pem');
  const pem = process.env.E7_RELEASE_SIGNING_KEY ?? readFileSync(keyFile, 'utf8');
  const work = mkdtempSync(join(tmpdir(), 'release-rollback-'));
  try {
    const file = join(work, `${channel}.json`);
    writeFileSync(file, signRelease(target, pem));
    readPublication(readFileSync(file, 'utf8'), RELEASE_PUBLIC_KEY);
    wrangler(['r2', 'object', 'put', `wildshard-releases/${channel}.json`, '--file', file, '--content-type', 'application/json', '--cache-control', 'no-store', '--remote']);
    console.log(`signed ${channel}.json serial ${target.serial} naming ${toBuild.slice(0, 10)}`);
  } finally { rmSync(work, {recursive: true, force: true}); }
}

/** @param {string[]} argv */
async function main(argv) {
  const {values} = parseArgs({args: argv, options: {channel: {type: 'string', default: 'production'}, to: {type: 'string'}, 'dry-run': {type: 'boolean'}, rollback: {type: 'boolean'}}});
  const channel = values.channel;
  if (channel !== 'staging' && channel !== 'production') throw new Error('--channel is staging or production');
  if (values.to !== undefined && !VERSION.test(values.to)) throw new Error('--to takes vX.Y.Z');
  const dry = values['dry-run'] === true, lane = process.env.WS_LANE_NAME ?? '';
  if (!dry && !/^[a-z0-9][a-z0-9_-]*$/u.test(lane)) throw new Error('Set WS_LANE_NAME: the ROLLBACK receipt is yours');
  git(['fetch', '--quiet', '--tags', 'origin']);
  const signed = await json(CHANNELS[channel].release);
  const current = readPublication(JSON.stringify(signed), RELEASE_PUBLIC_KEY);
  const served = /** @type {{build?: string, clientVersion?: string} | undefined} */ (await json(`${CHANNELS[channel].origin}/version.json`).catch(() => undefined));
  const to = values.to ?? previousVersion(current.engineBuild);
  if (to === undefined) throw new Error(`No release before ${current.engineBuild.slice(0, 10)} to roll back to`);
  const toBuild = git(['rev-parse', `${to}^{commit}`]);
  // A run stopped after signing resumes: the file already names the target and the page still serves the build it left.
  const resume = values.to !== undefined && current.engineBuild === toBuild && served?.build !== undefined && served.build !== toBuild;
  const fromBuild = resume ? served?.build ?? '' : current.engineBuild;
  const from = versionAt(fromBuild) ?? fromBuild.slice(0, 10);
  const show = (/** @type {string} */ path) => git(['show', `${toBuild}:${path}`]);
  const tag = channel === 'staging' ? `server-staging-${toBuild}` : to, asset = `engine-server-${toBuild}.tar.gz`;
  const assets = /** @type {{name: string, digest: string}[]} */ (JSON.parse(execFileSync('gh', ['release', 'view', tag, '-R', 'project-wildshard/engine', '--json', 'assets', '-q', '.assets'], {encoding: 'utf8', timeout: 60_000})));
  const digest = assets.find(row => row.name === asset)?.digest;
  if (digest === undefined || !/^sha256:[a-f0-9]{64}$/u.test(digest)) throw new Error(`${tag} holds no ${asset}`);
  const target = resume ? current : targetRelease(current, {build: toBuild, show, bundle: {name: `${tag}/${asset}`, sha256: digest.slice(7)}});
  // The cook is untouched: the target reads its own cook's indexes, which every zone must still hold (no items read here).
  const zones = await serverPacksReady({...target, items: undefined}, /** @type {any} */ ({}));
  const {worker, env} = WORKERS[channel];
  const versions = /** @type {{id: string, annotations?: Record<string, string>}[]} */ (JSON.parse(wrangler(['versions', 'list', '--config', CONFIG, '--env', env, '--json'])));
  const page = versions.findLast(row => row.annotations?.['workers/tag'] === toBuild)?.id;
  const savesChanged = (() => { try { return git(['diff', '--name-only', fromBuild, toBuild, '--', 'saves.lock.json']) !== ''; } catch { return true; } })();
  const gap = rollbackGap({current: resume ? {...current, engineBuild: fromBuild} : current, target, related: ancestor(toBuild, fromBuild) || ancestor(fromBuild, toBuild), savesChanged, zones, page});
  const flips = rollbackFlips({channel, from, to, serial: resume ? current.serial - 1 : current.serial, fromBuild, toBuild, page: page ?? '<none>', worker});
  if (resume) flips[0] = `1. release file: already signed, serial ${current.serial} names ${toBuild.slice(0, 10)} (${to}); resuming`;
  console.log(`release rollback ${channel}: ${from} to ${to}${gap === undefined ? '' : `: REFUSED, ${gap}`}`);
  for (const line of flips) console.log(`  ${dry ? 'would ' : ''}${line}`);
  if (gap !== undefined) return 1;
  if (dry || page === undefined) return 0;

  const lock = takeLock({pid: process.pid, tag: to, lane});
  if (!lock.ok) { console.error(lock.message); return 1; }
  dropOnExit(); // a finished rollback leaves no lock behind (2026-12-06)
  const word = rollingForward(from, to) ? 'ROLLFORWARD' : 'ROLLBACK';
  // 1. The signed file, with the serial read again under the lock; a resumed run signed it already.
  if (!resume) await signTarget(channel, current, target, toBuild);
  // 2. The rooms: the poller preloads the target's own bundle and moves after its grace.
  for (const deadline = Date.now() + 0.15 * HOUR; ;) {
    const health = await json(CHANNELS[channel].health).catch(() => undefined);
    if (health?.build === toBuild && health.serial === target.serial) break;
    if (Date.now() > deadline) throw new Error(`${CHANNELS[channel].health} does not serve ${toBuild.slice(0, 10)} at serial ${target.serial} after 9 minutes`);
    await wait(10_000);
  }
  console.log(`rooms serve ${toBuild.slice(0, 10)} at serial ${target.serial}`);
  // 3. The page alias.
  process.stdout.write(wrangler(['versions', 'deploy', `${page}@100%`, '--yes', '--config', CONFIG, '--env', env, '--message', `${word.toLowerCase()} ${to}`]));
  for (const deadline = Date.now() + 0.05 * HOUR; ;) {
    const served = await json(`${CHANNELS[channel].origin}/version.json`).catch(() => undefined);
    if (served?.build === toBuild) break;
    if (Date.now() > deadline) throw new Error(`${CHANNELS[channel].origin} does not serve ${toBuild.slice(0, 10)} after 3 minutes`);
    await wait(5_000);
  }
  console.log(`${CHANNELS[channel].origin} serves ${toBuild.slice(0, 10)}`);
  if (channel === 'production') {
    // 4. The API's pointers follow the signed file; 5. the static Doctor.
    execFileSync(process.execPath, [`--env-file=${join(homedir(), '.config/wildshard/api-server.env')}`, 'src/scripts/server-release/production-pointers.mjs'], {cwd: root, stdio: 'inherit'});
    const doctorKey = readFileSync(join(homedir(), '.config/wildshard/e7-release-signing.pub.hex'), 'utf8').trim();
    execFileSync(process.execPath, ['src/scripts/e7-doctor-proof.mjs', CHANNELS.production.origin, toBuild, doctorKey, '--human-static'], {cwd: root, stdio: 'inherit'});
  }
  const receipts = process.env.WS_RECEIPTS_LOG ?? join(homedir(), '.cache/wildshard/lane-receipts.log');
  mkdirSync(dirname(receipts), {recursive: true});
  appendFileSync(receipts, `${new Date().toISOString().slice(11, 16)} UTC ${lane} ${word} ${from} to ${to} (${channel}: rooms serial ${target.serial}, page ${page.slice(0, 8)}; cook untouched; meta LEAN-RELEASE LR6)\n`);
  console.log(`${word} ${from} to ${to} (${channel})`);
  return 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
