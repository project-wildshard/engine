// Meta QA 11-26 row 92 (opus-ship2, 2026-11-28): a release whose cook hash moved needs every pinned zone's index at that hash
// before its staging page can build, but the staging cook only runs at go-live. v0.1.103's train held at local QA on "No cooked
// index for brasscap-mesa" (cook 1.21.0, 0525a4ee, same output as 9042bac8). This is the train's step before local QA: it reads
// each pin's index at this tree's cook from the cooked host, and cooks only the missing ones into `wildshard-cooked` with the cook
// worker (a same-output declaration carries the donor's cook after a proof cook). Without the cook credentials it refuses and
// names the command. Replaces the hand-run prefill scripts (PV25, PV26).
// CLI: node --env-file=~/.config/wildshard/cook.env --import ./src/scripts/bake-loader.mjs src/scripts/cook-prefill.mjs
//        [--check] [--scratch=<dir>] [--store=<dir>]
// --store cooks into a local folder store instead of `wildshard-cooked` (a proof run: no cook keys needed). Zones cook side by
// side on half this machine's cores, biggest first (meta FAST-ENGINE-RELEASE FER2c).
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readdirSync, rmSync, statSync} from 'node:fs';
import {availableParallelism, homedir, tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {admittedRevisions, COOKED_ORIGIN, cookedIndexKey, cookedShardPrefix} from '../shared/game/shardfile/cookedPackPaths.ts';
import {withCookCpu} from './cook-cpu.mjs';

/** @typedef {{slug: string, shardVersion: string, hash: string, uploadNumber?: number, bytes?: number}} Pin */
/** @typedef {{slug: string, hash: string, shardVersion?: string, uploadNumber?: number}} Head */
/** @typedef {{cookVersion: string, cookHash: string, sameOutputFrom?: string}} Recipe */

export const PREFILL_COMMAND = 'node --env-file=$HOME/.config/wildshard/cook.env --import ./src/scripts/bake-loader.mjs src/scripts/cook-prefill.mjs';

/** The index key each pin needs at `recipe`. @param {readonly Pin[]} pins @param {Recipe} recipe */
export function indexKeys(pins, recipe) {
  return pins.map(pin => ({pin, key: cookedIndexKey({slug: pin.slug, shardVersion: pin.shardVersion, cookVersion: recipe.cookVersion, cookHash: recipe.cookHash})}));
}

/** The pins whose index the cooked host does not hold, or holds with a verdict another validator made (QA 11-26 row 93: the page
 * refuses those). `read` answers a key's HTTP status and, for a 200, its verdict's revision.
 * @param {readonly Pin[]} pins @param {Recipe} recipe @param {(key: string) => Promise<{status: number, revision?: string, revisions?: string[]}>} read
 * @param {string} validator @returns {Promise<Pin[]>} */
export async function missingCooks(pins, recipe, read, validator) {
  const rows = await Promise.all(indexKeys(pins, recipe).map(async ({pin, key}) => {
    const {status, revision, revisions = revision === undefined ? [] : [revision]} = await read(key);
    if (status !== 200 && status !== 404) throw new Error(`${COOKED_ORIGIN}${key} answered ${status}`);
    return status === 404 || !revisions.includes(validator) ? pin : undefined;
  }));
  return rows.filter(pin => pin !== undefined);
}

/** Why the prefill cannot cook, or undefined. @param {readonly Pin[]} missing @param {Recipe} recipe @param {NodeJS.ProcessEnv} env */
export function prefillRefusal(missing, recipe, env) {
  if (missing.length === 0) return undefined;
  const absent = ['R2_ACCOUNT_ID', 'R2_COOKED_ACCESS_KEY_ID', 'R2_COOKED_SECRET_ACCESS_KEY'].filter(name => !env[name]);
  if (absent.length === 0) return undefined;
  return `${missing.length} zone(s) have no index at cook ${recipe.cookVersion} ${recipe.cookHash.slice(0, 12)} (${missing.map(pin => pin.slug).join(', ')}),`
    + ` and ${absent.join(', ')} ${absent.length === 1 ? 'is' : 'are'} unset: run ${PREFILL_COMMAND} from this tree`;
}

/** Meta FAST-ENGINE-RELEASE FER2b: the MacBook keeps its cook caches between prefills, so a cook bump that leaves the encoders
 * alone re-encodes nothing (Nalati 672 s cold, 9.2 s warm, byte-identical). Every key names what its output depends on: an encode
 * its encoder, settings and input bytes (`encodeCache.ts`), a spawn part its body's hash, checked by decoding (`spawnParts.ts`);
 * the part folder also names this Node's Brotli, whose bytes a newer one may change. A file no cook read in 14 days is pruned.
 * @param {string} [home] @param {string} [brotli] */
export function cookCaches(home = homedir(), brotli = process.versions.brotli ?? 'unknown') {
  const base = join(home, '.cache', 'wildshard', 'cook-cache');
  return {encodes: join(base, 'encodes'), parts: join(base, `parts-${brotli}`)};
}
export const COOK_CACHE_DAYS = 14;

/** Remove the files under `folder` untouched for `days` (a cache hit touches its file). @param {string} folder @param {number} now
 * @param {number} [days] @returns {number} files removed */
export function pruneCookCache(folder, now, days = COOK_CACHE_DAYS) {
  let removed = 0;
  /** @type {import('node:fs').Dirent[]} */ let rows = [];
  try { rows = readdirSync(folder, {recursive: true, withFileTypes: true}); } catch { return 0; }
  for (const row of rows) {
    if (!row.isFile()) continue;
    const file = join(row.parentPath, row.name);
    try { if (now - statSync(file).mtimeMs > days * 86_400_000) { rmSync(file, {force: true}); removed++; } } catch { /* gone already */ }
  }
  return removed;
}

/** The job environment for the kept caches, unless the caller named its own. @param {NodeJS.ProcessEnv} env
 * @param {{encodes: string, parts: string}} caches */
export const cacheEnv = (env, caches) => ({COOK_ENCODE_CACHE: env.COOK_ENCODE_CACHE || caches.encodes, COOK_PART_CACHE: env.COOK_PART_CACHE || caches.parts});

/** The cook keys that let the prefill read and write the cooked store directly. */
const R2_KEYS = ['R2_ACCOUNT_ID', 'R2_COOKED_ACCESS_KEY_ID', 'R2_COOKED_SECRET_ACCESS_KEY'];

/** FER2c (v0.1.108): an index's status and verdict revision, read from `direct` (the folder store, or R2 with the cook keys)
 *  when there is one, else from `cdn`. A CDN copy can be a year-cached index whose verdict a newer validator replaced.
 * @param {{get: (key: string) => Promise<Uint8Array | undefined>} | undefined} direct
 * @param {(key: string) => Promise<Uint8Array | undefined>} cdn */
export function indexReader(direct, cdn) {
  return async (/** @type {string} */ key) => {
    const body = direct === undefined ? await cdn(key) : await direct.get(key);
    if (body === undefined) return {status: 404};
    const index = /** @type {{verdict?: {revision?: string}, verdicts?: Record<string, {revision?: string}>}} */ (JSON.parse(new TextDecoder().decode(body)));
    // FER14: every validator the index admits by (its first row and every later one).
    return {status: 200, revisions: admittedRevisions(index), ...(typeof index.verdict?.revision === 'string' ? {revision: index.verdict.revision} : {})};
  };
}

/** FER2c: the prefill's slot pool, half this machine's cores (grill Q6: "use half the cores on the macbook not all"). */
export const poolSlots = (parallelism = availableParallelism()) => Math.max(1, Math.floor(parallelism / 2));

/** FER2c: with no index, a pin's estimate is its bytes at this rate. The 11-30 cold prefill cooked every pin under
 * 50 MB in 5.5 to 29.8 s, so a pin under 60 MB estimates under 30 s and takes one slot; a bigger one asks for the most,
 * and the biggest starts first (with no estimate at all, pine-hollow started last of the big five). */
export const PIN_BYTES_PER_SECOND = 2_000_000;

/** FER2c: each pin's last cook seconds, from its newest index at any cook of its shard version. A pin with no index
 * (never cooked, or a fresh store) is estimated from its bytes.
 * @param {{list: (prefix: string) => Promise<readonly {key: string, modified: number}[]>, get: (key: string) => Promise<Uint8Array | undefined>}} store
 * @param {readonly Pin[]} pins @returns {Promise<Map<string, number>>} */
export async function lastSeconds(store, pins) {
  const found = new Map();
  await Promise.all(pins.map(async pin => {
    try {
      const rows = (await store.list(`${cookedShardPrefix(pin)}cooks/`)).filter(row => row.key.endsWith('/index.json')).sort((a, b) => b.modified - a.modified);
      const body = rows[0] === undefined ? undefined : await store.get(rows[0].key);
      const seconds = body === undefined ? undefined : JSON.parse(new TextDecoder().decode(body))?.seconds;
      if (typeof seconds === 'number' && Number.isFinite(seconds)) found.set(pin.slug, seconds);
    } catch { /* no index read: the bytes estimate below, or none */ }
    if (!found.has(pin.slug) && typeof pin.bytes === 'number' && pin.bytes > 0) found.set(pin.slug, pin.bytes / PIN_BYTES_PER_SECOND);
  }));
  return found;
}

/** PV29's share (cook-worker.mjs PRUNE_BEFORE_SHARE): past it, the store is swept before a cook starts. */
export const SWEEP_BEFORE_SHARE = 0.85;
const ROOM = /^Over the pack budget: \d+ \+ \d+ /u;

/** Meta odd jobs F17 (11-30): v0.1.105's prefill refused Pine Hollow, `Over the pack budget: 3772621676 + 301903412 out of
 * 4000000000`, with 968 MB of retired cooks held; nothing on this path swept, and a refusal for room is final for the worker.
 * The store is swept (forced) before the cook when it is past SWEEP_BEFORE_SHARE of the budget, and once more after it when a
 * head was refused for room, which then cooks again alone. A head bigger than the whole store is not tried again.
 * @template {{hash: string, state: string, detail?: string}} Row
 * @param {{used: () => Promise<number>, sweep: () => Promise<void>, recook: (only?: ReadonlySet<string>) => Promise<readonly Row[]>,
 *   budget: number, log: (line: string) => void}} options @returns {Promise<Row[]>} */
export async function cookWithRoom({used, sweep, recook, budget, log}) {
  const before = await used();
  if (before > budget * SWEEP_BEFORE_SHARE) {
    log(`cook prefill: the cooked store holds ${before} of ${budget} B before the cook`);
    await sweep();
  }
  const rows = await recook();
  const full = rows.filter(row => row.state === 'failed' && ROOM.test(row.detail ?? ''));
  if (full.length === 0) return [...rows];
  log(`cook prefill: ${full.length} head(s) refused for room; sweeping and cooking them again`);
  await sweep();
  const again = await recook(new Set(full.map(row => row.hash)));
  return [...rows.filter(row => !full.includes(row)), ...again];
}

/** v0.1.106 held here on `No live, staging or preview head is the pin for mossgate`: a placed zone's flip (production-placements.yml)
 * moves every stage past its engine pin (pin upload 27, 0.1.23; every head upload 29, 0.1.25), and the prefill cooked only pins
 * some stage still headed. The API keeps every upload by hash, so a pin no stage heads is cooked from the pin itself.
 * Each stage's heads that are a missing pin, with the pins no stage heads (`orphans`) added to the last stage.
 * @param {readonly Pin[]} missing @param {readonly (readonly Head[])[]} heads @returns {{copies: Head[][], orphans: Head[]}} */
export function prefillHeads(missing, heads) {
  const copies = heads.map(rows => rows.filter(head => missing.some(pin => pin.slug === head.slug && pin.hash === head.hash && pin.shardVersion === head.shardVersion)));
  const orphans = missing.filter(pin => !copies.flat().some(head => head.slug === pin.slug && head.hash === pin.hash))
    .map(pin => ({slug: pin.slug, hash: pin.hash, shardVersion: pin.shardVersion, ...(pin.uploadNumber === undefined ? {} : {uploadNumber: pin.uploadNumber})}));
  const last = copies.length - 1;
  return {copies: copies.map((rows, at) => at === last ? [...rows, ...orphans] : rows), orphans};
}

/** v0.1.119 held at production go-live (FR-A17): the open-plots re-seed left two production heads (open-plot-desert-ruin
 * 1f5b42894c06, open-plot-thin-ice dcf56eddafd4) that no pin names, so this prefill never carried them to the new cook hash,
 * and the box's own carry proof refused. The production heads no pin names are prefilled beside the pins, so a release's
 * production packs exist before its tag, never only at go-live.
 * @param {readonly Pin[]} pins @param {readonly Head[]} live @returns {Pin[]} */
export function productionOnlyHeads(pins, live) {
  /** @type {Pin[]} */ const rows = [];
  for (const head of live) {
    if (head.shardVersion === undefined || pins.some(pin => pin.slug === head.slug && pin.hash === head.hash)) continue;
    if (rows.some(row => row.slug === head.slug && row.hash === head.hash)) continue;
    rows.push({slug: head.slug, hash: head.hash, shardVersion: head.shardVersion, ...(head.uploadNumber === undefined ? {} : {uploadNumber: head.uploadNumber})});
  }
  return rows;
}

/** @param {string} root @param {{check?: boolean, scratch?: string, store?: string, log?: (line: string) => void, env?: NodeJS.ProcessEnv}} [options] */
export async function cookPrefill(root, {check = false, scratch, store: folder, log = console.log, env = process.env} = {}) {
  const mod = (/** @type {string} */ path) => import(pathToFileURL(resolve(root, path)).href);
  const tracked = (/** @type {string} */ path) => JSON.parse(execFileSync('git', ['show', `HEAD:${path}`], {cwd: root, encoding: 'utf8'}));
  const {api, shards: pins} = /** @type {{api: string, shards: Pin[]}} */ (tracked('test/pins/shardfiles.json'));
  const recipe = /** @type {Recipe} */ (tracked('src/cook/game/cook-version.json'));
  const {agentFetch} = await mod('src/scripts/agent-requests.mjs');
  const {shardfileValidationRevision} = await mod('src/scripts/shardfile-validation-revision.mjs');
  const validator = /** @type {string} */ (shardfileValidationRevision(root));
  const {folderStore, r2Store} = await mod('src/cook/game/packStore.ts');
  const local = folder === undefined ? undefined : folderStore(resolve(folder));
  // FER2c (v0.1.108): with the cook keys, the prefill reads each index from R2 itself, the store the worker writes, never
  // through cooked.wildshard.io, whose cache can hold an index a newer validator has since replaced.
  const r2 = local === undefined && R2_KEYS.every(name => env[name]) ? r2Store({endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    bucket: 'wildshard-cooked', accessKeyId: env.R2_COOKED_ACCESS_KEY_ID, secretAccessKey: env.R2_COOKED_SECRET_ACCESS_KEY}) : undefined;
  const read = indexReader(local ?? r2, async key => {
    const response = await agentFetch(`${COOKED_ORIGIN}${key}`, {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000)});
    if (response.status === 404) { await response.body?.cancel(); return undefined; }
    if (response.status !== 200) { await response.body?.cancel(); throw new Error(`${COOKED_ORIGIN}${key} answered ${response.status}`); }
    return new Uint8Array(await response.arrayBuffer());
  });
  const {apiSource} = await mod('src/cook/game/cookWorker.ts');
  const upstream = apiSource(api, agentFetch, undefined, true);
  const production = productionOnlyHeads(pins, await upstream.heads('live'));
  const shards = [...pins, ...production];
  let missing = await missingCooks(shards, recipe, read, validator);
  const at = `cook ${recipe.cookVersion} ${recipe.cookHash.slice(0, 12)}, validator ${validator.slice(0, 12)}`;
  if (production.length > 0) log(`cook prefill: ${production.length} production head(s) no pin names join the pins: ${production.map(head => `${head.slug} ${head.hash.slice(0, 12)}`).join(', ')}`);
  log(`cook prefill: ${shards.length - missing.length} of ${shards.length} pinned zones have an index at ${at}`);
  if (missing.length === 0) return {cooked: []};
  if (check) throw new Error(`${missing.length} zone(s) have no index at ${at}: ${missing.map(pin => pin.slug).join(', ')}`);
  const refusal = local === undefined ? prefillRefusal(missing, recipe, env) : undefined;
  if (refusal !== undefined) throw new Error(refusal);
  // FER2g: a cook-ahead run already cooking this cook hash makes exactly these indexes; wait for it, then read them again.
  // Any other holder cooks another hash, and this cooks beside it.
  const {cookLockPath, prefillWait} = await mod('src/scripts/cook-ahead.mjs');
  const {running, takeLock} = await mod('src/scripts/release-lock.mjs');
  const lockFile = cookLockPath(env), parent = Number(env.WS_COOK_LOCK_PID) || undefined;
  if (local === undefined && prefillWait(running(lockFile), recipe.cookHash, parent) === 'wait') {
    log(`cook prefill: cook-ahead is cooking ${recipe.cookHash.slice(0, 12)}; waiting for it`);
    while (prefillWait(running(lockFile), recipe.cookHash, parent) === 'wait') await new Promise(done => { setTimeout(done, 15_000); });
    missing = await missingCooks(shards, recipe, read, validator);
    log(`cook prefill: after cook-ahead, ${shards.length - missing.length} of ${shards.length} pinned zones have an index at ${at}`);
    if (missing.length === 0) return {cooked: []};
  }
  if (local === undefined) {
    const taken = takeLock({file: lockFile, pid: process.pid, tag: recipe.cookHash, lane: env.WS_LANE_NAME || 'cook-prefill', ...(parent === undefined ? {} : {parent})});
    if (!taken.ok) log(`cook prefill: ${taken.holder.lane} holds cook.lock for cook ${taken.holder.tag.slice(0, 12)}; cooking beside it`);
  }
  const {cookHash} = await mod('src/scripts/cookHash.ts');
  if (cookHash(root).cookHash !== recipe.cookHash) throw new Error('This tree\'s cook inputs do not match its cook-version.json; prefill from a clean clone');
  const {createCookWorker, PACK_BUDGET_BYTES, uncookedLiveRefusal} = await mod('src/cook/game/cookWorker.ts');
  const {DEFAULT_LIMITS} = await mod('src/cook/game/cookRunJob.ts');
  const {rendererRevision} = await mod('src/scripts/renderer-revision.mjs');
  const build = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
  const stages = ['live', 'staging', 'preview'];
  /** @type {{slug: string, hash: string, shardVersion?: string}[][]} */
  const heads = await Promise.all(stages.map(stage => upstream.heads(stage)));
  const {copies, orphans} = prefillHeads(missing, heads);
  for (const pin of orphans) log(`cook prefill: no stage heads ${pin.slug}'s pin ${pin.hash.slice(0, 12)} (${pin.shardVersion}); cooking it from its upload`);
  const store = local ?? r2 ?? r2Store({endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, bucket: 'wildshard-cooked',
    accessKeyId: env.R2_COOKED_ACCESS_KEY_ID, secretAccessKey: env.R2_COOKED_SECRET_ACCESS_KEY});
  // FER16: a replaced index's URL is purged from cooked.wildshard.io (the token from cook.env, else cf-cook-purge.env).
  const purge = local === undefined ? (await mod('src/cook/game/indexPurge.ts')).indexPurge({env, log}) : undefined;
  const {pruneCookedStore} = await mod('src/scripts/cook-retention.ts');
  const sweep = async () => {
    const plan = await pruneCookedStore(store, agentFetch, [], {now: Date.now(), dryRun: false, force: true, heads: [...heads.flat(), ...orphans]});
    log(`cook prefill: swept the cooked store: ${plan.indexes.length} indexes and ${plan.objects.length} objects, ${plan.bytes} B`);
  };
  const used = async () => (await store.list('shards/')).reduce((sum, /** @type {{bytes: number}} */ row) => sum + row.bytes, 0);
  const work = scratch === undefined ? mkdtempSync(join(tmpdir(), 'cook-prefill-')) : resolve(scratch);
  // FER2b: the jobs read and write the MacBook's kept caches (runJob grants them), not the scratch the train deletes.
  const kept = cacheEnv(env, cookCaches());
  for (const folder of Object.values(kept)) { mkdirSync(folder, {recursive: true}); const gone = pruneCookCache(folder, Date.now()); if (gone > 0) log(`cook prefill: pruned ${gone} cache files untouched for ${COOK_CACHE_DAYS} days from ${folder}`); }
  Object.assign(process.env, kept);
  try {
    // Meta WASM-HOST H19: the cook holds a CPU grant (cook-cpu.mjs), so it can't starve release QA's browsers.
    return await withCookCpu(poolSlots(), log, async slots => {
      const seconds = await lastSeconds(store, missing);
      log(`cook prefill: cooking ${missing.map(pin => pin.slug).join(', ')} at ${at}${recipe.sameOutputFrom === undefined ? '' : ` (same output as ${recipe.sameOutputFrom.slice(0, 12)})`}, on ${slots} slots`);
      /** One worker per pass (a fresh one forgets the last pass's refusals); `only` limits a pass to those heads. */
      const recook = (/** @type {ReadonlySet<string> | undefined} */ only) => createCookWorker({
        build, store, source: {...upstream, heads: async (/** @type {string} */ stage) => (copies[stages.indexOf(stage)] ?? []).filter(head => only === undefined || only.has(head.hash))},
        scratch: join(work, 'jobs'), serverPacks: join(work, 'server'), log,
        cook: recipe.cookHash, validator,
        versioned: {cookVersion: recipe.cookVersion, cookHash: recipe.cookHash, store, ...(purge === undefined ? {} : {purge}),
          ...(recipe.sameOutputFrom === undefined ? {} : {sameOutputFrom: recipe.sameOutputFrom})},
        pool: {slots, estimate: (/** @type {{slug: string}} */ head) => seconds.get(head.slug)},
        launcher: {root, renderer: rendererRevision(root), execPath: process.execPath, loader: resolve(root, 'src/scripts/bake-loader.mjs'),
          script: resolve(root, 'src/scripts/cook-job.mjs'), wrap: [], limits: {...DEFAULT_LIMITS, cpuSlots: 4}},
      }).recook(stages);
      const proof = await cookWithRoom({used, sweep, recook, budget: PACK_BUDGET_BYTES, log});
      const failed = uncookedLiveRefusal(build, proof);
      if (failed) throw new Error(failed);
      const still = await missingCooks(shards, recipe, read, validator);
      if (still.length > 0) throw new Error(`After the cook, ${still.length} zone(s) still have no index at ${at}: ${still.map(pin => pin.slug).join(', ')}`);
      log(`cook prefill: ${shards.length} of ${shards.length} pinned zones have an index at ${at}`);
      return {cooked: missing.map(pin => pin.slug)};
    });
  } finally {
    if (scratch === undefined) rmSync(work, {recursive: true, force: true});
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const {values} = parseArgs({options: {check: {type: 'boolean'}, scratch: {type: 'string'}, store: {type: 'string'}}});
  await cookPrefill(process.cwd(), {check: values.check === true, ...(values.scratch === undefined ? {} : {scratch: values.scratch}),
    ...(values.store === undefined ? {} : {store: values.store})});
}
