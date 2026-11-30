#!/usr/bin/env node
// D24 (G799: no Vite plugins): serve a finished build the way production does, as a plain Node server. It replaces
// `vite preview` and its two plugins (the header replay, now of `_headers`, and Rapier's brotli copy), and keeps what the
// preview server did that callers rely on: encoded files, weak ETags with 304s, byte ranges, `.html`
// rewrites, index.html for any missing page path a page or fetch asks for, and localhost CORS.
//
//   node src/scripts/preview-server.mjs [--outDir dist] [--port 4173] [--host 127.0.0.1] [--root <repo>]
//
// It prints `Local: http://<host>:<port>/` once it listens (callers wait for `:<port>/`), and exits on SIGTERM.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, brotliDecompress, brotliDecompressSync, constants as zlib, createBrotliCompress, createGzip, gzip as gzipCallback } from 'node:zlib';
import { createEncodedFileCache } from './preview-encoded-cache.mjs';
import { readFile as readFileAsync } from 'node:fs/promises';
import { promisify } from 'node:util';
import { createPreviewTelemetrySink } from './preview-telemetry.mjs';
import { keepIdleConnections } from './parity/keep-alive.mjs';
import { DOCUMENT_OPENER, isDocumentRoute, LEAVE_HEADERS, LEAVE_PAGE, LEAVE_PATH } from './app-build/isolation.mjs';

const args = process.argv.slice(2);
/** a `--name value` or `--name=value` argument's value */
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  if (at !== -1) return args[at + 1] ?? fallback;
  return args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
};
const root = resolve(option('root', process.cwd())), outDir = resolve(root, option('outDir', 'dist'));
const contentDir = `${outDir}-content`;
const port = Number(option('port', '4173')), host = option('host', '127.0.0.1');
if (!existsSync(outDir)) throw new Error(`preview-server: no build in ${outDir}`);
// Local anonymous telemetry is recorded outside every public build, never sent
// to production or silently acknowledged by a browser fixture.
const telemetryDirectory = resolve(option('telemetry-dir', fileURLToPath(new URL(`../../tmp/preview-telemetry/${process.pid}-${Date.now()}/`, import.meta.url))));
if (telemetryDirectory === outDir || telemetryDirectory.startsWith(outDir + sep)) throw new Error('preview-server: telemetry must be outside the served build');
const receiveTelemetry = await createPreviewTelemetrySink(telemetryDirectory);
const acceptErrorReports = args.includes('--error-reports');

/** The build's `_headers` (public/_headers, which the build copies into dist; else the tree's own public/_headers), read
 *  the way the page's Workers static assets read it: a line at the left margin opens a rule for a path, an indented
 *  `Name: value` adds a header, `! Name` detaches one an earlier matching rule set, `#` starts a comment. In a path `*` is
 *  a splat (any characters, `/` included) and `:name` one segment; a value's `:splat` and `:name` take what they matched.
 *  The rules replay in order; a header two rules set is
 *  joined with a comma, as Workers join it. A rule for an absolute URL (the version-URL noindex) is for a workers.dev
 *  host, never this local server, so it is skipped. */
function headerRules(text) {
  const rules = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    if (!/^\s/u.test(line)) {
      const pattern = trimmed.startsWith('/') ? trimmed.split(/(\*|:[A-Za-z]\w*)/u).map(part => part === '*' ? '(?<splat>.*)'
        : part.startsWith(':') ? `(?<${part.slice(1)}>[^/]+)` : part.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)).join('') : null;
      rules.push({ re: pattern === null ? null : new RegExp(`^${pattern}$`, 'u'), ops: [] });
      continue;
    }
    const rule = rules.at(-1);
    if (rule === undefined) throw new Error(`preview-server: _headers has a header before any path: ${trimmed}`);
    if (trimmed.startsWith('!')) { rule.ops.push({ name: trimmed.slice(1).trim() }); continue; }
    const colon = trimmed.indexOf(':');
    if (colon <= 0) throw new Error(`preview-server: _headers line is not \`Name: value\`: ${trimmed}`);
    rule.ops.push({ name: trimmed.slice(0, colon).trim(), value: trimmed.slice(colon + 1).trim() });
  }
  return rules.filter(rule => rule.re !== null);
}
const headersFile = [join(outDir, '_headers'), join(root, 'public/_headers')].find(file => existsSync(file));
const rules = headersFile === undefined ? [] : headerRules(readFileSync(headersFile, 'utf8'));
/** Every `_headers` rule that matches the path, in order. */
function replayHeaders(pathname, res) {
  for (const rule of rules) {
    const match = rule.re.exec(pathname);
    if (match === null) continue;
    const groups = match.groups;
    for (const op of rule.ops) {
      if (op.value === undefined) { res.removeHeader(op.name); continue; }
      const value = op.value.replaceAll(/:([A-Za-z]\w*)/gu, (text, name) => groups?.[name] ?? text);
      const previous = res.getHeader(op.name);
      res.setHeader(op.name, previous === undefined ? value : `${String(previous)}, ${value}`);
    }
  }
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.txt': 'text/plain', '.map': 'application/json', '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.ktx2': 'image/ktx2', '.hdr': 'application/octet-stream' };
const type = file => TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
// Production also encodes binary scene/pack/mesh payloads, not just text.
const COMPRESSIBLE = /text|javascript|\/json|xml|svg|manifest|octet-stream|wasm|gltf|ktx2/u;
const LOCAL_ORIGIN = /^https?:\/\/(?:(?:[^:]+\.)?localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/u;
// The production edge brotli-compresses application/wasm (~836 KB for Rapier's 3.29 MB); answer the way production does
const RAPIER = join(outDir, 'assets/physics/rapier.wasm');
const rapierBr = existsSync(RAPIER) ? brotliCompressSync(readFileSync(RAPIER), { params: { [zlib.BROTLI_PARAM_QUALITY]: 11 } }) : null;
const encodedFiles = createEncodedFileCache();
// DL5 (11-04): a part for a client that refuses br but takes gzip (Safari over http, the Simulator's preview runs) is
// re-encoded as gzip, as near to production's br as http allows; decoded, Driftwood's parts moved 53.0 MB instead of
// 21.6 MB and the packs arm read 33 s slower than the Shardfile arm, whose loose files were gzipped
const brotliDecompressAsync = promisify(brotliDecompress), gzipAsync = promisify(gzipCallback);
const gzippedParts = createEncodedFileCache({ maxBytes: 512 * 1024 * 1024, maxFileBytes: 64 * 1024 * 1024,
  encode: async file => gzipAsync(await brotliDecompressAsync(await readFileAsync(file))) });

/** An explicitly refused encoding must not be selected through the wildcard. */
function encodingQuality(header, encoding) {
  let wildcard = 0;
  for (const entry of header.split(',')) {
    const [name, ...parameters] = entry.trim().toLowerCase().split(';');
    const value = parameters.map(part => part.trim()).find(part => part.startsWith('q='));
    const quality = value === undefined ? 1 : Number(value.slice(2));
    const weight = Number.isFinite(quality) && quality >= 0 && quality <= 1 ? quality : 0;
    if (name === encoding) return weight;
    if (name === '*') wildcard = weight;
  }
  return wildcard;
}

function varyEncoding(res) {
  const previous = res.getHeader('Vary');
  const fields = previous === undefined ? [] : String(previous).split(',').map(value => value.trim());
  if (!fields.some(field => field === '*' || field.toLowerCase() === 'accept-encoding')) fields.push('Accept-Encoding');
  res.setHeader('Vary', fields.join(', '));
}

async function streamEncoded(file, encoder, res) {
  try { await pipeline(createReadStream(file), encoder, res); }
  catch (error) { res.destroy(error instanceof Error ? error : new Error(String(error))); }
}

/** A gzipped part's whole body with its length (a HEAD: its headers alone); a part that will not decode is a 500, as the
 *  identity path's is, for a HEAD too (sp-x2's review: a HEAD left the encode's rejection unhandled). */
async function sendGzippedPart(gzipped, res, head) {
  let body;
  try { body = await gzipped; } catch { res.removeHeader('Content-Encoding'); res.statusCode = 500; res.end(); return; }
  if (res.destroyed) return;
  res.setHeader('Content-Length', String(body.length)); res.end(head ? undefined : body);
}
async function sendEncoded(encoded, res) {
  try {
    const bytes = await encoded;
    if (res.destroyed) return;
    // Preserve the existing chunked transfer and HEAD/header behavior.
    res.write(bytes); res.end();
  } catch (error) { res.destroy(error instanceof Error ? error : new Error(String(error))); }
}

/** a file in the build for a URL path, never outside it (`.html` rewrites as the preview server did) */
function lookup(pathname) {
  const candidates = pathname.endsWith('/') ? [`${pathname}index.html`] : [pathname, ...(extname(pathname) === '' ? [`${pathname}.html`] : [])];
  // PAGE-SIZE PZ4: a split build:game keeps content in dist-content/ beside the page, at the same paths
  for (const dir of [outDir, contentDir]) for (const candidate of candidates) {
    const file = resolve(dir, `.${candidate}`);
    if (file !== dir && !file.startsWith(dir + sep)) continue;
    try { const stat = statSync(file); if (stat.isFile()) return { file, stat }; } catch { /* not there */ }
  }
  return null;
}

// Meta FER15: WebKit reuses idle keep-alive connections longer than Node's 5 s default (parity/keep-alive.mjs)
const server = keepIdleConnections(createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { res.statusCode = 400; res.end(); return; }
  const worker = pathname === '/sw.js' || pathname.startsWith('/sw-core/');
  // Public files have identical bytes for every Origin. CacheStorage precache keys do not carry the module
  // request's Origin; reflecting it with Vary makes native cache routes miss an already installed entry offline.
  // Keep API and preflight reflection restricted to localhost, independently of public GET/HEAD responses.
  const origin = req.headers.origin;
  const publicRead = (req.method === 'GET' || req.method === 'HEAD') && !pathname.startsWith('/api/');
  if (worker || publicRead) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (origin !== undefined && LOCAL_ORIGIN.test(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
  replayHeaders(pathname, res);
  if (pathname === '/api/telemetry') { void receiveTelemetry(req, res); return; }
  // The proof records the body without browser routing, which would disable its native asset cache.
  if (acceptErrorReports && pathname === '/api/errors' && req.method === 'POST') {
    req.resume();
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; res.end(); return; }
  // DW12: the leave page between two game documents (no COOP, so the next one gets a new WebContent)
  if (pathname === LEAVE_PATH) {
    for (const [name, value] of Object.entries(LEAVE_HEADERS)) res.setHeader(name, value);
    res.removeHeader('Cross-Origin-Opener-Policy'); res.removeHeader('Cross-Origin-Embedder-Policy');
    res.end(req.method === 'HEAD' ? undefined : LEAVE_PAGE); return;
  }

  const acceptEncoding = req.headers['accept-encoding'] ?? '';
  // DL15: a spawn part is its q11 Brotli body (see below); a missing one is a 404, never the page's fallback.
  const part = /^\/assets\/spawn\/(?:parts|server)\/[a-f0-9]{16}\.pack\.br$/u.test(pathname);
  let found = lookup(pathname);
  // FM5b: a page with no retention file is a legacy page; production's asset host answers 404 (pages/wrangler.jsonc), never the page
  if (found === null && pathname === '/code-retention.json') { res.setHeader('Cache-Control', 'no-store'); res.statusCode = 404; res.end(); return; }
  if (found === null && part) { res.removeHeader('Content-Encoding'); res.statusCode = 404; res.end(); return; }
  if (found === null) {
    const accept = req.headers.accept;
    // the preview server's SPA fallback: index.html for a missing path a page or a fetch (`*/*`) asks for. A missing file
    // (an extension other than .html) a fetch asks for is a 404, as production's asset host answers (pages/wrangler.jsonc
    // not_found_handling none): meta QA-FEEDBACK-2026-11-22 row 10, a phone page's cooked `.t512-*.glb` stand-in a local
    // install lacks got the page's HTML with a 200, so the loader never retired it (WILDSHARD-GAME-89) and Sky Reach's
    // painted models failed ("Scene material overlay requires a mapped library model").
    const asset = extname(pathname) !== '' && extname(pathname) !== '.html';
    if (accept?.includes('text/html') === true || !asset && (accept === undefined || accept === '' || accept.includes('*/*'))) found = lookup('/index.html');
    if (found === null) { res.setHeader('Cache-Control', 'no-store'); res.statusCode = 404; res.end(); return; }
  }
  const { file, stat } = found, etag = `W/"${stat.size}-${stat.mtime.getTime()}"`;
  res.setHeader('Content-Type', type(file)); res.setHeader('Last-Modified', stat.mtime.toUTCString()); res.setHeader('ETag', etag);
  // Meta IPHONE13-DRIFTWOOD DW12: the game's document says COOP, as pages/worker.ts does; the SPA fallback's other paths don't
  // and no-store as pages/worker.ts's page answers: over HTTPS (serve-local --public) WebKit then keeps no back-forward copy
  if (type(file) === 'text/html' && isDocumentRoute(pathname)) { res.setHeader('Cross-Origin-Opener-Policy', DOCUMENT_OPENER); res.setHeader('Cache-Control', 'no-store'); }
  res.setHeader('Accept-Ranges', 'bytes');
  const compressible = COMPRESSIBLE.test(type(file)) && stat.size >= 1024;
  if (compressible) varyEncoding(res);
  if (req.headers['if-none-match'] === etag) { res.statusCode = 304; res.end(); return; }
  // Production (pages/worker.ts) sends a part as-is with Content-Encoding: br. A client that refuses br (http Safari)
  // gets the decoded body without that header, so local runs never see raw Brotli bytes.
  if (part) {
    varyEncoding(res);
    const accepted = encodingQuality(acceptEncoding, 'br') > 0;
    if (!accepted && encodingQuality(acceptEncoding, 'gzip') > 0) {
      const gzipped = gzippedParts.get(file, etag, stat.size, 'gzip');
      if (gzipped !== undefined) {
        res.setHeader('Content-Encoding', 'gzip');
        void sendGzippedPart(gzipped, res, req.method === 'HEAD');
        return;
      }
    }
    const encoded = readFileSync(file);
    let body = encoded;
    if (accepted) res.setHeader('Content-Encoding', 'br');
    else {
      res.removeHeader('Content-Encoding');
      try { body = brotliDecompressSync(encoded); } catch { res.statusCode = 500; res.end(); return; }
    }
    res.setHeader('Content-Length', String(body.length));
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  const range = /^bytes=(\d*)-(\d*)$/u.exec(req.headers.range ?? '');
  if (range !== null && (range[1] !== '' || range[2] !== '')) {
    const start = range[1] === '' ? Math.max(0, stat.size - Number(range[2])) : Number(range[1]);
    const end = range[1] === '' || range[2] === '' ? stat.size - 1 : Math.min(Number(range[2]), stat.size - 1);
    if (start > end || start >= stat.size) { res.statusCode = 416; res.setHeader('Content-Range', `bytes */${stat.size}`); res.end(); return; }
    res.statusCode = 206; res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`); res.setHeader('Content-Length', String(end - start + 1));
    if (req.method === 'HEAD') res.end(); else createReadStream(file, { start, end }).pipe(res);
    return;
  }
  const br = encodingQuality(acceptEncoding, 'br'), gzip = encodingQuality(acceptEncoding, 'gzip');
  if (compressible && (br > 0 || gzip > 0)) {
    const encoding = br >= gzip ? 'br' : 'gzip';
    res.setHeader('Content-Encoding', encoding);
    if (encoding === 'br' && file === RAPIER && rapierBr !== null) {
      res.setHeader('Content-Length', String(rapierBr.length));
      res.end(req.method === 'HEAD' ? undefined : rapierBr);
    } else if (req.method === 'HEAD') res.end();
    else {
      const identity = [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
      const encoded = encodedFiles.get(file, identity, stat.size, encoding);
      if (encoded !== undefined) {
        void sendEncoded(encoded, res);
        return;
      }
      const encoder = encoding === 'br' ? createBrotliCompress({ params: {
        [zlib.BROTLI_PARAM_QUALITY]: 3, [zlib.BROTLI_PARAM_SIZE_HINT]: stat.size,
      } }) : createGzip();
      void streamEncoded(file, encoder, res);
    }
    return;
  }
  res.setHeader('Content-Length', String(stat.size));
  if (req.method === 'HEAD') res.end(); else createReadStream(file).pipe(res);
}));
server.on('error', error => { console.error(`preview-server: ${error.message}`); process.exit(1); });
if (process.send !== undefined) {
  process.once('disconnect', () => { server.close(); process.exit(0); });
  process.once('error', () => { server.close(); process.exit(1); });
}
server.listen(port, host, () => {
  const address = server.address(), bound = typeof address === 'object' && address !== null ? address.port : port;
  console.log(`preview-server: local telemetry records ${telemetryDirectory}`);
  console.log(`  ➜  Local:   http://${host}:${bound}/`);
  if (process.send !== undefined) {
    if (!process.connected) { server.close(); process.exit(0); }
    process.send({ kind: 'preview-ready', pid: process.pid, port: bound });
  }
});
process.on('SIGTERM', () => { server.close(); process.exit(0); });
