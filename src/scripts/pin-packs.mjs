#!/usr/bin/env node
// Meta QA 11-25 row 64: a pin never moves a channel's head to a revision with no packs for a build that channel serves.
// Pine r18 and Driftwood r13 moved on staging after v0.1.91's cut with no packs for that build, read REV-BEHIND and could
// not be entered; on production that locks players out. FR-A17 checks every head at promotion; this checks the one head
// a pin moves, at pin time, against the build the channel serves a new page (the newest in its live deploy-chunks.json),
// read again on every pass so a deploy mid-wait counts. shard-pin.yml runs it before it writes the pin: it waits, bounded, for the cook (which takes
// an advertised head first, FR-A20), then refuses, naming each build still missing. ALLOW_MISSING_PACKS=1 is the J381
// hatch, as for FR-A17.
//
//   node src/scripts/pin-packs.mjs <slug> <hash> <staging|prod> [--wait=<minutes>]
//
// RETIRE-PACKS-BUCKET RP9 (J555): pages and rooms read only the cooked store, so the head's packs are its cooked index at the
// cook the channel's signed release names, at the head's shard version (the API's upload row), read with the channel page's
// Origin. The build-keyed indexes the retired packs bucket held are gone.
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {agentFetch} from './agent-requests.mjs';

const COOKED = 'https://cooked.wildshard.io';
const RELEASES = 'https://releases.wildshard.io';
const SHARDFILES = 'https://api.wildshard.io/api/shardfiles';
/** A pin's channel, as the release files and the page origins name it. */
const CHANNEL = Object.freeze({staging: {release: 'staging', origin: 'https://staging.wildshard.io'}, prod: {release: 'production', origin: 'https://play.wildshard.io'}});

/** @typedef {(url: string | URL, init?: RequestInit) => Promise<Response>} Fetch */

/** @param {Fetch} read @param {string} url @returns {Promise<any>} */
async function readJson(read, url) {
  const response = await read(url, {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000)});
  if (!response.ok) { await response.body?.cancel(); throw new Error(`${url} answered ${response.status}`); }
  return response.json();
}

/**
 * Why the head has no cooked index a page of the channel reads: `[]` when it has one, else one line.
 * @param {string} slug @param {string} hash @param {'staging'|'prod'} channel @param {Fetch} [read] @returns {Promise<string[]>}
 */
export async function headPackGaps(slug, hash, channel, read = agentFetch) {
  if (!/^[0-9a-f]{64}$/u.test(hash)) throw new Error(`A pin's pack check needs the head's sha256, not ${hash}`);
  const {release, origin} = CHANNEL[channel];
  const signed = /** @type {{body?: unknown}} */ (await readJson(read, `${RELEASES}/${release}.json`));
  const cook = typeof signed.body === 'string' ? /** @type {{cook?: {version?: unknown, hash?: unknown}}} */ (JSON.parse(signed.body)).cook : undefined;
  if (typeof cook?.version !== 'string' || typeof cook.hash !== 'string') return [`${release}'s release names no cook`];
  /** @type {{shardfiles?: {hash?: unknown, shardVersion?: unknown}[]}} */
  const list = await readJson(read, SHARDFILES);
  const shardVersion = list.shardfiles?.find(row => row.hash === hash)?.shardVersion;
  if (typeof shardVersion !== 'string') return [`the API names no shard version for ${hash.slice(0, 8)}`];
  let status = 0;
  try {
    const index = await read(`${COOKED}/shards/${slug.replace(/^_/u, '')}/${shardVersion}/cooks/${cook.version}/${cook.hash}/index.json`, {
      cache: 'no-store', redirect: 'error', headers: {Origin: origin}, signal: AbortSignal.timeout(30_000)});
    status = index.status;
    await index.body?.cancel();
  } catch { status = 0; }
  return status === 200 ? [] : [`${shardVersion} at cook ${cook.version} ${status === 0 ? 'unread' : String(status)}`];
}

/**
 * Wait until the head is cooked at the channel's cook; refuse after `limitMs`, naming what is missing. The release file is read
 * again on every pass: a release that moves to a new cook mid-wait is waited for too.
 * @param {{slug: string, hash: string, channel: 'staging'|'prod', log: (line: string) => void, read?: Fetch,
 *   sleep?: (ms: number) => Promise<void>, now?: () => number, limitMs?: number, everyMs?: number}} options
 */
export async function waitForHeadPacks({slug, hash, channel, log, read = agentFetch, sleep = async ms => { await delay(ms); },
  now = Date.now, limitMs = 40 * 60_000, everyMs = 60_000}) {
  const start = now();
  for (;;) {
    const missing = await headPackGaps(slug, hash, channel, read);
    if (missing.length === 0) {
      log(`PASS ${slug} ${hash.slice(0, 8)} is cooked at the cook ${channel} serves`);
      return;
    }
    const waited = now() - start;
    if (waited >= limitMs) {
      throw new Error(`pin refused: ${slug} ${hash.slice(0, 8)} has no cooked index ${channel} reads after `
        + `${Math.round(waited / 60_000)} min: ${missing.join(', ')}. Moving it would leave the zone unenterable (REV-BEHIND, QA 11-25 row 64); `
        + 'the cook takes an advertised head first (FR-A20). ALLOW_MISSING_PACKS=1 (J381, named in the run) pins anyway');
    }
    log(`waiting: ${slug} ${hash.slice(0, 8)} has no cooked index yet: ${missing.join(', ')} (${Math.round(waited / 60_000)} min)`);
    await sleep(everyMs);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [slug = '', hash = '', channel = ''] = process.argv.slice(2);
  const wait = process.argv.find(arg => arg.startsWith('--wait='));
  if (channel !== 'staging' && channel !== 'prod') {
    console.error('usage: node src/scripts/pin-packs.mjs <slug> <hash> <staging|prod> [--wait=<minutes>]');
    process.exitCode = 2;
  } else if (process.env.ALLOW_MISSING_PACKS === '1') {
    console.log(`ALLOW_MISSING_PACKS=1 (J381): ${slug} ${hash.slice(0, 8)} pins without the pack check`);
  } else {
    await waitForHeadPacks({slug, hash, channel, log: line => { console.log(line); }, limitMs: Number(wait?.slice(7) ?? '0') * 60_000})
      .catch((/** @type {unknown} */ error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
  }
}
