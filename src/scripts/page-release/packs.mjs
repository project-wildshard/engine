// A build's road, its grid-only server book and grid parts, in wildshard-cooked (J138, J234, PV25). RETIRE-PACKS-BUCKET RP10
// (meta RETIRE-PACKS-BUCKET D1): rooms read only the cooked store (RP5) and the signer checks it there (RP7), so nothing goes to the retired packs
// bucket any more; a zone's own packs are its cooked index's. Parts first, the book last. An object that
// is already there must have the same decoded bytes; nothing is ever overwritten. The producer's packs gate
// (docs/server-release.md) refuses to sign a build whose book or parts are missing, so this runs before the page.
// Writes go through `wrangler r2 object put --remote` with wrangler's own login; reads are public GETs with the
// channel page's Origin, so CORS is proven too. Host-independent: the Workers page host keeps this file.
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';
export const CLOUDFLARE_ACCOUNT = '0a870ffdd1b0bca67f7fedad77f67957';
/** @typedef {{bucket: string, origin: string}} Destination */
const cooked = {bucket:'wildshard-cooked', origin:'https://cooked.wildshard.io'};
const sha256 = (/** @type {Uint8Array} */ bytes) => createHash('sha256').update(bytes).digest('hex');

/** Server books/parts move together into dist-content/ on a split page release.
 * @param {string} root @param {string} bookPath */
export function serverPackOutputRoot(root, bookPath) {
  for (const name of ['dist', 'dist-content']) {
    const dir = join(root, name);
    if (existsSync(join(dir, bookPath))) return dir;
  }
  throw new Error(`Server book ${bookPath} is missing from dist/ and dist-content/`);
}

/**
 * @param {{log: (line: string) => void, exec?: typeof execFileSync, fetch?: typeof fetch, sleep?: (ms: number) => Promise<void>}} options
 * @returns {import('./flow.mjs').PackStore}
 */
export function r2Packs({log, exec = execFileSync, fetch: get = fetch, sleep = delay}) {
  let reads = 0;
  const transient = new Set([408, 429, 500, 502, 503, 504]);
  /** @param {Destination} target @param {string} path @param {string} cors */
  async function readPublished(target, path, cors) {
    for (let attempt = 1; ; attempt++) {
      // A new query also keeps cached misses out of each retry.
      const url = new URL(path, target.origin);
      url.searchParams.set('page-release', `${Date.now().toString(36)}-${(reads++).toString(36)}`);
      try {
        const response = await get(url, {headers:{Origin:cors}, cache:'no-store', redirect:'error', signal:AbortSignal.timeout(60_000)});
        if (response.status === 200) return {response, bytes:Buffer.from(await response.arrayBuffer())};
        await response.body?.cancel();
        if (!transient.has(response.status)) return {response, bytes:null};
        throw new Error(`HTTP ${response.status}`);
      } catch (error) {
        if (attempt === 3) throw new Error(`Could not read server pack ${path} after three attempts`, {cause:error});
        log(`packs ${path}: transient read failure, retrying`);
        await sleep(attempt*1000);
      }
    }
  }
  /** @param {Destination} target @param {string} path @param {string} cors @param {Uint8Array} expected @returns {Promise<boolean>} false on 404 */
  async function current(target, path, cors, expected) {
    const url = new URL(path, target.origin).href;
    const {response, bytes} = await readPublished(target, path, cors);
    if (response.status === 404) return false;
    if (response.status !== 200) throw new Error(`${url} answered ${response.status}`);
    if (response.headers.get('access-control-allow-origin') !== cors) throw new Error(`${url} CORS is ${response.headers.get('access-control-allow-origin')}, not ${cors}`);
    // The CDN may re-encode (PACKS-CDN PC2): the decoded bytes are what must match.
    if (bytes === null || bytes.length !== expected.length || sha256(bytes) !== sha256(expected)) throw new Error(`${url} exists with different bytes: never overwritten`);
    return true;
  }
  /** @param {Destination} target @param {string} key @param {string} file @param {string} type @param {string} [encoding] */
  function put(target, key, file, type, encoding) {
    const args = ['r2', 'object', 'put', `${target.bucket}/${key.replace(/^\//u, '')}`, '--remote', '--file', file, '--content-type', type, '--cache-control', 'public, max-age=31536000, immutable'];
    if (encoding !== undefined) args.push('--content-encoding', encoding);
    exec('wrangler', args, {env: {...process.env, CLOUDFLARE_ACCOUNT_ID: CLOUDFLARE_ACCOUNT}, stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000, maxBuffer: 1024 * 1024});
  }
  /** @param {Destination} target @param {string} path @param {string} cors @param {Uint8Array} expected */
  async function landed(target, path, cors, expected) {
    for (let attempt = 0; attempt < 6; attempt++) {
      if (await current(target, path, cors, expected)) return;
      await sleep(5_000);
    }
    throw new Error(`${path} still 404 at ${target.origin} after upload`);
  }
  /** @param {{root: string, build: string}} context */
  async function load({root, build}) {
    const {readServerPackBook, serverPackBookPath} = await import(pathToFileURL(join(root, 'src/shared/game/shardfile/serverPack.ts')).href);
    const bookPath = serverPackBookPath(build), dist = serverPackOutputRoot(root, bookPath);
    const bookBytes = readFileSync(join(dist, bookPath)), book = readServerPackBook(JSON.parse(bookBytes.toString('utf8')));
    if (book.build !== build) throw new Error(`${bookPath} names ${book.build}`);
    /** @type {Map<string, {url: string, bytes: number, hash: string, wireBytes: number, files: readonly (readonly [string, number, number])[]}>} */
    const parts = new Map();
    for (const pack of [...Object.values(book.shards), ...(book.grid === undefined ? [] : [book.grid])]) {
      for (const part of [pack, ...(pack.more ?? [])]) {
        const previous = parts.get(part.url);
        if (previous !== undefined && (previous.hash !== part.hash || previous.wireBytes !== part.wireBytes)) throw new Error(`${part.url} named twice with different bytes`);
        parts.set(part.url, part);
      }
    }
    /** @param {{url: string, bytes: number, hash: string, wireBytes: number, files: readonly (readonly [string, number, number])[]}} part */
    const local = part => {
      const file = resolve(dist, `.${part.url}`);
      if (!file.startsWith(`${resolve(dist)}/`)) throw new Error(`${part.url} escapes dist`);
      const compressed = readFileSync(file), decoded = brotliDecompressSync(compressed);
      if (compressed.length !== part.wireBytes || decoded.length !== part.bytes || sha256(decoded) !== part.hash) throw new Error(`local ${part.url} does not match the book`);
      for (const [path, offset, size] of part.files) {
        if (path === '' || path.split('/').includes('..') || offset < 0 || size < 0 || offset + size > decoded.length) throw new Error(`${part.url} member ${path} is out of bounds`);
      }
      return {file, decoded};
    };
    return {root, build, dist, bookPath, bookBytes, parts, local, grid:book.grid};
  }
  /** PV25: the cooked book contains the build's road. Zone packs have their own versioned indexes.
   * @param {Awaited<ReturnType<typeof load>>} data @param {string} cors @param {boolean} write */
  async function readyGrid({root, build, bookPath, grid, local}, cors, write) {
    if (grid === undefined) return;
    for (const part of [grid, ...grid.more ?? []]) {
      const {file, decoded} = local(part);
      if (await current(cooked, part.url, cors, decoded)) continue;
      if (!write) throw new Error(`${new URL(part.url, cooked.origin).href} is missing`);
      put(cooked, part.url, file, 'application/octet-stream', 'br');
      await landed(cooked, part.url, cors, decoded);
    }
    const bytes = Buffer.from(`${JSON.stringify({book:'server', build, shards:{}, grid})}\n`);
    if (!await current(cooked, bookPath, cors, bytes)) {
      if (!write) throw new Error(`${new URL(bookPath, cooked.origin).href} is missing`);
      mkdirSync(join(root, 'tmp'), {recursive:true});
      const scratch = mkdtempSync(join(root, 'tmp', 'page-grid-'));
      try {
        const file = join(scratch, 'book.json');
        writeFileSync(file, bytes);
        put(cooked, bookPath, file, 'application/json');
        await landed(cooked, bookPath, cors, bytes);
      } finally { rmSync(scratch, {recursive:true, force:true}); }
    }
    log(`road ${build}: cooked book and strips verified at ${new URL(bookPath, cooked.origin).href}`);
  }
  return {
    async publish({root, build, cors, dryRun}) {
      const book = new URL(`assets/spawn/server-${build}.json`, `${cooked.origin}/`).href;
      if (dryRun) {
        log(`DRY-RUN would read dist/assets/spawn/server-${build}.json, PUT each missing grid part and the grid-only book to r2 ${cooked.bucket} (wrangler, account ${CLOUDFLARE_ACCOUNT})`);
        return {parts: 0, uploaded: 0, held: 0, book, cors};
      }
      const data = await load({root, build}), grid = data.grid === undefined ? [] : [data.grid, ...data.grid.more ?? []];
      await readyGrid(data, cors, true);
      return {parts: grid.length, uploaded: 0, held: grid.length, book, cors};
    },
    async verify({root, build, cors}) {
      const data = await load({root, build}), grid = data.grid === undefined ? [] : [data.grid, ...data.grid.more ?? []];
      await readyGrid(data, cors, false);
      return {parts: grid.length, uploaded: 0, held: grid.length, book: new URL(data.bookPath, `${cooked.origin}/`).href, cors};
    },
  };
}
