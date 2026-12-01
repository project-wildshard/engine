// Meta CACHE-FRIENDLY-COOK-BUCKET CK1 (opus-cachekey, 2026-11-29). Before engine 133ffda99, publishCooked asked for headers
// by page path, so content-named `common/<sha256>` copies went up as `max-age=300`; versioned indexes did too. Their keys
// never hold other bytes, so both are immutable. `putImmutable` skips a key that exists, so the live objects keep their old
// header until this one-shot copies each onto itself with `immutable`, keeping its type, encoding and `x-amz-meta-*`
// (the cook's sha256 check reads `x-amz-meta-sha256`). Dry run by default; `--run` re-stamps. Uses the aws CLI for HEAD and
// the self-copy, since the pack store has no copy.
// Meta FAST-ENGINE-RELEASE FER16: `--indexes` re-stamps the versioned indexes instead, with the cook's minute-long header
// (INDEX_HEADERS), since those written before engine 99b6d67c9 still carry the year-long `immutable` one; `--run` then purges
// each re-stamped index's URL from the zone cache (CLOUDFLARE_PURGE_TOKEN, from the environment or cf-cook-purge.env).
// CLI: node --env-file=$HOME/.config/wildshard/cook.env --import ./src/scripts/bake-loader.mjs src/scripts/cooked-restamp.mjs [--indexes] [--run] [--prefix=shards/]
import {execFile} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {parseArgs, promisify} from 'node:util';
import {r2Store} from '../cook/game/packStore.ts';
import {INDEX_HEADERS} from '../cook/game/publishCooked.ts';
import {purgeCredentials, purgeUrls} from '../cook/game/indexPurge.ts';
import {COOKED_ORIGIN} from '../shared/game/shardfile/cookedPackPaths.ts';

export const IMMUTABLE = 'public, max-age=31536000, immutable';
const CONTENT = /\/common\/[a-f0-9]{64}\.[a-z0-9.]+$/u;
const INDEX = /^shards\/[^/]+\/[^/]+\/cooks\/[^/]+\/[a-f0-9]{64}\/index\.json$/u;

/** A key whose bytes can never change: a content-named copy. A versioned index is not one: a newer validator replaces its
 *  admission row in place (QA 11-26 row 93; v0.1.108 held on a year-cached old verdict, meta FAST-ENGINE-RELEASE FER2c).
 *  @param {string} key */
export function restampable(key) {
  return CONTENT.test(key) && !INDEX.test(key);
}

/** FER16: a versioned index, which `--indexes` re-stamps with INDEX_HEADERS' minute-long cache. @param {string} key */
export function indexKey(key) {
  return INDEX.test(key);
}

/** The keys a run looks at, and the Cache-Control each must end with.
 *  @param {readonly string[]} keys @param {boolean} indexes */
export function restampPlan(keys, indexes) {
  return {keys: keys.filter(indexes ? indexKey : restampable), cache: indexes ? INDEX_HEADERS.cache : IMMUTABLE};
}

/** The self-copy arguments that keep everything but Cache-Control. FER16: only the bytes the HEAD saw are copied
 *  (`--copy-source-if-match`), so a cook that replaced the index meanwhile keeps its newer verdict.
 * @param {string} bucket @param {string} key @param {{ContentType?: string, ContentEncoding?: string, Metadata?: Record<string, string>, ETag?: string}} head
 * @param {string} [cache] */
export function copyArgs(bucket, key, head, cache = IMMUTABLE) {
  return ['s3api', 'copy-object', '--bucket', bucket, '--key', key, '--copy-source', `${bucket}/${key}`,
    ...(head.ETag ? ['--copy-source-if-match', head.ETag] : []),
    '--metadata-directive', 'REPLACE', '--cache-control', cache, '--content-type', head.ContentType ?? 'application/octet-stream',
    '--metadata', JSON.stringify(head.Metadata ?? {}), ...(head.ContentEncoding ? ['--content-encoding', head.ContentEncoding] : [])];
}

async function main() {
  const {values} = parseArgs({options: {run: {type: 'boolean', default: false}, indexes: {type: 'boolean', default: false},
    prefix: {type: 'string', default: 'shards/'}}});
  const env = process.env, absent = ['R2_ACCOUNT_ID', 'R2_COOKED_ACCESS_KEY_ID', 'R2_COOKED_SECRET_ACCESS_KEY'].filter(name => !env[name]);
  if (absent.length > 0) throw new Error(`cooked-restamp: missing ${absent.join(', ')}; run with --env-file=$HOME/.config/wildshard/cook.env --import ./src/scripts/bake-loader.mjs`);
  const endpoint = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, bucket = 'wildshard-cooked';
  const store = r2Store({endpoint, bucket, accessKeyId: env.R2_COOKED_ACCESS_KEY_ID ?? '', secretAccessKey: env.R2_COOKED_SECRET_ACCESS_KEY ?? ''});
  const aws = promisify(execFile), awsEnv = {...env, AWS_ACCESS_KEY_ID: env.R2_COOKED_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: env.R2_COOKED_SECRET_ACCESS_KEY,
    AWS_DEFAULT_REGION: 'auto'};
  const call = async (/** @type {string[]} */ args) => JSON.parse((await aws('aws', [...args, '--endpoint-url', endpoint, '--output', 'json'], {env: awsEnv})).stdout || '{}');
  const {keys, cache} = restampPlan((await store.list(values.prefix)).map(row => row.key), values.indexes);
  const credentials = purgeCredentials();
  if (values.indexes && values.run && credentials === undefined) throw new Error('cooked-restamp --indexes --run: no CLOUDFLARE_PURGE_TOKEN; a re-stamped index would stay cached at its old header');
  const short = [], counts = new Map(), /** @type {string[]} */ moved = [];
  let next = 0;
  const worker = async () => {
    for (let at = next++; at < keys.length; at = next++) {
      const key = keys[at] ?? '', head = await call(['s3api', 'head-object', '--bucket', bucket, '--key', key]);
      if (head.CacheControl === cache) continue;
      short.push(key); counts.set(head.CacheControl ?? '(none)', (counts.get(head.CacheControl ?? '(none)') ?? 0) + 1);
      if (!values.run) continue;
      try {
        await call(copyArgs(bucket, key, head, cache));
      } catch (error) {
        // A cook replaced it after the HEAD, with the cook's own header: nothing to re-stamp, but its URL is still purged.
        if (!/PreconditionFailed|\(412\)/u.test(String(error))) throw error;
        moved.push(key);
      }
    }
  };
  await Promise.all(Array.from({length: 8}, worker));
  for (const key of short.sort()) console.log(key);
  const kind = values.indexes ? 'versioned indexes' : 'immutable-named keys';
  console.log(`cooked-restamp: ${keys.length} ${kind}, ${short.length} not at "${cache}" (${[...counts].map(([held, n]) => `${n} ${held}`).join(', ') || 'none'}); ${values.run ? `re-stamped${moved.length === 0 ? '' : `, ${moved.length} replaced by a cook meanwhile`}` : 'dry run, --run re-stamps'}`);
  // FER16: the CDN holds each re-stamped index under its old header until purged.
  if (values.indexes && values.run && credentials !== undefined && short.length > 0)
    console.log(`cooked-restamp: purged ${await purgeUrls(short.map(key => `${COOKED_ORIGIN}${key}`), credentials)} index URL(s) from the zone cache`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
