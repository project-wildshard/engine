#!/usr/bin/env node
// FAST-RELEASE FR-A17 (meta QA 11-25 row 35): a zone whose packs are not cooked for the page's build sent the shell
// into a reload loop (76 reloads in 90 s, then black) until engine ee1bef52a. A production alias move must never put
// a build on play before every head production advertises has its exact-build pack index, whatever the client does
// with a missing one. This reads production's catalogue and each head's cooked index at the cook the build's signed release
// names, with play's Origin. RETIRE-PACKS-BUCKET RP9 (J555): a build signed with no cook (or not signed yet) has no head a page
// can read, so every head counts as missing until it is.
//
// FR-A19 (the planner, 11-25): staging QA toured v0.1.89 and v0.1.90 into 404 packs mid-recook and held both releases.
// A staging deploy now waits, bounded, for every head staging advertises before its smoke and zone tour.
//
//   node src/scripts/page-release/production-packs.mjs <build sha> [--channel=staging] [--wait=<minutes>]
//   one read (exit 1 and the missing heads if any), or a wait of at most <minutes> for all of them
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {agentFetch} from '../agent-requests.mjs';

export const PRODUCTION_CATALOGUE = 'https://api.wildshard.io/api/catalogue.json?channel=production';
const COOKED = 'https://cooked.wildshard.io';
const RELEASES = 'https://releases.wildshard.io';
const SHARDFILES = 'https://api.wildshard.io/api/shardfiles';
/** Each channel's catalogue and the page origin its pack reads carry. */
const CHANNEL = Object.freeze({
  production: {catalogue: PRODUCTION_CATALOGUE, origin: 'https://play.wildshard.io'},
  staging: {catalogue: 'https://api.wildshard.io/api/catalogue.json?channel=staging', origin: 'https://staging.wildshard.io'},
});
/** FR-A19: how long a staging deploy waits for the cook before it holds (a full recook took about 40 min on 11-25). */
export const PACK_WAIT_MS = 45 * 60_000;

/** @typedef {(url: string, init?: RequestInit) => Promise<Response>} Fetch */
/** @typedef {{slug:string,hash:string,status:number}} MissingPack */

/**
 * Each head a channel advertises whose exact-build pack index does not answer 200.
 * @param {string} build @param {'production'|'staging'} channel @param {Fetch} [read]
 * @returns {Promise<MissingPack[]>}
 */
async function missingPackRows(build, channel, read) {
  if (!/^[0-9a-f]{40}$/u.test(build)) throw new Error(`A ${channel} pack check needs a full build SHA, not ${build}`);
  const {catalogue: url, origin} = CHANNEL[channel];
  const response = await read(url, {cache: 'no-store', signal: AbortSignal.timeout(30_000)});
  if (!response.ok) throw new Error(`The ${channel} catalogue answered ${response.status}`);
  /** @type {{shards?: {slug?: unknown, hash?: unknown, shardVersion?: unknown}[]}} */
  const catalogue = await response.json();
  const heads = (catalogue.shards ?? []).filter(head => typeof head.slug === 'string' && typeof head.hash === 'string');
  if (heads.length === 0) throw new Error(`${channel} advertises no heads`);
  // Fix preview PV16, PV25: a build signed with a cook has its heads in the versioned cook
  // (v0.1.101's staging tour waited 45 min on legacy indexes the versioned cook never writes).
  const cook = await signedCook(build, channel, read);
  if (cook === undefined) return heads.map(head => ({slug: String(head.slug), hash: String(head.hash), status: 0}));
  const versions = await rawVersions(heads, read);
  const indexURL = (/** @type {{slug: string, hash: string}} */ head) => {
    const version = versions.get(head.hash);
    return version === undefined ? undefined : `${COOKED}/shards/${head.slug}/${version}/cooks/${cook.version}/${cook.hash}/index.json`;
  };
  const rows = await Promise.all(heads.map(async head => {
    let status = 0;
    try {
      const at = indexURL({slug: String(head.slug), hash: String(head.hash)});
      if (at === undefined) return {slug: String(head.slug), hash: String(head.hash), status};
      const index = await read(at, {
        cache: 'no-store', redirect: 'error', headers: {Origin: origin}, signal: AbortSignal.timeout(30_000)});
      status = index.status;
      await index.body?.cancel();
    } catch { status = 0; }
    return status === 200 ? undefined : {slug: String(head.slug), hash: String(head.hash), status};
  }));
  return rows.filter(row => row !== undefined);
}

/**
 * The cook a signed channel file names for this exact build: the channel's own, else staging's (production checks a build
 * staging signed first). Undefined for a build no file signs with a cook: then no head is readable.
 * @param {string} build @param {'production'|'staging'} channel @param {Fetch} read
 * @returns {Promise<{version: string, hash: string} | undefined>}
 */
async function signedCook(build, channel, read) {
  for (const name of new Set([channel, 'staging'])) {
    /** @type {{engineBuild?: unknown, cook?: {version?: unknown, hash?: unknown}}} */
    let body = {};
    // An unreadable release file never waves a head through.
    try {
      const response = await read(`${RELEASES}/${name}.json`, {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000)});
      /** @type {{body?: unknown}} */
      const signed = response.ok ? await response.json() : {};
      if (typeof signed.body === 'string') body = JSON.parse(signed.body);
    } catch { continue; }
    if (body.engineBuild !== build) continue;
    const {version, hash} = body.cook ?? {};
    return typeof version === 'string' && typeof hash === 'string' ? {version, hash} : undefined;
  }
  return undefined;
}

/**
 * Each head's raw shard version: the catalogue's, else the API's upload row for that hash (an upload from before J524).
 * @param {{hash?: unknown, shardVersion?: unknown}[]} heads @param {Fetch} read @returns {Promise<Map<string, string>>}
 */
async function rawVersions(heads, read) {
  const versions = new Map(heads.filter(head => typeof head.shardVersion === 'string').map(head => [String(head.hash), String(head.shardVersion)]));
  if (versions.size === heads.length) return versions;
  const response = await read(SHARDFILES, {cache: 'no-store', signal: AbortSignal.timeout(30_000)});
  if (!response.ok) throw new Error(`The API's shardfile list answered ${response.status}`);
  /** @type {{shardfiles?: {hash?: unknown, shardVersion?: unknown}[]}} */
  const list = await response.json();
  for (const row of list.shardfiles ?? []) {
    if (typeof row.hash === 'string' && typeof row.shardVersion === 'string' && !versions.has(row.hash)) versions.set(row.hash, row.shardVersion);
  }
  return versions;
}

/** @param {MissingPack} pack */
const describe =({slug, status}) => `${slug} ${status === 0 ? 'unread' : status}`;

/** @param {string} build @param {'production'|'staging'} channel @param {Fetch} [read] */
export async function missingPacks(build, channel, read = agentFetch) {
  return (await missingPackRows(build, channel, read)).map(describe);
}

/** Production's missing heads (FR-A17). @param {string} build @param {Fetch} [read] */
export const missingProductionPacks = (build, read) => missingPacks(build, 'production', read);

/**
 * FR-A19: wait until every head the channel advertises has packs for the build; throw with the missing heads after `limitMs`.
 * @param {string} build @param {'production'|'staging'} channel
 * @param {{log: (line: string) => void, read?: Fetch, sleep?: (ms: number) => Promise<void>, now?: () => number, limitMs?: number, everyMs?: number}} opts
 */
export async function waitForPacks(build, channel, {log, read = agentFetch, sleep = async ms => { await delay(ms); },
  now = Date.now, limitMs = PACK_WAIT_MS, everyMs = 60_000}) {
  const start = now();
  for (;;) {
    // RP9: RL10's two stale staging heads were legacy indexes of one old build (37db5402); the cooked store has no such exemption
    const missing = (await missingPackRows(build, channel, read)).map(describe);
    if (missing.length === 0) {
      log(`PASS ${channel} packs: every advertised head has its cooked index for ${build} after ${Math.round((now() - start) / 1000)} s`);
      return;
    }
    const waited = now() - start;
    if (waited >= limitMs) {
      throw new Error(`${channel} packs for ${build} still missing on ${missing.length} head(s) after ${Math.round(waited / 60_000)} min: ${missing.slice(0, 8).join(', ')} (FR-A19: the cook has not finished)`);
    }
    log(`waiting: ${channel} packs for ${build.slice(0, 10)} missing on ${missing.length} head(s): ${missing.slice(0, 4).join(', ')}`);
    await sleep(everyMs);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const build = process.argv[2] ?? '';
  const channel = process.argv.includes('--channel=staging') ? 'staging' : 'production';
  const wait = process.argv.find(arg => arg.startsWith('--wait='));
  if (wait !== undefined) {
    await waitForPacks(build, channel, {log: line => console.log(line), limitMs: Number(wait.slice(7)) * 60_000})
      .catch((/** @type {unknown} */ error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
  } else {
    const missing = await missingPacks(build, channel);
    if (missing.length > 0) {
      console.error(`${channel} packs for ${build}: ${missing.length} head(s) missing: ${missing.join(', ')}`);
      process.exitCode = 1;
    } else console.log(`PASS ${channel} packs ${build}: every advertised head has its cooked index`);
  }
}
