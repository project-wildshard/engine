// MU13: a staging probe uploaded after the cut otherwise made native entry GET a missing build index.
// RETIRE-PACKS-BUCKET RP3 (D1): a placed slug cooks into wildshard-cooked, in the J545 layout the page reads it from
// (`cookedZones.ts`: `shards/<slug>/common/` and `shards/<slug>/<shardVersion>/cooks/<cookVersion>/<cookHash>/index.json`),
// with this checkout's recorded cook version; never the packs bucket's `index/<build>/` and `loose/`. Credentials:
// R2_ACCOUNT_ID, R2_COOKED_ACCESS_KEY_ID, R2_COOKED_SECRET_ACCESS_KEY. COOK_STORE_DIR cooks into a folder instead and reads
// readiness from it (a local proof); otherwise readiness is a GET on cooked.wildshard.io with staging's Origin.
import { agentFetch as fetch } from './agent-requests.mjs';
import {execFileSync} from 'node:child_process';
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {cookedIndexProblem, ensurePlacedHeads} from './page-release/placed-ready.mjs';
import {withCookCpu} from './cook-cpu.mjs';
import {availableParallelism} from 'node:os';

async function main() {
  if (process.argv[2] !== 'staging' || process.argv.length !== 3) throw new Error('usage: node --import ./src/scripts/bake-loader.mjs src/scripts/release-placed-ready.mjs staging');
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {encoding: 'utf8'}).trim();
  const build = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
  if (process.env.WS_BUILD_ID !== undefined && process.env.WS_BUILD_ID !== build) throw new Error('Placement readiness needs the exact release checkout');
  /** @type {typeof import('../server/host/dedicated/placementFile.ts')} */
  const placement = await import(pathToFileURL(join(root, 'src/server/host/dedicated/placementFile.ts')).href);
  /** @type {typeof import('../shared/game/grid/placementRows.ts')} */
  const {PLACEMENT_PUBLIC_KEY} = await import(pathToFileURL(join(root, 'src/shared/game/grid/placementRows.ts')).href);
  /** @type {typeof import('../shared/game/shardfile/cookedPackPaths.ts')} */
  const {COOKED_BUCKET, COOKED_ORIGIN, cookedIndexKey} = await import(pathToFileURL(join(root, 'src/shared/game/shardfile/cookedPackPaths.ts')).href);
  /** @type {typeof import('../cook/game/packStore.ts')} */
  const {folderStore, r2Store} = await import(pathToFileURL(join(root, 'src/cook/game/packStore.ts')).href);
  /** @type {typeof import('./cookVersion.ts')} */
  const {recordedCookVersion} = await import(pathToFileURL(join(root, 'src/scripts/cookVersion.ts')).href);
  /** @type {{grid: {cells: {instance: string, slug: string}[]}}} */
  const base = JSON.parse(readFileSync(join(root, 'test/pins/catalogue.json'), 'utf8'));
  const scratch = join(root, 'tmp/page-release/placed', build);
  const recipe = recordedCookVersion(root);
  const need = (/** @type {string} */ name) => { const value = process.env[name]; if (!value) throw new Error(`Missing ${name}; cook staging placements before aliasing`); return value; };
  const folder = process.env.COOK_STORE_DIR?.trim() || undefined;
  /** @type {import('../cook/game/packStore.ts').ImmutablePackStore | undefined} */
  let store;
  const storeOf = () => {
    store ??= folder !== undefined ? folderStore(resolve(folder)) : r2Store({endpoint: `https://${need('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
      bucket: COOKED_BUCKET, accessKeyId: need('R2_COOKED_ACCESS_KEY_ID'), secretAccessKey: need('R2_COOKED_SECRET_ACCESS_KEY')});
    return store;
  };
  /** @param {{slug: string, shardVersion?: string}} head */
  const refOf = head => {
    if (head.shardVersion === undefined) throw new Error(`Placed ${head.slug} has no shardVersion in the signed placement file: no page can enter it`);
    return {slug: head.slug.replace(/^_/u, ''), shardVersion: head.shardVersion, cookVersion: recipe.cookVersion, cookHash: recipe.cookHash};
  };
  /** @type {import('../cook/game/cookWorker.ts').CookWorker | undefined} */
  let worker;
  const published = new Set();
  const workerOf = async () => {
    if (worker !== undefined) return worker;
    /** @type {typeof import('../cook/game/cookWorker.ts')} */
    const {apiSource, createCookWorker} = await import(pathToFileURL(join(root, 'src/cook/game/cookWorker.ts')).href);
    /** @type {typeof import('../cook/game/cookRunJob.ts')} */
    const {DEFAULT_LIMITS} = await import(pathToFileURL(join(root, 'src/cook/game/cookRunJob.ts')).href);
    /** @type {typeof import('./renderer-revision.mjs')} */
    const {rendererRevision} = await import(pathToFileURL(join(root, 'src/scripts/renderer-revision.mjs')).href);
    /** @type {typeof import('./shardfile-validation-revision.mjs')} */
    const {shardfileValidationRevision} = await import(pathToFileURL(join(root, 'src/scripts/shardfile-validation-revision.mjs')).href);
    const cooked = storeOf();
    worker = createCookWorker({build, source: apiSource('https://api.wildshard.io', undefined, undefined, true), store: cooked, versioned: {...recipe, store: cooked},
      validator: shardfileValidationRevision(root), serverPacks: join(scratch, 'server'), scratch: join(scratch, 'jobs'), log: line => console.log(line),
      launcher: {root, wrap: [], execPath: process.execPath, loader: join(root, 'src/scripts/bake-loader.mjs'), script: join(root, 'src/scripts/cook-job.mjs'), renderer: rendererRevision(root), limits: DEFAULT_LIMITS}});
    return worker;
  };
  /** The index at `key`: from the folder store, or from the cooked origin with staging's Origin (CORS checked).
   *  @param {string} key @param {boolean} fresh  just published: ride out the edge's cached 404 @returns {Promise<unknown>} */
  const readIndex = async (key, fresh) => {
    if (folder !== undefined) {
      const bytes = await storeOf().get(key);
      return bytes === undefined ? undefined : JSON.parse(new TextDecoder().decode(bytes));
    }
    const url = `${COOKED_ORIGIN}${key}?ready=${Date.now()}`;
    let response;
    for (let attempt = 0; attempt < 6; attempt++) {
      response = await fetch(`${url}&attempt=${attempt}`, {headers: {Origin: 'https://staging.wildshard.io'}, cache: 'no-store', signal: AbortSignal.timeout(20_000)});
      if (response.status !== 404 || !fresh || attempt === 5) break;
      await response.body?.cancel();
      await delay(1000);
    }
    if (response === undefined) throw new Error('Placed index read did not run');
    if (response.status === 404) { await response.body?.cancel(); return undefined; }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Placed index answered ${response.status}`); }
    const cors = response.headers.get('access-control-allow-origin');
    if (cors !== '*' && cors !== 'https://staging.wildshard.io') { await response.body?.cancel(); throw new Error(`${key} has no CORS for staging`); }
    return response.json();
  };
  const result = await ensurePlacedHeads({base: base.grid.cells,
    read: async () => {
      const file = await placement.fetchPlacementFile('https://releases.wildshard.io/staging-placements.json', PLACEMENT_PUBLIC_KEY);
      if (file.channel !== 'staging') throw new Error('A non-staging placement file cannot qualify staging');
      return file;
    },
    ready: async head => {
      const ref = refOf(head), key = cookedIndexKey(ref), index = await readIndex(key, published.has(head.hash));
      if (index === undefined) return false;
      const problem = cookedIndexProblem(index, {...ref, hash: head.hash});
      if (problem !== null) throw new Error(`Placed ${head.slug} has an invalid cooked index at ${key}: ${problem}`);
      return true;
    },
    cook: async head => {
      refOf(head);
      // Meta WASM-HOST H19: the cook holds a CPU grant (cook-cpu.mjs), leaving a browser's cores beside it.
      const row = await withCookCpu(availableParallelism(), line => { console.log(line); }, async () => (await workerOf()).cook(head));
      if (!['cooked', 'present'].includes(row.state)) throw new Error(`Placed ${head.slug}: ${row.detail ?? row.state}`);
      // Bound public propagation retries after the publisher's index-last PUT.
      published.add(head.hash);
    },
  });
  mkdirSync(scratch, {recursive: true});
  writeFileSync(join(scratch, 'ready.json'), `${JSON.stringify({build, cookVersion: recipe.cookVersion, cookHash: recipe.cookHash, ...result}, null, 2)}\n`);
  console.log(`PASS staging placed readiness ${build}: ${result.heads.length} extra heads, ${result.cooked} cooked into ${folder ?? COOKED_BUCKET} (cook ${recipe.cookVersion}), serial ${result.serial}`);
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((/** @type {unknown} */ error) => {
    console.error(`Placed readiness refused: ${error instanceof Error ? error.message : 'unknown failure'}`);
    process.exitCode = 1;
  });
}
