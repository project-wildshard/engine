#!/usr/bin/env node
// Meta FAST-ENGINE-RELEASE FER7: npm next's public listing, read detached. The train used to hold the staging leg until
// npm served the exact tarball (up to an hour); now it waits only for the npm-publish run to prove it, starts this, and
// goes on. This polls npm until `@wildshard/engine@next` names the version and its tarball's SHA-512 matches, then writes
// `DONE vX npm next verified ...`, or after an hour `RED vX npm next ...`, a receipt the Alarms list shows.
//
//   node src/scripts/npm-next-listing.mjs --tag vX.Y.Z --build <sha> --run <id> --out <dir> [--lane <name>]
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {appendFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

export const LISTING_MS = 60 * 60_000, EVERY_MS = 15_000;

/** The version npm next carries for a release build. @param {string} tag @param {string} build */
export const nextVersion = (tag, build) => `${tag.slice(1)}-next.${build.slice(0, 8)}`;
/** @param {string} version */
export const tarballUrl = version => `https://registry.npmjs.org/@wildshard/engine/-/engine-${version}.tgz`;

/**
 * Poll until npm lists the version with this tarball and the tarball's bytes match its integrity, or the deadline.
 * @param {{version: string, view: () => Promise<{version?: string, dist?: {tarball?: string, integrity?: string}}>,
 *   sha512: (url: string) => Promise<string | undefined>, now: () => number, wait: (ms: number) => Promise<unknown>,
 *   deadlineMs?: number, everyMs?: number}} input
 * @returns {Promise<{ok: true, integrity: string} | {ok: false, why: string}>}
 */
export async function verifyListing({version, view, sha512, now, wait, deadlineMs = LISTING_MS, everyMs = EVERY_MS}) {
  const tarball = tarballUrl(version), deadline = now() + deadlineMs;
  let seen = 'npm did not answer';
  for (;;) {
    try {
      const metadata = await view(), integrity = metadata.dist?.integrity;
      if (metadata.version !== version) seen = `npm next is ${metadata.version ?? 'unset'}`;
      else if (metadata.dist?.tarball !== tarball || !integrity?.startsWith('sha512-')) seen = `npm next ${version} names another tarball or no SHA-512`;
      else {
        const digest = await sha512(tarball);
        if (digest !== undefined && `sha512-${digest}` === integrity) return {ok: true, integrity};
        seen = `the public ${version} tarball does not match its SHA-512 yet`;
      }
    } catch { /* npm publishes metadata and the tarball separately. */ }
    if (now() >= deadline) return {ok: false, why: `after ${Math.round(deadlineMs / 60_000)} minutes ${seen}`};
    await wait(everyMs);
  }
}

// --- CLI ---

async function main() {
  const {values} = parseArgs({options: {tag: {type: 'string'}, build: {type: 'string'}, run: {type: 'string'}, out: {type: 'string'}, lane: {type: 'string'}}});
  const {tag, build, run, out} = values;
  if (tag === undefined || !/^v\d+\.\d+\.\d+$/u.test(tag) || build === undefined || !/^[0-9a-f]{40}$/u.test(build) || run === undefined || out === undefined) {
    throw new Error('usage: npm-next-listing.mjs --tag vX.Y.Z --build <sha> --run <id> --out <dir> [--lane <name>]');
  }
  const lane = values.lane ?? process.env.WS_LANE_NAME ?? 'release-train';
  const receipts = join(homedir(), '.cache/wildshard/lane-receipts.log');
  const receipt = (/** @type {string} */ text) => {
    mkdirSync(dirname(receipts), {recursive: true});
    appendFileSync(receipts, `${new Date().toISOString().slice(11, 16)} UTC ${lane} ${text}\n`);
    console.log(text);
  };
  const version = nextVersion(tag, build);
  const result = await verifyListing({version, now: Date.now, wait: delay,
    view: () => Promise.resolve(JSON.parse(execFileSync('npm', ['view', '@wildshard/engine@next', 'version', 'dist', '--json', '--prefer-online'],
      {encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'ignore']}))),
    sha512: async url => {
      const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(45_000)});
      if (!response.ok || !response.body) return undefined;
      const hash = createHash('sha512');
      for await (const chunk of response.body) hash.update(chunk);
      return hash.digest('base64');
    }});
  if (result.ok) {
    mkdirSync(resolve(out), {recursive: true});
    writeFileSync(join(resolve(out), 'npm-next.json'), `${JSON.stringify({build, version, run: Number(run), integrityVerified: true})}\n`, {mode: 0o600});
    receipt(`DONE ${tag} npm next verified ${version} from ${build.slice(0, 10)} run ${run}. SHA-512 matched.`);
    return 0;
  }
  receipt(`RED ${tag} npm next ${version}: ${result.why} (run ${run}; meta FAST-ENGINE-RELEASE FER7)`);
  return 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }, error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
