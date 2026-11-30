// Meta RETIRE-PACKS-BUCKET RP4 (J555): a page enters a slug the API placed after its build, with its hero, from a folder laid
// out like `wildshard-cooked`, on a headless WebKit phone (402x874, sound off). The page is a zoneless build whose zone table
// and one-cell catalogue name only <baked>; <placed> is in neither, so the page knows it only from the signed placement file,
// cards it from the API's catalogue entry and reads its content and hero from the zone's cooked index (`placedCells.ts`
// `cookContent`, `cookedZones.ts`). The local bucket serves the cooked folder, the placement file and the one catalogue entry.
//
//   node --import ./src/scripts/bake-loader.mjs src/scripts/placed-cooked-entry.mjs --cooked <dir> [--baked driftwood-isle]
//     [--placed mossgate] [--out tmp/placed-cooked-entry] [--port 4541] [--bucket-port 4542] [--page <an earlier --out>]
//
// <dir> holds both zones' indexes at this tree's cook (`ring-cook.mjs --versioned --ring2 --only <baked>,<placed>` writes
// `<out>/cooked`). <placed> is an author upload with no custom runtime, as the API places: a placed slug is admitted as a shard
// file folder, which refuses one (`clientSource.ts`), so a first-party zone such as Pine Hollow cannot stand in for it. The placement file is signed with the API's placement key (`~/.config/wildshard/placement-signing-key.pem`,
// or WS_PLACEMENT_KEY), the only key a page believes. Writes <out>/result.json and exits 1 unless the page carded <placed> with
// a hero of three images the bucket serves, entered it, and read its zone store from the bucket and nothing from a packs host.
import {execFileSync, spawn} from 'node:child_process';
import {createPrivateKey, createPublicKey, sign, verify} from 'node:crypto';
import {cpSync, createReadStream, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {homedir} from 'node:os';
import {join, resolve, sep} from 'node:path';
import {parseArgs} from 'node:util';
import {webkit} from './browser-playwright.mjs';
import {enterZone, oneCellCatalogue} from './zone-entry.mjs';
import {grantLoopback} from './loopback-grant.mjs';
import {bootObservation} from './parity/boot-smoke.mjs';

const {cookedZoneCommon} = await import('../shared/game/shardfile/cookedPackPaths.ts');
const {recordedCookVersion} = await import('./cookVersion.ts');
const {objectHeaders} = await import('../cook/game/cookWorker.ts');
const {PLACEMENT_PUBLIC_KEY} = await import('../shared/game/grid/placementRows.ts');

const {values} = parseArgs({options: {cooked: {type: 'string'}, baked: {type: 'string', default: 'driftwood-isle'}, placed: {type: 'string', default: 'mossgate'},
  out: {type: 'string', default: 'tmp/placed-cooked-entry'}, port: {type: 'string', default: '4541'}, 'bucket-port': {type: 'string', default: '4542'}, page: {type: 'string'}}});
if (values.cooked === undefined) throw new Error('placed-cooked-entry: --cooked <dir> names a folder laid out like wildshard-cooked');
const root = process.cwd(), out = resolve(values.out), cooked = realpathSync(resolve(values.cooked)), baked = values.baked, placed = values.placed;
const pagePort = Number(values.port), bucketPort = Number(values['bucket-port']), bucketOrigin = `http://127.0.0.1:${String(bucketPort)}/`;
const pageOrigin = `http://127.0.0.1:${String(pagePort)}`;
const keyFile = process.env.WS_PLACEMENT_KEY ?? join(homedir(), '.config/wildshard/placement-signing-key.pem');
rmSync(out, {recursive: true, force: true}); mkdirSync(out, {recursive: true});

/** Each zone's one index at this tree's cook. @param {string} slug */
function indexOf(slug) {
  const record = recordedCookVersion(root);
  const keys = execFileSync('find', [join(cooked, 'shards', slug), '-name', 'index.json'], {encoding: 'utf8'}).trim().split('\n')
    .map(file => file.slice(cooked.length + 1)).filter(key => key.includes(`/cooks/${record.cookVersion}/${record.cookHash}/`));
  if (keys.length !== 1) throw new Error(`placed-cooked-entry: want one ${slug} index at this tree's cook, found ${String(keys.length)}`);
  const key = keys[0] ?? '';
  return {key, index: /** @type {{shardVersion: string, hash: string, cookVersion: string, cookHash: string}} */ (JSON.parse(readFileSync(join(cooked, key), 'utf8')))};
}
const bakedZone = indexOf(baked), placedZone = indexOf(placed);
/** the name the API's catalogue entry gives it: `mossgate` → `Mossgate` */
const placedName = placed.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

// The placement file the API would sign: the build's cell, and <placed> beside it with its raw upload and version.
const body = JSON.stringify({kind: 'placement', channel: 'staging', serial: 1, cells: [{instance: baked, slug: baked, cell: [0, 0]},
  {instance: placed, slug: placed, cell: [1, 0], hash: placedZone.index.hash, shardVersion: placedZone.index.shardVersion}]});
const signature = sign(null, Buffer.from(body), createPrivateKey(readFileSync(keyFile))).toString('hex');
if (!verify(null, Buffer.from(body), createPublicKey({key: Buffer.from(PLACEMENT_PUBLIC_KEY, 'hex'), format: 'der', type: 'spki'}), Buffer.from(signature, 'hex'))) {
  throw new Error(`placed-cooked-entry: ${keyFile} is not the API's placement key, so no page would believe the file`);
}
const placementFile = JSON.stringify({body, signature});
const placementsAt = `${bucketOrigin}staging-placements.json`;

// The build's catalogue: <baked>'s one cell, and no row of <placed> anywhere, so the page has no card, spawn row or cell for it;
// a stand-in page that never ships, so its file name lets the grid strip budget report rather than refuse (gridStripOverRoom).
const bare = (/** @type {string} */ name) => name.replace(/^_/u, '');
/** @type {{shards: {slug: string}[], placements?: {slug: string}[]}} */
const pins = JSON.parse(readFileSync('test/pins/catalogue.json', 'utf8'));
const catalogue = {...pins, ...oneCellCatalogue(pins, baked)};
const unplaced = {...catalogue, shards: catalogue.shards.filter(row => bare(row.slug) !== placed),
  placements: (catalogue.placements ?? []).filter(row => bare(row.slug) !== placed)};
writeFileSync(join(out, '.ring-catalogue.json'), JSON.stringify(unplaced));

/** Every bucket GET: the key and its bytes. @type {{key: string, bytes: number}[]} */
const reads = [];
const bucket = createServer((request, response) => {
  const headers = {'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin', 'access-control-allow-headers': '*'};
  if (request.method === 'OPTIONS') { response.writeHead(204, headers).end(); return; }
  const key = decodeURIComponent(new URL(request.url ?? '/', bucketOrigin).pathname.slice(1));
  if (key === 'staging-placements.json') { response.writeHead(200, {...headers, 'content-type': 'application/json', 'cache-control': 'no-store'}).end(placementFile); return; }
  // the API's catalogue entry for <placed> (SA46); the API's other routes are not this proof's
  if (key.startsWith('api/')) {
    if (key === `api/catalogue/shards/${placed}`) response.writeHead(200, {...headers, 'content-type': 'application/json'}).end(JSON.stringify({slug: placed, name: placedName}));
    else response.writeHead(404, headers).end();
    return;
  }
  const file = join(cooked, key);
  let size = -1;
  if (file.startsWith(`${cooked}${sep}`)) try { size = statSync(file).size; } catch { /* a 404 */ }
  if (request.method === 'GET') reads.push({key, bytes: Math.max(size, 0)});
  if (size < 0) { response.writeHead(404, headers).end(); return; }
  const object = objectHeaders(key);
  response.writeHead(200, {...headers, 'content-type': object.type, 'cache-control': object.cache, 'content-length': String(size),
    ...(object.encoding === undefined ? {} : {'content-encoding': object.encoding})});
  if (request.method === 'HEAD') response.end(); else createReadStream(file).pipe(response);
});
await new Promise(done => { bucket.listen(bucketPort, '127.0.0.1', () => { done(null); }); });

let page;
try {
  if (values.page === undefined) {
    const table = {version: 1, from: {channel: 'staging', serial: 1, engineBuild: execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim()},
      cookVersion: bakedZone.index.cookVersion, cookHash: bakedZone.index.cookHash, origin: bucketOrigin,
      zones: [{slug: baked, shardVersion: bakedZone.index.shardVersion, index: bakedZone.key}]};
    writeFileSync(join(out, 'zone-table.json'), JSON.stringify(table));
    rmSync(join(root, 'dist-content'), {recursive: true, force: true});
    const child = spawn('pnpm', ['build:game'], {stdio: 'inherit', env: {...process.env, WS_ZONE_TABLE: join(out, 'zone-table.json'),
      WILDSHARD_CATALOGUE: join(out, '.ring-catalogue.json'), WS_BUILD_ID: 'placedcooked', WS_CHANNEL: 'preview', VITE_API_ORIGIN: bucketOrigin.slice(0, -1)}});
    const code = await new Promise(done => { child.once('exit', done); });
    if (code !== 0) throw new Error(`placed-cooked-entry: page build exited ${String(code)}`);
    cpSync(join(root, 'dist'), join(out, 'dist'), {recursive: true});
    cpSync(join(root, 'dist-content'), join(out, 'dist-content'), {recursive: true});
  } else for (const name of ['dist', 'dist-content']) cpSync(join(resolve(values.page), name), join(out, name), {recursive: true});
  // the build writes a title row for every pinned zone; a release page lists the zones its table names, and one built before
  // <placed> was uploaded has no row of it, so only <baked>'s row stays and the page knows <placed> from the placement file alone
  const html = join(out, 'dist', 'index.html'), ROWS = /(<script type="application\/json" id="ws-title-rows">)([^<]*)(<\/script>)/u;
  const document = readFileSync(html, 'utf8'), rows = ROWS.exec(document)?.[2];
  if (rows === undefined) throw new Error('placed-cooked-entry: the page bakes no title rows');
  const kept = JSON.parse(rows.replaceAll(String.raw`<`, '<')).filter((/** @type {{slug: string}} */ row) => bare(row.slug) === baked);
  writeFileSync(html, document.replace(ROWS, (_, open, _rows, close) => `${String(open)}${JSON.stringify(kept).replaceAll('<', String.raw`<`)}${String(close)}`));
  page = spawn(process.execPath, ['src/scripts/preview-server.mjs', '--port', String(pagePort), '--outDir', join(out, 'dist')], {stdio: ['ignore', 'pipe', 'inherit']});
  const served = page;
  await new Promise((done, fail) => {
    served.stdout.on('data', chunk => { if (String(chunk).includes(`:${String(pagePort)}/`)) done(null); });
    served.once('exit', code => { fail(new Error(`preview server exited ${String(code)}`)); });
  });
} catch (error) {
  page?.kill('SIGTERM');
  bucket.close();
  throw error;
}

/** @type {string[]} */ const problems = [];
/** @type {Record<string, unknown>} */ let result = {};
const browser = await webkit.launch();
try {
  const context = await browser.newContext({viewport: {width: 402, height: 874}, deviceScaleFactor: 3, hasTouch: true});
  await grantLoopback(context, pageOrigin);
  await context.addInitScript(`globalThis.__WS_PLACEMENTS__ = ${JSON.stringify(placementsAt)};`);
  /** @type {string[]} */ const packsHost = [];
  /** @type {string[]} */ const failed = [];
  /** @type {string[]} */ const logs = [];
  context.on('request', request => { if (/packs\.wildshard\.io/u.test(request.url())) packsHost.push(request.url()); });
  context.on('response', answer => { if (answer.status() >= 400) failed.push(`${String(answer.status())} ${answer.url()}`); });
  const tab = await context.newPage();
  tab.on('console', message => { if (message.text().startsWith('[grid]')) logs.push(message.text()); });
  // the player's way in: a Zone Select tap for <placed> in the tab, then a bare `/`
  await enterZone(tab, {zone: placed, base: pageOrigin, flags: 'mute=1&nolock=1&skipintro=1&agent=placed-cooked-entry', waitUntil: 'commit'});
  let seen = null;
  for (const deadline = Date.now() + 240_000; ; await tab.waitForTimeout(350)) {
    seen = await tab.evaluate(bootObservation).catch(() => null);
    if (seen?.fatal.length) throw new Error(`${seen.fatal.join(' | ')}; failed: ${failed.slice(-8).join(', ') || 'none'}; ${logs.join(' / ')}`);
    const inside = /** @type {{grid?: {inside?: string}}} */ (seen ?? {}).grid?.inside;
    if (seen?.ready && (bare(seen.shard) === placed || inside === placed)) break;
    if (seen?.revealing) await tab.locator('.ws-grid-reveal').dispatchEvent('pointerdown', undefined, {timeout: 2000}).catch(() => undefined);
    if (Date.now() >= deadline) throw new Error(`no gameplay in ${placed}: ${seen?.appState ?? 'no world'} in ${seen?.shard ?? 'none'}; ${logs.join(' / ')}; failed: ${failed.slice(-8).join(', ') || 'none'}`);
  }
  // HG4: the carded row wears the hero its cooked index maps, and each of its three images answers from the bucket
  const hero = await tab.evaluate(async slug => {
    const rows = /** @type {{slug: string, status?: string, card?: Record<string, string>}[] | undefined} */ (Reflect.get(globalThis, Symbol.for('game.titleManifests')));
    const row = rows?.find(item => item.slug === slug);
    if (row?.card === undefined) return {status: row?.status ?? 'no row', images: []};
    const images = await Promise.all(['thumb', 'portrait', 'landscape'].map(async name => {
      const url = String(row.card?.[name]), answer = await fetch(url);
      return {name, url, status: answer.status, bytes: (await answer.arrayBuffer()).byteLength};
    }));
    return {status: row.status ?? 'live', images};
  }, placed);
  const store = cookedZoneCommon(placed), fromStore = reads.filter(row => row.key.startsWith(store));
  result = {baked, placed, cell: [1, 0], shardVersion: placedZone.index.shardVersion, index: placedZone.key, entered: {shard: seen?.shard, grid: /** @type {{grid?: unknown}} */ (seen ?? {}).grid},
    hero, storeReads: fromStore.length, storeBytes: fromStore.reduce((sum, row) => sum + row.bytes, 0), placedIndexRead: reads.some(row => row.key === placedZone.key),
    packsHost, logs};
  if (!logs.some(line => line.includes(`carded from the catalogue ${placed}`))) problems.push(`the page did not card ${placed} from the placement file: ${logs.join(' / ') || 'no grid log'}`);
  if (!reads.some(row => row.key === placedZone.key)) problems.push(`the page never read ${placedZone.key}`);
  if (fromStore.length === 0) problems.push(`the page read nothing from ${store}`);
  if (hero.status === 'hidden' || hero.images.length !== 3) problems.push(`${placed} has no hero (${hero.status})`);
  for (const image of hero.images) {
    if (image.status !== 200 || image.bytes === 0 || !image.url.startsWith(`${bucketOrigin}shards/${placed}/`)) problems.push(`hero ${image.name} ${image.url} answered ${String(image.status)}, ${String(image.bytes)} B`);
  }
  if (packsHost.length > 0) problems.push(`the page asked the packs host: ${packsHost.slice(0, 3).join(', ')}`);
  await tab.screenshot({path: join(out, 'entered.png')});
  await context.close();
} finally {
  await browser.close();
  page.kill('SIGTERM');
  await new Promise(done => { bucket.close(() => { done(null); }); });
}
writeFileSync(join(out, 'result.json'), JSON.stringify({...result, problems}, null, 2));
console.log(JSON.stringify({...result, logs: undefined}, null, 2));
if (problems.length > 0) { console.error(`placed-cooked-entry: ${problems.join('; ')}`); process.exitCode = 1; }
else console.log(`placed-cooked-entry: entered ${placed} at (1,0), placed after the build, with its hero, from the cooked folder alone`);
