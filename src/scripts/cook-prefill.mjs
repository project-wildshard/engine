// Meta QA 11-26 row 92 (opus-ship2, 2026-11-28): a release whose cook hash moved needs every pinned zone's index at that hash
// before its staging page can build, but the staging cook only runs at go-live. v0.1.103's train held at local QA on "No cooked
// index for brasscap-mesa" (cook 1.21.0, 0525a4ee, same output as 9042bac8). This is the train's step before local QA: it reads
// each pin's index at this tree's cook from the cooked host, and cooks only the missing ones into `wildshard-cooked` with the cook
// worker (a same-output declaration carries the donor's cook after a proof cook). Without the cook credentials it refuses and
// names the command. Replaces the hand-run prefill scripts (PV25, PV26).
// CLI: node --env-file=~/.config/wildshard/cook.env --import ./src/scripts/bake-loader.mjs src/scripts/cook-prefill.mjs
//        [--check] [--scratch=<dir>]
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {COOKED_ORIGIN, cookedIndexKey} from '../shared/game/shardfile/cookedPackPaths.ts';

/** @typedef {{slug: string, shardVersion: string, hash: string, uploadNumber?: number}} Pin */
/** @typedef {{slug: string, hash: string, shardVersion?: string, uploadNumber?: number}} Head */
/** @typedef {{cookVersion: string, cookHash: string, sameOutputFrom?: string}} Recipe */

export const PREFILL_COMMAND = 'node --env-file=$HOME/.config/wildshard/cook.env --import ./src/scripts/bake-loader.mjs src/scripts/cook-prefill.mjs';

/** The index key each pin needs at `recipe`. @param {readonly Pin[]} pins @param {Recipe} recipe */
export function indexKeys(pins, recipe) {
  return pins.map(pin => ({pin, key: cookedIndexKey({slug: pin.slug, shardVersion: pin.shardVersion, cookVersion: recipe.cookVersion, cookHash: recipe.cookHash})}));
}

/** The pins whose index the cooked host does not hold, or holds with a verdict another validator made (QA 11-26 row 93: the page
 * refuses those). `read` answers a key's HTTP status and, for a 200, its verdict's revision.
 * @param {readonly Pin[]} pins @param {Recipe} recipe @param {(key: string) => Promise<{status: number, revision?: string}>} read
 * @param {string} validator @returns {Promise<Pin[]>} */
export async function missingCooks(pins, recipe, read, validator) {
  const rows = await Promise.all(indexKeys(pins, recipe).map(async ({pin, key}) => {
    const {status, revision} = await read(key);
    if (status !== 200 && status !== 404) throw new Error(`${COOKED_ORIGIN}${key} answered ${status}`);
    return status === 404 || revision !== validator ? pin : undefined;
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

/** @param {string} root @param {{check?: boolean, scratch?: string, log?: (line: string) => void, env?: NodeJS.ProcessEnv}} [options] */
export async function cookPrefill(root, {check = false, scratch, log = console.log, env = process.env} = {}) {
  const mod = (/** @type {string} */ path) => import(pathToFileURL(resolve(root, path)).href);
  const tracked = (/** @type {string} */ path) => JSON.parse(execFileSync('git', ['show', `HEAD:${path}`], {cwd: root, encoding: 'utf8'}));
  const {api, shards} = /** @type {{api: string, shards: Pin[]}} */ (tracked('test/pins/shardfiles.json'));
  const recipe = /** @type {Recipe} */ (tracked('src/cook/game/cook-version.json'));
  const {agentFetch} = await mod('src/scripts/agent-requests.mjs');
  const {shardfileValidationRevision} = await mod('src/scripts/shardfile-validation-revision.mjs');
  const validator = /** @type {string} */ (shardfileValidationRevision(root));
  const read = async (/** @type {string} */ key) => {
    const response = await agentFetch(`${COOKED_ORIGIN}${key}`, {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000)});
    if (response.status !== 200) { await response.body?.cancel(); return {status: response.status}; }
    const index = /** @type {{verdict?: {revision?: string}}} */ (await response.json());
    return {status: 200, ...(typeof index.verdict?.revision === 'string' ? {revision: index.verdict.revision} : {})};
  };
  const missing = await missingCooks(shards, recipe, read, validator);
  const at = `cook ${recipe.cookVersion} ${recipe.cookHash.slice(0, 12)}, validator ${validator.slice(0, 12)}`;
  log(`cook prefill: ${shards.length - missing.length} of ${shards.length} pinned zones have an index at ${at}`);
  if (missing.length === 0) return {cooked: []};
  if (check) throw new Error(`${missing.length} zone(s) have no index at ${at}: ${missing.map(pin => pin.slug).join(', ')}`);
  const refusal = prefillRefusal(missing, recipe, env);
  if (refusal !== undefined) throw new Error(refusal);
  const {cookHash} = await mod('src/scripts/cookHash.ts');
  if (cookHash(root).cookHash !== recipe.cookHash) throw new Error('This tree\'s cook inputs do not match its cook-version.json; prefill from a clean clone');
  const {apiSource, createCookWorker, DEFAULT_LIMITS, PACK_BUDGET_BYTES, uncookedLiveRefusal} = await mod('src/cook/game/cookWorker.ts');
  const {r2Store} = await mod('src/cook/game/packStore.ts');
  const {rendererRevision} = await mod('src/scripts/renderer-revision.mjs');
  const build = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
  const upstream = apiSource(api, agentFetch, undefined, true);
  const stages = ['live', 'staging', 'preview'];
  /** @type {{slug: string, hash: string, shardVersion?: string}[][]} */
  const heads = await Promise.all(stages.map(stage => upstream.heads(stage)));
  const {copies, orphans} = prefillHeads(missing, heads);
  for (const pin of orphans) log(`cook prefill: no stage heads ${pin.slug}'s pin ${pin.hash.slice(0, 12)} (${pin.shardVersion}); cooking it from its upload`);
  const store = r2Store({endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, bucket: 'wildshard-cooked',
    accessKeyId: env.R2_COOKED_ACCESS_KEY_ID, secretAccessKey: env.R2_COOKED_SECRET_ACCESS_KEY});
  const {pruneCookedStore} = await mod('src/scripts/cook-retention.ts');
  const sweep = async () => {
    const plan = await pruneCookedStore(store, agentFetch, [], {now: Date.now(), dryRun: false, force: true, heads: [...heads.flat(), ...orphans]});
    log(`cook prefill: swept the cooked store: ${plan.indexes.length} indexes and ${plan.objects.length} objects, ${plan.bytes} B`);
  };
  const used = async () => (await store.list('shards/')).reduce((sum, /** @type {{bytes: number}} */ row) => sum + row.bytes, 0);
  const work = scratch === undefined ? mkdtempSync(join(tmpdir(), 'cook-prefill-')) : resolve(scratch);
  try {
    log(`cook prefill: cooking ${missing.map(pin => pin.slug).join(', ')} at ${at}${recipe.sameOutputFrom === undefined ? '' : ` (same output as ${recipe.sameOutputFrom.slice(0, 12)})`}`);
    /** One worker per pass (a fresh one forgets the last pass's refusals); `only` limits a pass to those heads. */
    const recook = (/** @type {ReadonlySet<string> | undefined} */ only) => createCookWorker({
      build, store, source: {...upstream, heads: async (/** @type {string} */ stage) => (copies[stages.indexOf(stage)] ?? []).filter(head => only === undefined || only.has(head.hash))},
      scratch: join(work, 'jobs'), serverPacks: join(work, 'server'), log,
      cook: recipe.cookHash, validator,
      versioned: {cookVersion: recipe.cookVersion, cookHash: recipe.cookHash, store, ...(recipe.sameOutputFrom === undefined ? {} : {sameOutputFrom: recipe.sameOutputFrom})},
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
  } finally {
    if (scratch === undefined) rmSync(work, {recursive: true, force: true});
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const {values} = parseArgs({options: {check: {type: 'boolean'}, scratch: {type: 'string'}}});
  await cookPrefill(process.cwd(), {check: values.check === true, ...(values.scratch === undefined ? {} : {scratch: values.scratch})});
}
