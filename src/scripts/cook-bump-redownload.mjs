// Meta CACHE-FRIENDLY-COOK-BUCKET CK7, CK9 (J545). Jake's 11-28 Pine Hollow return visit downloaded 92.4 MB after a cook bump
// that changed 0.92 MB. This boots a zone twice on a headless WebKit phone (402x874, sound off) across a cook bump with unchanged
// content and counts what the second boot fetched from the cooked bucket: with zone stores (CK2) and a cache-first worker (CK7),
// only the new index.
//
//   node --import ./src/scripts/bake-loader.mjs src/scripts/cook-bump-redownload.mjs --cooked <dir> [--slug pine-hollow]
//     [--out tmp/cook-bump-redownload] [--port 4531] [--bucket-port 4532] [--pages <an earlier --out>]
//
// <dir> is a folder laid out like `wildshard-cooked` holding the zone's index at this tree's cook (`ring-cook.mjs --versioned`
// writes one). The bump is a second index at the next patch version naming the same objects: what a cook bump publishes when
// the bytes hold still (CK3 proves the keys do). Each cook gets its own zoneless page build (`pnpm build:game` with a one-zone
// zone table and catalogue). Boot A cold, boot A warm (the first visit only installs the worker), then boot B. Writes
// <out>/measures.json for `budgets/cli.mjs check` (key `cook-bump-redownload/<slug>`, bytes) and exits 1 when boot B fetched
// any zone-store file.
import {execFileSync, spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, createReadStream, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join, resolve, sep} from 'node:path';
import {parseArgs} from 'node:util';
import {webkit} from './browser-playwright.mjs';
import {oneCellCatalogue, zoneHome} from './zone-entry.mjs';
import {grantLoopback} from './loopback-grant.mjs';
import {bootObservation} from './parity/boot-smoke.mjs';

const {cookedIndexKey, cookedZoneCommon} = await import('../shared/game/shardfile/cookedPackPaths.ts');
const {recordedCookVersion} = await import('./cookVersion.ts');
const {objectHeaders} = await import('../cook/game/cookWorker.ts');
const {publishCooked} = await import('../cook/game/publishCooked.ts');
const {folderStore} = await import('../cook/game/packStore.ts');

const {values} = parseArgs({options: {cooked: {type: 'string'}, slug: {type: 'string', default: 'pine-hollow'},
  out: {type: 'string', default: 'tmp/cook-bump-redownload'}, port: {type: 'string', default: '4531'}, 'bucket-port': {type: 'string', default: '4532'}, pages: {type: 'string'}}});
if (values.cooked === undefined) throw new Error('cook-bump-redownload: --cooked <dir> names the cooked folder');
const root = process.cwd(), out = resolve(values.out), slug = values.slug, cooked = realpathSync(resolve(values.cooked));
const pagePort = Number(values.port), bucketPort = Number(values['bucket-port']), bucketOrigin = `http://127.0.0.1:${String(bucketPort)}/`;
rmSync(out, {recursive: true, force: true}); mkdirSync(out, {recursive: true});

// The zone's index at this tree's cook, and the bump: the same bytes cooked again under the next patch version.
const record = recordedCookVersion(root);
const indexes = execFileSync('find', [join(cooked, 'shards', slug), '-name', 'index.json'], {encoding: 'utf8'}).trim().split('\n')
  .map(file => file.slice(cooked.length + 1)).filter(key => key.includes(`/cooks/${record.cookVersion}/${record.cookHash}/`));
if (indexes.length !== 1) throw new Error(`cook-bump-redownload: want one ${slug} index at cook ${record.cookVersion}, found ${String(indexes.length)}`);
const keyA = indexes[0] ?? '', indexA = JSON.parse(readFileSync(join(cooked, keyA), 'utf8'));
const [major, minor, patch] = record.cookVersion.split('.').map(Number);
const refB = {slug, shardVersion: indexA.shardVersion, cookVersion: `${String(major)}.${String(minor)}.${String((patch ?? 0) + 1)}`,
  cookHash: createHash('sha256').update(`bump:${record.cookHash}`).digest('hex')};
// The bump republishes cook A's files through the real publish path at the new ref, so a layout that puts the cook version
// back into a file's key writes new keys here and the bumped boot fetches them (CK9 goes red).
/** @type {{path: string, file: string, mount: boolean}[]} */
const files = Object.entries(/** @type {Record<string, string>} */ (indexA.objects))
  .map(([path, key]) => ({path, file: key, mount: Object.hasOwn(indexA.mounts ?? {}, `/${path}`)}));
const {keys: _keys, objects: _objects, mounts: _mounts, members, outputDigest, ...base} = indexA;
// the bump's address is fixed by the cook record, and a publish keeps an index already there with the same output digest
// (writeVersionedCook), so each run starts the bump fresh
rmSync(join(cooked, cookedIndexKey(refB)), {force: true});
const indexB = await publishCooked({store: folderStore(cooked), headers: objectHeaders,
  parallel: async (items, job) => { for (const item of items) await job(item); }}, refB, base, outputDigest, cooked, files, members);
const keyB = cookedIndexKey(refB);
const moved = indexB.keys.filter((/** @type {string} */ key) => !indexA.keys.includes(key)).length;
console.log(`[cook-bump] bumped to ${refB.cookVersion}: ${String(indexB.keys.length)} keys, ${String(moved)} not in cook A`);

// One page build per cook: a one-zone catalogue and a zone table naming that cook's index at the local bucket.
const catalogue = JSON.parse(readFileSync('test/pins/catalogue.json', 'utf8'));
const bare = (/** @type {string} */ name) => name.replace(/^_/u, '');
// a one-cell world of the zone (zone-entry.mjs CP10), baked in, so the page boots the zone with no tap and reads no neighbour;
// a stand-in page that never ships, so its file name lets the grid strip budget report rather than refuse (gridStripOverRoom)
// every zone stays in the catalogue, as `alone` keeps it: the build writes each pinned zone's spawn rows from its own files
const oneZone = oneCellCatalogue(catalogue, slug);
// the budgets key a zone's numbers by its pinned upload (`<slug>@<upload>`)
const upload = catalogue.shards.find((/** @type {{slug: string, uploadNumber: number}} */ row) => bare(row.slug) === slug)?.uploadNumber ?? indexA.shardVersion;
writeFileSync(join(out, '.ring-catalogue.json'), JSON.stringify(oneZone));
/** Every bucket GET of this phase: the key, its bytes and who asked. @type {{key: string, bytes: number, dest?: string, from?: string}[]} */
let reads = [];
const bucket = createServer((request, response) => {
  const headers = {'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin', 'access-control-allow-headers': '*'};
  if (request.method === 'OPTIONS') { response.writeHead(204, headers).end(); return; }
  const key = decodeURIComponent(new URL(request.url ?? '/', bucketOrigin).pathname.slice(1)), file = join(cooked, key);
  let size = -1;
  if (file.startsWith(`${cooked}${sep}`)) try { size = statSync(file).size; } catch { /* a 404 */ }
  if (request.method === 'GET') reads.push({key, bytes: Math.max(size, 0), dest: String(request.headers['sec-fetch-dest'] ?? ''), from: String(request.headers.referer ?? '')});
  if (size < 0) { response.writeHead(404, headers).end(); return; }
  const object = objectHeaders(key);
  response.writeHead(200, {...headers, 'content-type': object.type, 'cache-control': object.cache, 'content-length': String(size),
    ...(object.encoding === undefined ? {} : {'content-encoding': object.encoding})});
  if (request.method === 'HEAD') response.end(); else createReadStream(file).pipe(response);
});
await new Promise(done => { bucket.listen(bucketPort, '127.0.0.1', () => { done(null); }); });

// The build reads the zone from the table's origin (the road bake), so the bucket answers while it runs.
/** @param {string} name @param {{cookVersion: string, cookHash: string}} cook @param {string} index */
async function build(name, cook, index) {
  const table = {version: 1, from: {channel: 'staging', serial: 1, engineBuild: execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim()}, cookVersion: cook.cookVersion,
    cookHash: cook.cookHash, origin: bucketOrigin, zones: [{slug, shardVersion: indexA.shardVersion, index}]};
  writeFileSync(join(out, `zone-table-${name}.json`), JSON.stringify(table));
  // a split left by an earlier build is joined into the worker's list (zoneless.mjs checkZoneless), so each build starts without one
  rmSync(join(root, 'dist-content'), {recursive: true, force: true});
  const child = spawn('pnpm', ['build:game'], {stdio: 'inherit', env: {...process.env, WS_ZONE_TABLE: join(out, `zone-table-${name}.json`),
    WILDSHARD_CATALOGUE: join(out, '.ring-catalogue.json'), WS_BUILD_ID: `cookbump${name}`, WS_CHANNEL: 'preview'}});
  const code = await new Promise(done => { child.once('exit', done); });
  if (code !== 0) throw new Error(`cook-bump-redownload: page build ${name} exited ${String(code)}`);
  cpSync(join(root, 'dist'), join(out, `dist-${name}`), {recursive: true});
  // the preview server serves `<dist>-content` beside the page (splitOutput.mjs)
  cpSync(join(root, 'dist-content'), join(out, `dist-${name}-content`), {recursive: true});
}
try {
  // `--pages <dir>` reuses an earlier run's two page builds: they depend only on the two index keys, which the cook record fixes
  if (values.pages === undefined) {
    await build('a', record, keyA);
    await build('b', refB, keyB);
  } else for (const name of ['dist-a', 'dist-a-content', 'dist-b', 'dist-b-content']) cpSync(join(resolve(values.pages), name), join(out, name), {recursive: true});
} catch (error) {
  bucket.close();
  throw error;
}

/** @param {string} dist */
const servePage = async dist => {
  const child = spawn(process.execPath, ['src/scripts/preview-server.mjs', '--port', String(pagePort), '--outDir', dist], {stdio: ['ignore', 'pipe', 'inherit']});
  await new Promise((done, fail) => {
    child.stdout.on('data', chunk => { if (String(chunk).includes(`:${String(pagePort)}/`)) done(null); });
    child.once('exit', code => { fail(new Error(`preview server exited ${String(code)}`)); });
  });
  return child;
};

const pageOrigin = `http://127.0.0.1:${String(pagePort)}`, store = cookedZoneCommon(slug);
/** @type {Record<string, {reads: number, bytes: number, storeReads: number, storeBytes: number, indexReads: number, indexBytes: number}>} */
const phases = {};
let page = await servePage(join(out, 'dist-a'));
const browser = await webkit.launch();
try {
  const context = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 3, hasTouch: true});
  await grantLoopback(context, pageOrigin);
  const tab = await context.newPage();
  /** @param {string} name */
  const enter = async name => {
    reads = [];
    await tab.goto(zoneHome(pageOrigin, 'mute=1&nolock=1&skipintro=1&agent=cook-bump-redownload'), {waitUntil: 'commit'});
    for (const deadline = Date.now() + 180_000; ; await tab.waitForTimeout(350)) {
      const seen = await tab.evaluate(bootObservation).catch(() => null);
      if (seen?.fatal.length) throw new Error(`${name}: ${seen.fatal.join(' | ')}`);
      // on the grid the session's shard stays the road; the cell the player stands in names the zone
      const inside = /** @type {{grid?: {inside?: string}}} */ (seen ?? {}).grid?.inside;
      if (seen?.ready && (seen.shard.replace(/^_/u, '') === slug || inside === slug)) break;
      // the reveal may go between the read and the tap; the next pass looks again
      if (seen?.revealing) await tab.locator('.ws-grid-reveal').dispatchEvent('pointerdown', undefined, {timeout: 2000}).catch(() => undefined);
      if (Date.now() >= deadline) throw new Error(`${name}: no gameplay in ${slug}: ${seen?.appState ?? 'no world'}`);
    }
    const inStore = reads.filter(row => row.key.startsWith(store));
    phases[name] = {reads: reads.length, bytes: reads.reduce((sum, row) => sum + row.bytes, 0), storeReads: inStore.length,
      storeBytes: inStore.reduce((sum, row) => sum + row.bytes, 0), indexReads: reads.filter(row => row.key.endsWith('/index.json')).length,
      indexBytes: reads.filter(row => row.key.endsWith('/index.json')).reduce((sum, row) => sum + row.bytes, 0)};
    console.log(`[cook-bump] ${name}: ${JSON.stringify(phases[name])}`);
    writeFileSync(join(out, `reads-${name}.json`), JSON.stringify(reads, null, 2));
  };
  await enter('cold');
  await tab.evaluate(async () => { await navigator.serviceWorker.ready; });
  await enter('warm');
  // The cook bump: a rebuilt page naming the new index, on the same origin, so the same worker and cache.
  page.kill('SIGTERM');
  page = await servePage(join(out, 'dist-b'));
  // The page restores a home's built geometry from IndexedDB while the geometry code holds still (homeBuildCache.ts), which
  // would let the bumped boot skip the bucket whatever its keys. A release usually moves that code, so the bumped boot starts
  // without it: what it still has is the worker's cooked cache, the thing this bench measures.
  await tab.goto(`${pageOrigin}/version.json`, {waitUntil: 'commit'});
  await tab.evaluate(() => new Promise(done => {
    const request = indexedDB.deleteDatabase('ws-built-home-v1');
    request.onsuccess = request.onerror = request.onblocked = () => { done(null); };
  }));
  await enter('bumped');
  await context.close();
} finally {
  await browser.close();
  page.kill('SIGTERM');
  await new Promise(done => { bucket.close(() => { done(null); }); });
}

const bumped = phases['bumped'];
if (bumped === undefined) throw new Error('cook-bump-redownload: no bumped boot');
writeFileSync(join(out, 'measures.json'), JSON.stringify({measures: {[`cook-bump-redownload/${slug}`]: {value: bumped.bytes,
  contentKey: `${slug}@${String(upload)}`, detail: {index: bumped.indexBytes, 'zone store': bumped.storeBytes}}}}, null, 2));
console.log(`cook-bump-redownload: the bumped boot fetched ${String(bumped.bytes)} B in ${String(bumped.reads)} reads, ${String(bumped.storeReads)} from the zone store`);
if (bumped.storeReads > 0) { console.error('cook-bump-redownload: the bumped boot fetched zone-store files the worker held'); process.exitCode = 1; }
