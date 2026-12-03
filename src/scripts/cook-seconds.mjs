// ENGINE-BENCHMARKS EB18 (D1, D6): the cook seconds trend. Every cook already writes its seconds into its index
// (`CookIndex.seconds`, src/cook/game/cookWorker.ts); until now only cook-prefill.mjs read them, to order its slots. This lists
// every pinned zone's cook indexes in the cooked store and prints the seconds per pin, by shard version and cook revision
// (cook version and cook hash, oldest first). It flags a pin whose same shard version cooked over 25 % slower under its newest
// cook revision than the median of the three before it. A new shard version starts its own series, so new content never flags.
// A flag is a session-brief alarm (D6), never a row: with `--receipt` each one is a `COOK-SLOWER` receipt line and the run ends
// `COOK-SECONDS CHECKED`, which meta scripts/alarms.mjs reads (a later run without the flag clears it).
// The release train runs it detached after its cook prefill, so every release reads its own cook (release-train.ts).
// CLI: node --env-file=$HOME/.config/wildshard/cook.env --import ./src/scripts/bake-loader.mjs src/scripts/cook-seconds.mjs
//        [--receipt] [--tag vX.Y.Z] [--store=<dir>]
// It reads the store as the prefill does: R2 `wildshard-cooked` directly with the cook keys (never the CDN, whose cache can hold a
// replaced index), or a local folder store with --store. Read only: it writes nothing to the store.
import {appendFileSync, mkdirSync, readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {folderStore, r2Store} from '../cook/game/packStore.ts';

/** A newest cook this much slower than the median of the ones before it flags (D6). */
export const SLOWER = 1.25;
/** How many earlier cooks of the same shard version the newest is judged against. */
export const LAST = 3;
const R2_KEYS = ['R2_ACCOUNT_ID', 'R2_COOKED_ACCESS_KEY_ID', 'R2_COOKED_SECRET_ACCESS_KEY'];
const INDEX = /^shards\/([a-z0-9][a-z0-9-]*)\/([^/]+)\/cooks\/([^/]+)\/([a-f0-9]{64})\/index\.json$/u;

/** @typedef {{slug: string, shardVersion: string, cookVersion: string, cookHash: string, seconds: number, modified: number}} CookRow */
/** @typedef {{list: (prefix: string) => Promise<readonly {key: string, modified: number}[]>, get: (key: string) => Promise<Uint8Array | undefined>}} Store */

/** Every cook index of `slugs` in `store`, with its seconds; an index with no seconds is left out.
 * @param {Store} store @param {readonly string[]} slugs @returns {Promise<CookRow[]>} */
export async function readCooks(store, slugs) {
  const listed = (await Promise.all(slugs.map(slug => store.list(`shards/${slug}/`)))).flat();
  /** @type {CookRow[]} */
  const rows = [];
  const queue = listed.flatMap(row => { const match = INDEX.exec(row.key); return match === null ? [] : [{row, match}]; });
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const {row, match} = next, body = await store.get(row.key);
      const seconds = body === undefined ? undefined : /** @type {{seconds?: unknown}} */ (JSON.parse(new TextDecoder().decode(body))).seconds;
      if (typeof seconds !== 'number' || !Number.isFinite(seconds)) continue;
      rows.push({slug: match[1] ?? '', shardVersion: match[2] ?? '', cookVersion: match[3] ?? '', cookHash: match[4] ?? '', seconds, modified: row.modified});
    }
  };
  await Promise.all(Array.from({length: 16}, worker));
  return rows;
}

const parts = (/** @type {string} */ version) => version.split(/[.+-]/u).map(part => Number.parseInt(part, 10) || 0);
/** Oldest cook first: by cook version, then by when the index was written. @param {CookRow} a @param {CookRow} b */
export function cookOrder(a, b) {
  const [x, y] = [parts(a.cookVersion), parts(b.cookVersion)];
  for (let index = 0; index < Math.max(x.length, y.length); index++) if ((x[index] ?? 0) !== (y[index] ?? 0)) return (x[index] ?? 0) - (y[index] ?? 0);
  return a.modified - b.modified;
}
const median = (/** @type {readonly number[]} */ values) => {
  const sorted = values.slice().sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? /** @type {number} */ (sorted[middle]) : (/** @type {number} */ (sorted[middle - 1]) + /** @type {number} */ (sorted[middle])) / 2;
};

/** The cooks of each pin and shard version, oldest first. @param {readonly CookRow[]} rows @returns {Map<string, CookRow[]>} */
export function series(rows) {
  /** @type {Map<string, CookRow[]>} */
  const found = new Map();
  for (const row of rows) { const key = `${row.slug} ${row.shardVersion}`; found.set(key, [...(found.get(key) ?? []), row]); }
  for (const list of found.values()) list.sort(cookOrder);
  return new Map([...found].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The flags: each shard version whose newest cook is over SLOWER times the median of the LAST cooks before it.
 * @param {readonly CookRow[]} rows @returns {{slug: string, shardVersion: string, newest: CookRow, median: number, ratio: number, before: number}[]} */
export function slowerCooks(rows) {
  const flags = [];
  for (const list of series(rows).values()) {
    const newest = list.at(-1), before = list.slice(-1 - LAST, -1);
    if (newest === undefined || before.length === 0) continue;
    const middle = median(before.map(row => row.seconds)), ratio = middle > 0 ? newest.seconds / middle : 1;
    if (ratio > SLOWER) flags.push({slug: newest.slug, shardVersion: newest.shardVersion, newest, median: middle, ratio, before: before.length});
  }
  return flags;
}

/** One line a flag, as the receipt and the alarm say it. @param {ReturnType<typeof slowerCooks>[number]} flag @param {string | undefined} tag */
export const slowerLine = (flag, tag) => `COOK-SLOWER ${flag.slug} ${flag.shardVersion}: ${flag.newest.seconds.toFixed(1)} s at cook ${flag.newest.cookVersion} `
  + `${flag.newest.cookHash.slice(0, 10)}, ${flag.ratio.toFixed(2)}x the median ${flag.median.toFixed(1)} s of the ${String(flag.before)} before${tag === undefined ? '' : ` (${tag})`}`;

/** The store a run reads: a folder with --store, else R2 with the cook keys, else a refusal naming the command.
 * @param {NodeJS.ProcessEnv} env @param {string | undefined} folder @returns {Store} */
export function cookedStore(env, folder) {
  if (folder !== undefined) return folderStore(resolve(folder));
  const absent = R2_KEYS.filter(name => !env[name]);
  if (absent.length > 0) throw new Error(`${absent.join(', ')} unset: run node --env-file=$HOME/.config/wildshard/cook.env --import ./src/scripts/bake-loader.mjs src/scripts/cook-seconds.mjs`);
  return r2Store({endpoint: `https://${String(env.R2_ACCOUNT_ID)}.r2.cloudflarestorage.com`, bucket: 'wildshard-cooked',
    accessKeyId: String(env.R2_COOKED_ACCESS_KEY_ID), secretAccessKey: String(env.R2_COOKED_SECRET_ACCESS_KEY)});
}

/** @param {string} lane @param {string} message */
function receipt(lane, message) {
  const file = join(homedir(), '.cache/wildshard/lane-receipts.log');
  mkdirSync(dirname(file), {recursive: true});
  appendFileSync(file, `${new Date().toISOString().slice(11, 16)} UTC ${lane} ${message}\n`);
}

async function main() {
  const {values} = parseArgs({options: {receipt: {type: 'boolean', default: false}, tag: {type: 'string'}, store: {type: 'string'}}});
  if (values.tag !== undefined && !/^v\d+\.\d+\.\d+$/u.test(values.tag)) throw new Error('--tag is vX.Y.Z');
  const root = resolve(import.meta.dirname, '..', '..');
  const {shards: pins} = /** @type {{shards: {slug: string}[]}} */ (JSON.parse(readFileSync(join(root, 'test/pins/shardfiles.json'), 'utf8')));
  const slugs = [...new Set(pins.map(pin => pin.slug))].sort();
  const rows = await readCooks(cookedStore(process.env, values.store), slugs);
  for (const [key, list] of series(rows)) console.log(`${key}: ${list.map(row => `${row.cookVersion} ${row.cookHash.slice(0, 8)} ${row.seconds.toFixed(1)} s`).join(', ')}`);
  const listed = new Set(rows.map(row => row.slug)), missing = slugs.filter(slug => !listed.has(slug));
  const flags = slowerCooks(rows);
  console.log(`cook seconds: ${String(listed.size)} of ${String(slugs.length)} pinned zones have cooks${missing.length === 0 ? '' : ` (none for ${missing.join(', ')})`}; ${String(flags.length)} slower`);
  for (const flag of flags) console.log(slowerLine(flag, values.tag));
  if (values.receipt) {
    const lane = process.env['WS_LANE_NAME'] || 'cook-seconds';
    for (const flag of flags) receipt(lane, slowerLine(flag, values.tag));
    receipt(lane, `COOK-SECONDS CHECKED ${String(listed.size)} of ${String(slugs.length)} pins, ${String(flags.length)} slower${values.tag === undefined ? '' : ` (${values.tag})`}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
