#!/usr/bin/env node
// MAP-NEXT MN4 (meta docs/plans/MULTI-REPO-SAGA/MMO-SAGA/MAP-NEXT-PLAN.md; J450, Jake 2026-11-19: "The map and the minimap should
// never be broken ... done at cook time"): every zone a staging or production page can enter has its map.
//   node --import ./src/scripts/bake-loader.mjs src/scripts/cooked-map-audit.mjs [--channel production|staging]... [--json]
// RETIRE-PACKS-BUCKET RP9 (J555): it reads the cooked store, as pages do. For each channel, the signed release file and placement
// file (`<channel>.json`, `<channel>-placements.json`; read, not verified: this is a report) make the channel's zone table
// (`page-release/zone-table.mjs` `zoneTableOf`), and each zone's cooked index sits at its cook address on `cooked.wildshard.io`.
// A zone is missing its map when:
//   no-map    its index maps no `cooked-map-v1` object of either size (the page draws its olive plot);
//   map-404   its index names both but the store does not serve one;
//   no-index  the zone has no cooked index at the release's cook (the page leaves the zone out, map and all).
// Exit 1 when any zone is missing its map (MN6's scheduled audit goes red on it, naming the slug).
import { agentFetch } from './agent-requests.mjs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { zoneTableOf } from './page-release/zone-table.mjs';

/** @typedef {'production' | 'staging'} Channel */
/** @typedef {'ok' | 'no-map' | 'map-404' | 'no-index'} HeadState */
/** @typedef {{channel: Channel, build: string, slug: string, shardVersion: string, hash: string, from: string[], state: HeadState, detail?: string}} HeadRow */

export const COOKED = 'https://cooked.wildshard.io/';
const RELEASES = 'https://releases.wildshard.io/';
/** The states that make the audit red. */
export const MISSING = Object.freeze(['no-map', 'map-404', 'no-index']);
const fileName = (/** @type {string} */ key) => key.slice(key.lastIndexOf('/') + 1);
/** The cook's map paths inside an index's `objects`, as `src/shared/game/shardfile/cookedMapPath.ts` names them (version 1). */
export const mapKeys = (/** @type {string} */ slug) =>
  ['', '-cell'].map(size => `shardfiles/${slug.replace(/^_/u, '')}/cooked-map-v1${size}.png`);

/**
 * @param {{fetch?: typeof fetch, channels?: readonly Channel[], cooked?: string, releases?: string, now?: () => number}} [ports]
 * @returns {Promise<HeadRow[]>}
 */
export async function auditCookedMaps(ports = {}) {
  const read = ports.fetch ?? agentFetch, cooked = ports.cooked ?? COOKED, releases = ports.releases ?? RELEASES;
  const minute = Math.floor((ports.now ?? Date.now)() / 60_000);
  /** @param {string} url */
  const json = async url => {
    const response = await read(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000) });
    if (response.status === 404) { await response.body?.cancel(); return undefined; }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`${url} answered ${response.status}`); }
    return response.json();
  };
  /** @param {string} url */
  const served = async url => {
    const response = await read(url, { method: 'HEAD', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000) });
    await response.body?.cancel();
    return response.ok;
  };
  /** @param {string} url @returns {Promise<any>} */
  const signedBody = async url => {
    const signed = /** @type {{body?: unknown} | undefined} */ (await json(url));
    return typeof signed?.body === 'string' ? JSON.parse(signed.body) : undefined;
  };
  /** @type {HeadRow[]} */
  const rows = [];
  for (const channel of ports.channels ?? /** @type {const} */ (['production', 'staging'])) {
    const release = await signedBody(`${releases}${channel}.json`);
    if (release === undefined) throw new Error(`${channel} has no signed release file`);
    const placements = await signedBody(`${releases}${channel}-placements.json`) ?? null;
    const table = zoneTableOf(release, placements);
    const served_by_release = new Set(/** @type {{slug: string}[]} */ (release.shards).map(shard => shard.slug.replace(/^_/u, '')));
    rows.push(...await Promise.all(table.zones.map(async zone => {
      const base = { channel, build: release.engineBuild, slug: zone.slug, shardVersion: zone.shardVersion, hash: '', from: [served_by_release.has(zone.slug) ? 'release' : 'placed'] };
      const index = /** @type {{hash?: string, objects?: Record<string, string>} | undefined} */ (await json(`${cooked}${zone.index}?t=${minute}`));
      if (index === undefined) return /** @type {HeadRow} */ ({ ...base, state: 'no-index', detail: `no index at ${zone.index}` });
      const named = { ...base, hash: index.hash ?? '' }, objects = index.objects ?? {}, wanted = mapKeys(zone.slug);
      const absent = wanted.filter(key => typeof objects[key] !== 'string');
      if (absent.length > 0) return /** @type {HeadRow} */ ({ ...named, state: 'no-map', detail: `index maps no ${absent.map(fileName).join(', ')}` });
      const unserved = [];
      for (const key of wanted) if (!await served(`${cooked}${objects[key]}`)) unserved.push(fileName(key));
      return /** @type {HeadRow} */ (unserved.length > 0 ? { ...named, state: 'map-404', detail: `store serves no ${unserved.join(', ')}` } : { ...named, state: 'ok' });
    })));
  }
  return rows;
}

/** One line a zone that is not ok, then a summary line a channel. @param {readonly HeadRow[]} rows @returns {string[]} */
export function auditLines(rows) {
  const lines = [];
  for (const channel of new Set(rows.map(row => row.channel))) {
    const mine = rows.filter(row => row.channel === channel), missing = mine.filter(row => MISSING.includes(row.state));
    for (const head of missing.sort((a, b) => a.slug.localeCompare(b.slug)))
      lines.push(`MISSING ${channel} ${head.slug} ${head.shardVersion} (${head.from.join('+')}): ${head.state}${head.detail === undefined ? '' : `, ${head.detail}`}`);
    lines.push(`${channel} build ${mine[0]?.build.slice(0, 12) ?? '?'}: ${mine.length} zones, ${mine.filter(row => row.state === 'ok').length} mapped, ${missing.length} missing a map`);
  }
  return lines;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2), channels = /** @type {Channel[]} */ (args.flatMap((arg, at) => arg === '--channel' ? [args[at + 1]] : []));
  for (const channel of channels) if (channel !== 'production' && channel !== 'staging') throw new Error('usage: cooked-map-audit [--channel production|staging]... [--json]');
  const rows = await auditCookedMaps(channels.length === 0 ? {} : { channels });
  if (args.includes('--json')) console.log(JSON.stringify(rows, null, 2)); else for (const line of auditLines(rows)) console.log(line);
  const missing = rows.filter(row => MISSING.includes(row.state));
  if (missing.length > 0) { console.error(`cooked-map-audit: ${missing.length} zone(s) missing a map: ${[...new Set(missing.map(row => `${row.channel}/${row.slug}`))].join(', ')}`); process.exit(1); }
}
