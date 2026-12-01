/** Meta FAST-ENGINE-RELEASE FER16: a cook index a newer validator replaced must not stay stale at cooked.wildshard.io. v0.1.108
 *  held when 27 indexes were cached for a year (`immutable`) while R2 held the new verdicts. Since FER2c an index is written for
 *  a minute; this purges a replaced index's URL from the wildshard.io zone cache at once, with a token scoped to Cache Purge on
 *  that zone only (`wildshard-cook-purge`). With no token the cook logs the skip and goes on: a purge never fails a cook. */
// oxlint-disable-next-line import/no-nodejs-modules -- The MacBook's cook reads the token from its own file (J482).
import {readFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- As above.
import {homedir} from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- As above.
import {join} from 'node:path';
// oxlint-disable-next-line import/no-nodejs-modules -- `parseEnv` reads the token file as `--env-file` would.
import {parseEnv} from 'node:util';
import {COOKED_ORIGIN} from '../../shared/game/shardfile/cookedPackPaths';

/** Purge these cooked-store keys' public URLs. Never throws: a failed purge is a logged line, and the index's minute-long
 *  cache ends it anyway. */
export type IndexPurge = (keys: readonly string[]) => Promise<void>;
export interface PurgeCredentials {readonly token: string; readonly zone: string}

/** Cloudflare takes at most 30 URLs per purge call. */
export const PURGE_BATCH = 30;
export const PURGE_FILE: string = join(homedir(), '.config', 'wildshard', 'cf-cook-purge.env');
const TOKEN = /^[\w-]{20,200}$/u, ZONE = /^[a-f0-9]{32}$/u;

/** The token from the environment (the box's cook.env), else the MacBook's `cf-cook-purge.env`; undefined when neither holds
 *  a well-formed pair. */
export function purgeCredentials(env: Readonly<Record<string, string | undefined>> = process.env, file: string = PURGE_FILE): PurgeCredentials | undefined {
  const pick = (rows: Readonly<Record<string, string | undefined>>): PurgeCredentials | undefined => {
    const token = rows['CLOUDFLARE_PURGE_TOKEN']?.trim() ?? '', zone = rows['CLOUDFLARE_PURGE_ZONE_ID']?.trim() ?? '';
    return TOKEN.test(token) && ZONE.test(zone) ? {token, zone} : undefined;
  };
  const held = pick(env);
  if (held !== undefined) return held;
  try { return pick(parseEnv(readFileSync(file, 'utf8'))); } catch { return undefined; }
}

/** POST the URLs to the zone's purge_cache, 30 at a time. Throws on a refusal, naming the status, never the token. */
export async function purgeUrls(urls: readonly string[], credentials: PurgeCredentials, send: typeof fetch = fetch): Promise<number> {
  let purged = 0;
  for (let at = 0; at < urls.length; at += PURGE_BATCH) {
    const files = urls.slice(at, at + PURGE_BATCH);
    const response = await send(`https://api.cloudflare.com/client/v4/zones/${credentials.zone}/purge_cache`, {method: 'POST',
      headers: {authorization: `Bearer ${credentials.token}`, 'content-type': 'application/json'}, body: JSON.stringify({files}),
      signal: AbortSignal.timeout(30_000)});
    const answer = await response.json().catch(() => ({})) as {success?: boolean; errors?: readonly {code?: number; message?: string}[]};
    if (!response.ok || answer.success !== true) {
      const why = (answer.errors ?? []).map(error => `${error.code ?? '?'} ${error.message ?? ''}`.trim()).join('; ').slice(0, 200);
      throw new Error(`Cloudflare purge answered ${response.status}${why === '' ? '' : `: ${why}`}`);
    }
    purged += files.length;
  }
  return purged;
}

export interface IndexPurgeOptions {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly file?: string;
  readonly fetch?: typeof fetch;
  readonly log?: (line: string) => void;
  readonly origin?: string;
}

/** The cook's purge: each key's URL at cooked.wildshard.io, purged with the scoped token, or the skip logged. */
export function indexPurge(options: IndexPurgeOptions = {}): IndexPurge {
  const log = options.log ?? ((line: string): void => { console.info(line); }), origin = options.origin ?? COOKED_ORIGIN;
  const credentials = purgeCredentials(options.env, options.file);
  return async keys => {
    if (keys.length === 0) return;
    const urls = keys.map(key => `${origin}${key}`);
    if (credentials === undefined) {
      log(`index purge skipped: no CLOUDFLARE_PURGE_TOKEN; ${urls.join(', ')} may serve the old index for up to its cache age`);
      return;
    }
    try {
      log(`index purge: ${await purgeUrls(urls, credentials, options.fetch)} URL(s) purged: ${urls.join(', ')}`);
    } catch (error) {
      log(`index purge failed (${error instanceof Error ? error.message : String(error)}); ${urls.join(', ')} may serve the old index for up to its cache age`);
    }
  };
}
