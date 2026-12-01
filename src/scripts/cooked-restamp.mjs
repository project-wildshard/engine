// Meta CACHE-FRIENDLY-COOK-BUCKET CK1 (opus-cachekey, 2026-11-29). Before engine 133ffda99, publishCooked asked for headers
// by page path, so content-named `common/<sha256>` copies went up as `max-age=300`; versioned indexes did too. Their keys
// never hold other bytes, so both are immutable. `putImmutable` skips a key that exists, so the live objects keep their old
// header until this one-shot copies each onto itself with `immutable`, keeping its type, encoding and `x-amz-meta-*`
// (the cook's sha256 check reads `x-amz-meta-sha256`). Dry run by default; `--run` re-stamps. Uses the aws CLI for HEAD and
// the self-copy, since the pack store has no copy.
// CLI: node --env-file=$HOME/.config/wildshard/cook.env src/scripts/cooked-restamp.mjs [--run] [--prefix=shards/]
import {execFile} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {parseArgs, promisify} from 'node:util';
import {r2Store} from '../cook/game/packStore.ts';

export const IMMUTABLE = 'public, max-age=31536000, immutable';
const CONTENT = /\/common\/[a-f0-9]{64}\.[a-z0-9.]+$/u;
const INDEX = /^shards\/[^/]+\/[^/]+\/cooks\/[^/]+\/[a-f0-9]{64}\/index\.json$/u;

/** A key whose bytes can never change: a content-named copy. A versioned index is not one: a newer validator replaces its
 *  admission row in place (QA 11-26 row 93; v0.1.108 held on a year-cached old verdict, meta FAST-ENGINE-RELEASE FER2c).
 *  @param {string} key */
export function restampable(key) {
  return CONTENT.test(key) && !INDEX.test(key);
}

/** The self-copy arguments that keep everything but Cache-Control.
 * @param {string} bucket @param {string} key @param {{ContentType?: string, ContentEncoding?: string, Metadata?: Record<string, string>}} head */
export function copyArgs(bucket, key, head) {
  return ['s3api', 'copy-object', '--bucket', bucket, '--key', key, '--copy-source', `${bucket}/${key}`,
    '--metadata-directive', 'REPLACE', '--cache-control', IMMUTABLE, '--content-type', head.ContentType ?? 'application/octet-stream',
    '--metadata', JSON.stringify(head.Metadata ?? {}), ...(head.ContentEncoding ? ['--content-encoding', head.ContentEncoding] : [])];
}

async function main() {
  const {values} = parseArgs({options: {run: {type: 'boolean', default: false}, prefix: {type: 'string', default: 'shards/'}}});
  const env = process.env, absent = ['R2_ACCOUNT_ID', 'R2_COOKED_ACCESS_KEY_ID', 'R2_COOKED_SECRET_ACCESS_KEY'].filter(name => !env[name]);
  if (absent.length > 0) throw new Error(`cooked-restamp: missing ${absent.join(', ')}; run with --env-file=$HOME/.config/wildshard/cook.env`);
  const endpoint = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, bucket = 'wildshard-cooked';
  const store = r2Store({endpoint, bucket, accessKeyId: env.R2_COOKED_ACCESS_KEY_ID ?? '', secretAccessKey: env.R2_COOKED_SECRET_ACCESS_KEY ?? ''});
  const aws = promisify(execFile), awsEnv = {...env, AWS_ACCESS_KEY_ID: env.R2_COOKED_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: env.R2_COOKED_SECRET_ACCESS_KEY,
    AWS_DEFAULT_REGION: 'auto'};
  const call = async (/** @type {string[]} */ args) => JSON.parse((await aws('aws', [...args, '--endpoint-url', endpoint, '--output', 'json'], {env: awsEnv})).stdout || '{}');
  const keys = (await store.list(values.prefix)).map(row => row.key).filter(restampable);
  const short = [], counts = new Map();
  let next = 0;
  const worker = async () => {
    for (let at = next++; at < keys.length; at = next++) {
      const key = keys[at] ?? '', head = await call(['s3api', 'head-object', '--bucket', bucket, '--key', key]);
      if (head.CacheControl === IMMUTABLE) continue;
      short.push(key); counts.set(head.CacheControl ?? '(none)', (counts.get(head.CacheControl ?? '(none)') ?? 0) + 1);
      if (values.run) await call(copyArgs(bucket, key, head));
    }
  };
  await Promise.all(Array.from({length: 8}, worker));
  for (const key of short.sort()) console.log(key);
  console.log(`cooked-restamp: ${keys.length} immutable-named keys, ${short.length} short (${[...counts].map(([cache, n]) => `${n} ${cache}`).join(', ') || 'none'}); ${values.run ? 're-stamped' : 'dry run, --run re-stamps'}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
