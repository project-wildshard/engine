#!/usr/bin/env node
// Lane remote-qa (draft, branch plan/remote-qa): the runner half of remote candidate QA. Only Node builtins, because the
// workflow (.github/workflows/release-candidate-qa.yml) runs this file from a sparse checkout of its own ref while the QA
// itself runs from the release commit's tree, exactly as the MacBook's staging go-live runs it from the stage clone.
//
//   node remote-candidate-qa-runner.mjs prepare --root <release checkout>
//       reads the workflow inputs from the environment (WS_RCQ_*), mirrors the checked candidate's dist/ from its Worker
//       version URL (every path the MacBook's dist/ holds, the list it sent), refuses unless the mirror's digest equals the
//       MacBook's, and writes <root>/tmp/page-release/staging-<build>.json's `check` the way the staging check names it.
//       staging-qa-candidate.mjs then compares the four checked documents with the Worker itself, as on the MacBook.
//   remote-candidate-qa-keep.mjs (node --import) keeps each release scratch directory before it is removed (isScratch,
//       keepScratch below), so the run's videos and screens can be uploaded as an artifact.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

export const STAGING_WORKER = 'wildshard-play-staging';
export const REMOTE_LEGS = Object.freeze(/** @type {const} */ (['qualification', 'zone-entry']));
// The agent marker (agent-marker.mjs agentHeaders, actorMarkers.json), so the metrics audit never counts the mirror as a player.
const AGENT_HEADERS = Object.freeze({ 'accept-encoding': 'identity', 'cache-control': 'no-cache', 'x-wildshard-agent': 'remote-qa',
  'user-agent': 'node WildshardAgent/1 (remote-qa)' });
const VERSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** The served file list as the workflow input carries it: sorted, newline-joined, gzip, base64 (873 paths are ~13 KB).
 * @param {readonly string[]} paths */
export function packPaths(paths) {
  return gzipSync(Buffer.from([...paths].sort().join('\n')), { level: 9 }).toString('base64');
}

/** @param {string} packed @returns {string[]} */
export function unpackPaths(packed) {
  const paths = gunzipSync(Buffer.from(packed, 'base64')).toString('utf8').split('\n').filter(path => path !== '');
  for (const path of paths) {
    if (path.startsWith('/') || path.split('/').some(part => part === '' || part === '.' || part === '..') || path.includes('\\')) {
      throw new Error(`The served path list names an unsafe path: ${path.slice(0, 80)}`);
    }
  }
  return paths;
}

/** One digest over every served file: `path NUL sha256(bytes) LF`, in path order. @param {string} dir @param {readonly string[]} paths */
export function treeDigest(dir, paths) {
  const all = createHash('sha256');
  for (const path of [...paths].sort()) {
    all.update(`${path}\0${createHash('sha256').update(readFileSync(join(dir, path))).digest('hex')}\n`);
  }
  return all.digest('hex');
}

/** A staging Worker version's preview URL for this id (workers.mjs `isVersionUrl`, the staging Worker only).
 * @param {string} url @param {string} id */
export function isStagingVersionUrl(url, id) {
  return VERSION_ID.test(id) && new RegExp(`^https://${id.slice(0, 8)}-${STAGING_WORKER}\\.[a-z0-9-]+\\.workers\\.dev$`, 'u').test(url);
}

/**
 * The dispatch's inputs, checked before anything runs: the workflow passes them through the environment, never a shell.
 * @param {NodeJS.ProcessEnv} env
 */
export function readInputs(env) {
  const leg = env.WS_RCQ_LEG ?? '', release = env.WS_RCQ_RELEASE ?? '', build = env.WS_RCQ_BUILD ?? '';
  const url = env.WS_RCQ_DEPLOYMENT_URL ?? '', id = env.WS_RCQ_DEPLOYMENT_ID ?? '', serialText = env.WS_RCQ_SERIAL ?? '';
  const digest = env.WS_RCQ_DIGEST ?? '', packed = env.WS_RCQ_PATHS ?? '';
  if (!(/** @type {readonly string[]} */ (REMOTE_LEGS)).includes(leg)) throw new Error(`Unknown remote candidate leg: ${leg.slice(0, 40)}`);
  if (!/^v\d+\.\d+\.\d+$/u.test(release)) throw new Error('release must be vX.Y.Z');
  if (!/^[0-9a-f]{40}$/u.test(build)) throw new Error('build must be the full release commit');
  if (!isStagingVersionUrl(url, id)) throw new Error('deployment_url must be the staging Worker version URL of deployment_id');
  if (!/^\d{1,9}$/u.test(serialText)) throw new Error('serial must be the signed staging rooms serial');
  if (!/^[0-9a-f]{64}$/u.test(digest)) throw new Error('digest must be a sha256');
  return { leg, release, build, deployment: { id, url }, serial: Number(serialText), digest, paths: unpackPaths(packed) };
}

/** GET one path's raw bytes (no decoding), following the Workers html_handling redirect on the same origin once.
 * @param {string} url @param {number} [hops] @returns {Promise<Buffer>} */
function getRaw(url, hops = 0) {
  return new Promise((done, fail) => {
    const req = request(url, { headers: AGENT_HEADERS, timeout: 60_000 }, response => {
      const status = response.statusCode ?? 0, location = response.headers.location;
      if ((status === 307 || status === 308) && location !== undefined && hops === 0 && new URL(location, url).origin === new URL(url).origin) {
        response.resume();
        getRaw(new URL(location, url).href, 1).then(done, fail);
        return;
      }
      if (status !== 200) { response.resume(); fail(new Error(`${new URL(url).pathname} answered ${status}`)); return; }
      /** @type {Buffer[]} */ const parts = [];
      response.on('data', chunk => { parts.push(chunk); });
      response.once('end', () => { done(Buffer.concat(parts)); });
      response.once('error', fail);
    });
    req.once('timeout', () => { req.destroy(new Error(`${new URL(url).pathname} timed out`)); });
    req.once('error', fail);
    req.end();
  });
}

/** Mirror every listed path from the version URL into `dist`, 32 at a time, three tries a file.
 * @param {{url: string, dist: string, paths: readonly string[], get?: (url: string) => Promise<Buffer>}} options */
export async function mirror({ url, dist, paths, get = getRaw }) {
  let next = 0, bytes = 0;
  await Promise.all(Array.from({ length: Math.min(32, paths.length) }, async () => {
    for (let at = next++; at < paths.length; at = next++) {
      const path = paths[at] ?? '';
      const address = `${url}/${path.split('/').map(encodeURIComponent).join('/')}`;
      /** @type {Buffer|undefined} */ let body;
      for (let attempt = 1; body === undefined; attempt++) {
        try { body = await get(address); } catch (error) { if (attempt >= 3) throw error; }
      }
      mkdirSync(dirname(join(dist, path)), { recursive: true });
      writeFileSync(join(dist, path), body);
      bytes += body.length;
    }
  }));
  return bytes;
}

/** @param {string} root @param {NodeJS.ProcessEnv} env */
async function prepare(root, env) {
  const inputs = readInputs(env);
  const dist = join(root, 'dist');
  if (existsSync(dist)) throw new Error('prepare needs a fresh checkout with no dist/');
  const started = Date.now();
  const bytes = await mirror({ url: inputs.deployment.url, dist, paths: inputs.paths });
  const digest = treeDigest(dist, inputs.paths);
  if (digest !== inputs.digest) throw new Error(`The mirrored candidate (${digest.slice(0, 12)}) is not the MacBook's dist/ (${inputs.digest.slice(0, 12)})`);
  const state = join(root, 'tmp', 'page-release', `staging-${inputs.build}.json`);
  mkdirSync(dirname(state), { recursive: true });
  writeFileSync(state, `${JSON.stringify({ check: { build: inputs.build, channel: 'staging', deployment: inputs.deployment, serial: inputs.serial,
    at: new Date().toISOString(), mirroredBy: 'remote-candidate-qa' } }, null, 2)}\n`);
  console.log(`remote-qa prepare: ${String(inputs.paths.length)} files, ${(bytes / 1e6).toFixed(1)} MB from ${inputs.deployment.url} in ` +
    `${((Date.now() - started) / 1000).toFixed(1)} s; digest ${digest.slice(0, 12)} matches; check names rooms/${String(inputs.serial)}`);
}

/** A release scratch directory `openReleaseRun` made for this lane (`<root>/tmp/<lane>/<label>-XXXXXX`).
 * @param {string} path @param {string} lane */
export function isScratch(path, lane) {
  const parts = resolve(path).split(sep);
  return parts.length >= 3 && parts.at(-3) === 'tmp' && parts.at(-2) === lane && /^(qa|zone|deploy)-[A-Za-z0-9]{6}$/u.test(parts.at(-1) ?? '');
}

/** Copy a scratch directory into `keep` before it goes; never the profiles or the owned certificate. @param {string} path @param {string} keep */
export function keepScratch(path, keep) {
  const top = resolve(path);
  cpSync(top, join(keep, basename(top)), { recursive: true, filter: source => {
    const name = basename(source);
    if (name === 'profiles' || name === '.running' || name.startsWith('candidate-cert-')) return false;
    try { return !statSync(source).isFile() || statSync(source).size <= 200e6; } catch { return false; }
  } });
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) {
  const [verb, flag, root] = process.argv.slice(2);
  if (verb !== 'prepare' || flag !== '--root' || root === undefined) {
    console.error('Use: remote-candidate-qa-runner.mjs prepare --root <release checkout>');
    process.exitCode = 64;
  } else await prepare(resolve(root), process.env);
}
