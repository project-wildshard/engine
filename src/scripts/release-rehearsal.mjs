#!/usr/bin/env node
// Meta FAST-ENGINE-RELEASE FER17 (Jake, 11-30: "fix the release process to be stable, lean clean and fast"). v0.1.108 held
// five times on tooling whose every unit test passed: repo-kit refused its notes twice, the prefill read stale CDN indexes,
// cook-ahead re-judged the indexes mid-release, and a rerun reused a cut older than the fix. None of them ran the chain together
// on one candidate. A rehearsal does, locally, publishing nothing, with the candidate's own code at each step:
//   fixes     the candidate carries every release fix (a `RELEASE-FIX <sha> <stage>: <why>` receipt)
//   notes     repo-kit's `--prepare --dry-run` at the candidate, exactly as the train's prepare runs it (notes rule, cut rule),
//             and every bullet through engine's changelog push guard, which a dry run never reaches (FER23, v0.1.112)
//   prefill   the candidate's `cook-prefill.mjs --check`, read-only against R2 (cook.env)
//   scripts   every script the train runs past local QA starts at the candidate (`SCRIPT_CHECKS`, FER14)
//   page      the shardfile validator the candidate's page build stamps (`shardfileValidationRevision`, app-build-pipeline)
//   zones     the candidate's `zone-table.mjs own` and `check --validator-from` that page, against the indexes the check will
//             read: each the prefill would re-judge, re-judged in memory by the candidate's own `writeVersionedCook`; then
//             each staging's box cook would re-judge, by staging's signed build's own code and validator (FER20)
// Its verdict is a receipt, `REHEARSAL PASS <sha>` or `REHEARSAL FAIL <sha> <step>: <why>`; the release timer and the train cut
// only a sha with a PASS (ALLOW_UNREHEARSED=1, J381), and a rerun refuses a cut older than a fix for the stage it held at.
//   node --import ./src/scripts/bake-loader.mjs src/scripts/release-rehearsal.mjs <sha> [--checkout <clone>] [--notes <file>] [--receipt]
// --checkout is a clone of engine with its own .git (cook-ahead passes its clone); without it the rehearsal keeps one in
// tmp/rehearsal/clone. The clone's HEAD moves: main for repo-kit's dry prepare, then the candidate.
import {spawn} from 'node:child_process';
import {appendFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {noteProblem} from './changelog.mjs';
import {pidLock} from './.kit/pid-lock.mjs';
import {agentFetch} from './agent-requests.mjs';
import {nextTag, timerNotes} from './release-timer.mjs';

export const LANE = 'release-rehearsal';
export const COOKED = 'https://cooked.wildshard.io/';
export const STAGING_PAGE = 'https://staging.wildshard.io';
export const STAGING_RELEASE = 'https://releases.wildshard.io/staging.json';
export const receiptsPath = (env = process.env) => env.WS_RECEIPTS_LOG ?? join(homedir(), '.cache/wildshard/lane-receipts.log');

/** Every release fix the receipts name. @param {string} log @returns {{sha: string, stage: string, why: string}[]} */
export function parseFixes(log) {
  return [...log.matchAll(/ RELEASE-FIX ([0-9a-f]{7,40}) ([^:\n]+): ([^\n]*)/gu)].map(([, sha = '', stage = '', why = '']) => ({sha, stage: stage.trim(), why}));
}

/** The fixes a cut lacks, of one stage or every stage. @param {{sha: string, stage: string}[]} fixes
 * @param {(sha: string) => boolean} carries @param {string} [stage] */
export const missingFixes = (fixes, carries, stage) => fixes.filter(fix => (stage === undefined || fix.stage === stage) && !carries(fix.sha));

/** The newest rehearsal verdict for a sha. @param {string} log @param {string} sha
 * @returns {{pass: boolean, why: string} | undefined} */
export function rehearsalVerdict(log, sha) {
  const rows = [...log.matchAll(/ REHEARSAL (PASS|FAIL) ([0-9a-f]{40})\b([^\n]*)/gu)].filter(row => row[2] === sha);
  const last = rows.at(-1);
  return last === undefined ? undefined : {pass: last[1] === 'PASS', why: (last[3] ?? '').replace(/^[:\s]+/u, '')};
}

/** Meta FAST-ENGINE-RELEASE FER28: the verdict as it stands now. A pass counts only while its sha carries every release
 * fix logged so far: after 4f843a29e1's RELEASE-FIX the timer would still have cut 88ee1b8545 on a pass from before it.
 * `carries(fix, sha)` is git ancestry, read at decision time; without it the verdict is the receipt's.
 * @param {string} log @param {string} sha @param {(fix: string, sha: string) => boolean} [carries]
 * @returns {{pass: boolean, why: string} | undefined} */
export function standingVerdict(log, sha, carries) {
  const verdict = rehearsalVerdict(log, sha);
  if (verdict?.pass !== true || carries === undefined) return verdict;
  const lacking = missingFixes(parseFixes(log), fix => carries(fix, sha));
  return lacking.length === 0 ? verdict
    : {pass: false, why: `its pass predates the release fix it lacks (${lacking.map(fix => `${fix.sha.slice(0, 10)} ${fix.stage}: ${fix.why}`).join('; ')})`};
}

/** The stage a tag's newest HOLD names (`HOLD vX.Y.Z train. <stage>: …`). @param {string} log @param {string} tag */
export function heldStage(log, tag) {
  const escaped = tag.replaceAll('.', String.raw`\.`);
  return [...log.matchAll(new RegExp(` HOLD ${escaped} train\\. ([^:\\n]+):`, 'gu'))].at(-1)?.[1]?.trim();
}

/** v0.1.108's fifth hold: a rerun reused cut 51958dbd3a after 14f72d0ad fixed the stage it held at, and held there again.
 * @param {string} log @param {string} tag @param {(sha: string) => boolean} carries @returns {string | undefined} */
export function rerunRefusal(log, tag, carries) {
  const stage = heldStage(log, tag);
  if (stage === undefined) return undefined;
  const lacking = missingFixes(parseFixes(log), carries, stage);
  if (lacking.length === 0) return undefined;
  return `${tag} held at ${stage}, and its cut predates the fix for it (${lacking.map(fix => `${fix.sha.slice(0, 10)}: ${fix.why}`).join('; ')}); `
    + 'a rerun would hold there again. Cut the next version from a green main that carries it (meta FAST-ENGINE-RELEASE FER17)';
}

/** The cut gate: a first cut takes only a green main with a passing rehearsal. Of `shas` (eligible, newest first), the
 * rehearsed ones (FER28: whose pass carries every release fix), or a refusal naming the newest's verdict.
 * @param {readonly string[]} shas @param {string} log @param {(fix: string, sha: string) => boolean} [carries]
 * @returns {{shas: string[], refusal?: string}} */
export function rehearsedCuts(shas, log, carries) {
  const passed = shas.filter(sha => standingVerdict(log, sha, carries)?.pass === true);
  const newest = shas[0];
  if (passed.length > 0 || newest === undefined) return {shas: passed};
  const verdict = standingVerdict(log, newest, carries);
  return {shas: [], refusal: `no eligible green main has a passing rehearsal; the newest, ${newest.slice(0, 10)}, ${verdict === undefined ? 'has none' : `failed it: ${verdict.why}`}`
    + ` (meta FAST-ENGINE-RELEASE FER17). Cook-ahead rehearses each green main; by hand: node --import ./src/scripts/bake-loader.mjs`
    + ` src/scripts/release-rehearsal.mjs ${newest} --receipt; ALLOW_UNREHEARSED=1 cuts without one (J381)`};
}

/** What the candidate's `cook-prefill.mjs --check` said: the zones it would cook, or why it could not tell.
 * @param {number | null} status @param {string} output @returns {{slugs: string[]} | {why: string}} */
export function prefillAnswer(status, output) {
  if (status === 0) return {slugs: []};
  const named = /(\d+) zone\(s\) have no index at [^:\n]+: ([^\n]+)/u.exec(output);
  if (named !== null) return {slugs: (named[2] ?? '').split(',').map(slug => slug.trim()).filter(Boolean)};
  return {why: output.trim().split('\n').filter(Boolean).at(-1) ?? `exit ${status}`};
}

/**
 * The indexes the prefill would leave: each zone it would cook keeps its index re-judged by the candidate (`rejudge`), or,
 * with no index yet, cooks fresh at the candidate's validator and leaves the check (the candidate's worker writes that verdict).
 * @param {{zones: {slug: string, index: string}[]}} table @param {readonly string[]} slugs
 * @param {(key: string) => Promise<unknown>} readIndex @param {(indexes: unknown[]) => Promise<unknown[]>} rejudge
 * @returns {Promise<{overlay: Map<string, unknown>, fresh: string[]}>}
 */
export async function prefillLeaves(table, slugs, readIndex, rejudge) {
  const rows = table.zones.filter(row => slugs.includes(row.slug));
  const read = await Promise.all(rows.map(async row => ({row, index: await readIndex(row.index)})));
  const held = read.filter(row => row.index !== undefined), fresh = read.filter(row => row.index === undefined).map(row => row.row.slug);
  const judged = held.length === 0 ? [] : await rejudge(held.map(row => row.index));
  return {overlay: new Map(held.map((row, at) => [row.row.index, judged[at]])), fresh};
}

/**
 * The indexes the staging check reads. FER20 (v0.1.110, 06:07 to 06:14 UTC 12-01): the rehearsal said 27 of 27, and staging
 * refused 20. The train's staging step restarts the box cook on staging's signed build (then v0.1.108's 5ea7da71), which
 * re-judges every index its own validator does not admit, with its own code: that build replaced each index whole and dropped
 * the candidate's row. So after the prefill (`prefillLeaves`), staging's cook re-judges (`stagingRejudge`, run at staging's
 * build with its validator; it leaves an index it admits as it is), and only then does the check read them.
 * @param {{zones: {slug: string, index: string}[]}} table @param {readonly string[]} slugs
 * @param {(key: string) => Promise<unknown>} readIndex @param {(indexes: unknown[]) => Promise<unknown[]>} prefillRejudge
 * The check then waits (`--wait-admission`) while the box cook on the candidate's build re-judges what it does not admit, so
 * `after` is staging's cook, then the candidate's; each leaves an index it admits as it is.
 * @param {readonly ((indexes: unknown[]) => Promise<unknown[]>)[]} after
 * @returns {Promise<{overlay: Map<string, unknown>, fresh: string[], changed: number[]}>}
 */
export async function indexesAtCheck(table, slugs, readIndex, prefillRejudge, after) {
  const {overlay, fresh} = await prefillLeaves(table, slugs, readIndex, prefillRejudge);
  if (after.length === 0) return {overlay, fresh, changed: []};
  const rows = table.zones.filter(row => !fresh.includes(row.slug));
  const held = (await Promise.all(rows.map(async row => ({row, index: overlay.has(row.index) ? overlay.get(row.index) : await readIndex(row.index)}))))
    .filter(row => row.index !== undefined);
  let indexes = held.map(row => row.index);
  /** @type {number[]} */ const changed = [];
  for (const rejudge of after) {
    const next = await rejudge(indexes);
    changed.push(next.filter((index, at) => JSON.stringify(index) !== JSON.stringify(indexes[at])).length);
    indexes = next;
  }
  return {overlay: new Map(held.map((row, at) => [row.row.index, indexes[at]])), fresh, changed};
}

/**
 * Run the steps in order; the first failure is the verdict.
 * @param {{name: string, run: () => Promise<string>}[]} steps @returns {Promise<{pass: boolean, step?: string, why: string, lines: string[]}>}
 */
export async function rehearse(steps) {
  /** @type {string[]} */ const lines = [];
  for (const step of steps) {
    try { lines.push(`PASS ${step.name}: ${await step.run()}`); }
    catch (error) {
      const why = (error instanceof Error ? error.message : String(error)).split('\n').filter(Boolean).at(-1) ?? 'failed';
      lines.push(`FAIL ${step.name}: ${why}`);
      return {pass: false, step: step.name, why, lines};
    }
  }
  return {pass: true, why: lines.map(line => line.replace(/^PASS /u, '')).join('; '), lines};
}

/**
 * FER14 (v0.1.110, 12-01): the rehearsal passed a cut whose zone-entry tour could not start. The candidate tour's import of
 * staging-qa-candidate.mjs reached the tour again through flow.mjs; under a top-level await that never settled, Node quit
 * with exit 13 at go-live, after the build and the upload. So the rehearsal starts every script the train runs past local QA
 * at the candidate, through its real entry, in a mode that does nothing else; any non-zero exit fails the step.
 */
export const SCRIPT_CHECKS = Object.freeze([
  {name: 'zone-entry tour', args: ['src/scripts/zone-entry-tour.mjs', '--check']},
  {name: 'staging QA', args: ['--import', './src/scripts/bake-loader.mjs', 'src/scripts/staging-qa.mjs', '--check']},
  {name: 'page-release flow', args: ['src/scripts/page-release.mjs', '--print-env', 'staging', '--root=.']},
]);

/** Start each script at `tree`; the first that exits non-zero names itself, its exit and its last line.
 * @param {string} tree @param {readonly {name: string, args: readonly string[]}[]} [checks] @returns {Promise<string>} */
export async function checkScripts(tree, checks = SCRIPT_CHECKS) {
  for (const check of checks) {
    const {status, out} = await exec(tree, process.execPath, [...check.args], process.env, 120_000);
    if (status !== 0) {
      const said = out.trim().split('\n').filter(line => line.trim() !== '' && !/^\s+at /u.test(line));
      const line = said.find(text => text.includes('unsettled top-level await')) ?? said.at(-1) ?? 'no output';
      throw new Error(`${check.name} exited ${status ?? 'on a signal'}: ${line.trim().slice(0, 200)}`);
    }
  }
  return `${checks.map(check => check.name).join(', ')} start at the candidate`;
}

/** The receipt line for a verdict. @param {string} sha @param {Awaited<ReturnType<typeof rehearse>>} verdict */
export const verdictLine = (sha, verdict) => (verdict.pass ? `REHEARSAL PASS ${sha}: ${verdict.why}` : `REHEARSAL FAIL ${sha} ${verdict.step}: ${verdict.why}`).slice(0, 600);

// --- CLI ---

/** @param {string} cwd @param {string} command @param {string[]} args @param {NodeJS.ProcessEnv} [env] @param {number} [timeout]
 * @returns {Promise<{status: number | null, out: string}>} */
function exec(cwd, command, args, env = process.env, timeout = 0) {
  return new Promise((done, fail) => {
    const child = spawn(command, args, {cwd, env, stdio: ['ignore', 'pipe', 'pipe'], timeout});
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { out += chunk; });
    child.on('error', fail);
    child.on('close', status => { done({status, out}); });
  });
}
/**
 * The line that says why a failed command failed: its last `Error:` line, else its last line that is neither a stack
 * frame nor Node's version banner. The rehearsal of cede44b6b reported only "Node.js v24.18.1", hiding repo-kit's
 * "no exact-SHA green main ci" refusal (meta FAST-ENGINE-RELEASE FER14).
 * @param {string} out @param {number | null} status
 */
export function failLine(out, status) {
  const lines = out.trim().split('\n').map(line => line.trim())
    .filter(line => line !== '' && !/^at /u.test(line) && !/^Node\.js v\d/u.test(line) && !/^\^+$/u.test(line));
  return lines.findLast(line => /^\w*Error\b.*:/u.test(line)) ?? lines.at(-1) ?? `exit ${status}`;
}

/** @param {string} cwd @param {string} command @param {string[]} args @param {NodeJS.ProcessEnv} [env] */
async function must(cwd, command, args, env) {
  const {status, out} = await exec(cwd, command, args, env);
  if (status !== 0) throw new Error(`${[command, ...args].join(' ').slice(0, 120)}: ${failLine(out, status)}`);
  return out.trim();
}

/** A build's own writer, run at that build (the module paths have held since QA 11-26 row 93). With `unadmitted`, an index
 * the build's own carry admits (`verdictAdmits`, else its verdict's revision) stays as it is, as the box cook leaves it. */
const REJUDGE = `import {readFileSync} from 'node:fs';
const {writeVersionedCook} = await import('./src/cook/game/publishCooked.ts');
const {cookedIndexKey} = await import('./src/shared/game/shardfile/cookedPackPaths.ts');
const {indexes, validator, unadmitted} = JSON.parse(readFileSync(0, 'utf8')), out = [];
const admits = unadmitted ? ((await import('./src/cook/game/cookWorker.ts').catch(() => ({}))).verdictAdmits ?? ((index, v) => index.verdict?.revision === v)) : () => false;
for (const whole of indexes) {
  if (admits(whole, validator)) { out.push(whole); continue; }
  const {verdicts, ...index} = whole;
  const ref = {slug: index.slug, shardVersion: index.shardVersion, cookVersion: index.cookVersion, cookHash: index.cookHash};
  const key = cookedIndexKey(ref), held = new Map([[key, new TextEncoder().encode(JSON.stringify(verdicts === undefined ? index : {...index, verdicts}))]]);
  const store = {get: async k => held.get(k), has: async k => held.has(k), put: async (k, b) => { held.set(k, b); },
    putImmutable: async (k, b) => { if (!held.has(k)) held.set(k, b); }, list: async () => [], remove: async k => { held.delete(k); }};
  await writeVersionedCook(store, ref, {...index, verdict: {...index.verdict, revision: validator}});
  out.push(JSON.parse(new TextDecoder().decode(held.get(key))));
}
console.log(JSON.stringify(out));`;

/** @param {string} root @param {string} sha @param {{checkout?: string, notes?: string}} options */
export async function rehearseCandidate(root, sha, {checkout, notes} = {}) {
  const clone = resolve(checkout ?? join(root, 'tmp', 'rehearsal', 'clone')), work = join(root, 'tmp', 'rehearsal', sha.slice(0, 12));
  const common = await must(root, 'git', ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const kit = process.env.WS_REPO_KIT_RELEASE ?? join(dirname(common), '..', 'repo-kit', 'release.sh');
  const cookEnv = join(homedir(), '.config', 'wildshard', 'cook.env');
  const loader = ['--import', './src/scripts/bake-loader.mjs'];
  const log = existsSync(receiptsPath()) ? readFileSync(receiptsPath(), 'utf8') : '';
  rmSync(work, {recursive: true, force: true});
  mkdirSync(work, {recursive: true});
  if (!existsSync(join(clone, '.git'))) {
    mkdirSync(dirname(clone), {recursive: true});
    await must(root, 'git', ['clone', '--quiet', '--shared', root, clone]);
    await must(clone, 'git', ['remote', 'set-url', 'origin', await must(root, 'git', ['remote', 'get-url', 'origin'])]);
  }
  await must(clone, 'git', ['fetch', '--quiet', '--tags', '--force', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
  const carries = async (/** @type {string} */ fix) => (await exec(clone, 'git', ['merge-base', '--is-ancestor', fix, sha])).status === 0;
  let validator = '', slugs = /** @type {string[]} */ ([]);
  return rehearse([
    {name: 'fixes', run: async () => {
      const fixes = parseFixes(log), lacking = [];
      for (const fix of fixes) if (!(await carries(fix.sha))) lacking.push(fix);
      if (lacking.length > 0) throw new Error(`the cut lacks ${lacking.map(fix => `${fix.sha.slice(0, 10)} (${fix.stage}: ${fix.why})`).join('; ')}`);
      return `carries all ${fixes.length} release fixes`;
    }},
    {name: 'notes', run: async () => {
      await must(clone, 'git', ['switch', '--quiet', '--force-create', 'main', 'origin/main']);
      const last = (await must(clone, 'git', ['tag', '--list', 'v*', '--sort=-version:refname'])).split('\n').find(name => /^v\d+\.\d+\.\d+$/u.test(name)) ?? 'v0.0.0';
      const tag = nextTag(last), file = notes === undefined ? join(work, `${tag}-notes.md`) : resolve(notes);
      if (notes === undefined) {
        const base = await must(clone, 'git', ['describe', '--tags', '--abbrev=0', sha]);
        writeFileSync(file, timerNotes(tag, base, (await must(clone, 'git', ['log', '--no-merges', '--format=%s', `${base}..${sha}`])).split('\n').filter(Boolean)));
      }
      // A dry run pushes nothing, so its throwaway commit needs no agent trailer unless the caller has one.
      const env = {...process.env, ...(process.env.ASSISTED_BY ? {} : {SKIP_ATTRIB: '1'})};
      // A dry run pushes nothing, so engine's changelog push guard never read v0.1.112's notes; read them here (FER23).
      const refused = readFileSync(file, 'utf8').split('\n').filter(line => line.startsWith('- '))
        .map(line => [line, noteProblem(line.slice(2).trim())]).filter(([, problem]) => problem !== null);
      if (refused.length > 0) throw new Error(`the changelog push guard refuses ${refused.map(([line, problem]) => `"${line}" (${problem})`).join('; ')}`);
      await must(clone, kit, [tag, '--prepare', '--dry-run', '--from', sha, '--notes', file], env);
      return `repo-kit's dry prepare of ${tag} took the ${notes === undefined ? "timer's" : 'given'} notes`;
    }},
    {name: 'prefill', run: async () => {
      await must(clone, 'git', ['switch', '--quiet', '--detach', sha]);
      await must(clone, 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--silent']);
      const {status, out} = await exec(clone, process.execPath, [...existsSync(cookEnv) ? [`--env-file=${cookEnv}`] : [], ...loader, 'src/scripts/cook-prefill.mjs', '--check']);
      const answer = prefillAnswer(status, out);
      if ('why' in answer) throw new Error(answer.why);
      slugs = answer.slugs;
      return slugs.length === 0 ? 'every pinned zone has an index at the candidate' : `would cook ${slugs.length}: ${slugs.join(', ')}`;
    }},
    {name: 'scripts', run: () => checkScripts(clone)},
    {name: 'page', run: async () => {
      validator = await must(clone, process.execPath, [...loader, '--input-type=module', '-e',
        "const {shardfileValidationRevision} = await import('./src/scripts/shardfile-validation-revision.mjs'); console.log(shardfileValidationRevision(process.cwd()));"]);
      if (!/^[a-f0-9]{64}$/u.test(validator)) throw new Error(`the page build's validator is not a revision: ${validator.slice(0, 80)}`);
      writeFileSync(join(work, 'index.html'), `<script>globalThis.__WS_SHARDFILE_VALIDATOR__="${validator}";</script>\n`);
      return `stamps validator ${validator.slice(0, 12)}`;
    }},
    {name: 'zones', run: async () => {
      const table = join(work, 'zone-table.json');
      await must(clone, process.execPath, [...loader, 'src/scripts/page-release/zone-table.mjs', 'own', table, '--channel=staging', `--build=${sha}`]);
      if (!existsSync(table)) return 'the staging pins name no shard version: the page bakes its zones';
      const parsed = /** @type {{zones: {slug: string, index: string}[]}} */ (JSON.parse(readFileSync(table, 'utf8')));
      const readIndex = async (/** @type {string} */ key) => {
        const response = await agentFetch(`${COOKED}${key}`, {cache: 'no-store', redirect: 'error'});
        if (response.status === 404) { await response.body?.cancel(); return undefined; }
        if (!response.ok) throw new Error(`${COOKED}${key} answered ${response.status}`);
        return response.json();
      };
      const rejudgeAt = (/** @type {string} */ tree, /** @type {string} */ revision, /** @type {boolean} */ unadmitted) => async (/** @type {unknown[]} */ indexes) => {
        const input = join(work, `rejudge-${revision.slice(0, 12)}.json`);
        writeFileSync(input, JSON.stringify({indexes, validator: revision, unadmitted}));
        const child = spawn(process.execPath, [...loader, '--input-type=module', '-e', REJUDGE], {cwd: tree, stdio: [openSync(input, 'r'), 'pipe', 'pipe']});
        let out = '', err = '';
        child.stdout.on('data', chunk => { out += chunk; });
        child.stderr.on('data', chunk => { err += chunk; });
        const status = await new Promise(done => { child.on('close', done); });
        if (status !== 0) throw new Error(`writeVersionedCook at ${tree}: ${err.trim().split('\n').at(-1)}`);
        return /** @type {unknown[]} */ (JSON.parse(out));
      };
      // FER20: the staging step restarts the box cook on staging's signed build before the check; it re-judges with that build.
      const signed = await agentFetch(STAGING_RELEASE, {cache: 'no-store', redirect: 'error'});
      if (!signed.ok) throw new Error(`${STAGING_RELEASE} answered ${signed.status}`);
      const staging = /** @type {{engineBuild?: string}} */ (JSON.parse(/** @type {{body: string}} */ (await signed.json()).body)).engineBuild;
      const stagingTree = join(work, 'staging-build');
      let stagingRejudge, stagingNote = 'staging names no build';
      if (staging !== undefined && /^[0-9a-f]{40}$/u.test(staging)) {
        if ((await exec(clone, 'git', ['cat-file', '-e', `${staging}^{commit}`])).status !== 0) await must(clone, 'git', ['fetch', '--quiet', 'origin', staging]);
        await must(clone, 'git', ['worktree', 'add', '--force', '--detach', stagingTree, staging]);
        await must(stagingTree, 'pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--silent']);
        const revision = await must(stagingTree, process.execPath, [...loader, '--input-type=module', '-e',
          "const {shardfileValidationRevision} = await import('./src/scripts/shardfile-validation-revision.mjs'); console.log(shardfileValidationRevision(process.cwd()));"]);
        stagingRejudge = rejudgeAt(stagingTree, revision, true);
        stagingNote = `staging's cook at ${staging.slice(0, 10)} (validator ${revision.slice(0, 12)})`;
      }
      let overlay, fresh, changed;
      const after = stagingRejudge === undefined ? [] : [stagingRejudge, rejudgeAt(clone, validator, true)];
      try { ({overlay, fresh, changed} = await indexesAtCheck(parsed, slugs, readIndex, rejudgeAt(clone, validator, false), after)); }
      finally { if (existsSync(stagingTree)) await exec(clone, 'git', ['worktree', 'remove', '--force', stagingTree]); }
      if (fresh.length > 0) writeFileSync(table, JSON.stringify({...parsed, zones: parsed.zones.filter(row => !fresh.includes(row.slug))}));
      const server = createServer((request, response) => {
        const key = decodeURIComponent(new URL(request.url ?? '/', 'http://local').pathname.slice(1)), method = request.method === 'HEAD' ? 'HEAD' : 'GET';
        if (overlay.has(key)) { response.writeHead(200, {'content-type': 'application/json'}); response.end(method === 'HEAD' ? undefined : JSON.stringify(overlay.get(key))); return; }
        agentFetch(`${COOKED}${key}`, {method, cache: 'no-store', redirect: 'error', headers: request.headers.origin === undefined ? {} : {Origin: request.headers.origin}})
          .then(async answer => { const body = method === 'HEAD' ? undefined : Buffer.from(await answer.arrayBuffer()); response.writeHead(answer.status); response.end(body); },
            () => { response.writeHead(502); response.end(); });
      });
      await new Promise(done => { server.listen(0, '127.0.0.1', () => { done(undefined); }); });
      const address = server.address(), port = typeof address === 'object' && address !== null ? address.port : 0;
      try {
        await must(clone, process.execPath, [...loader, 'src/scripts/page-release/zone-table.mjs', 'check', table, `--page=${STAGING_PAGE}`,
          ...(fresh.length === 0 ? ['--catalogue=test/pins/catalogue.json'] : []), `--validator-from=${join(work, 'index.html')}`, `--origin=http://127.0.0.1:${port}/`]);
      } finally { server.close(); }
      return `the page admits ${parsed.zones.length - fresh.length} zone indexes after the prefill (${slugs.length - fresh.length} re-judged) and ${stagingNote} (${changed[0] ?? 0} re-judged; the candidate's box cook ${changed[1] ?? 0})${fresh.length > 0 ? `; ${fresh.length} cook fresh` : ''}`;
    }},
  ]);
}

/**
 * One rehearsal at a time (FER31): two at once share tmp/rehearsal (the clone and the candidate's work folder), and 12-01
 * cook-ahead's and a hand rehearsal of 4f843a29e1 ran together: one deleted the other's notes and logged a false FAIL.
 * Returns the release, or undefined when another rehearsal still holds it after `waitMs`.
 * @param {string} root @param {number} [waitMs]
 */
export function rehearsalLock(root, waitMs = 20 * 60_000) {
  mkdirSync(join(root, 'tmp', 'rehearsal'), {recursive: true});
  return pidLock(join(root, 'tmp', 'rehearsal', '.lock'), {waitMs});
}

async function main(/** @type {string[]} */ argv) {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const flag = (/** @type {string} */ name) => { const at = argv.indexOf(`--${name}`); return at < 0 ? undefined : argv[at + 1]; };
  const asked = argv.find(arg => /^[0-9a-f]{7,40}$/u.test(arg));
  if (asked === undefined) throw new Error('usage: release-rehearsal.mjs <sha> [--checkout <clone>] [--notes <file>] [--receipt]');
  const sha = (await must(root, 'git', ['rev-parse', `${asked}^{commit}`]));
  const checkout = flag('checkout'), notes = flag('notes');
  const unlock = rehearsalLock(root);
  // No verdict and no receipt: a rehearsal that could not run says nothing about the sha.
  if (unlock === undefined) { console.error('release-rehearsal: another rehearsal still runs after 20 minutes; try again'); return 3; }
  try {
  const verdict = await rehearseCandidate(root, sha, {...(checkout === undefined ? {} : {checkout}), ...(notes === undefined ? {} : {notes})});
  for (const line of verdict.lines) console.log(line);
  const line = verdictLine(sha, verdict);
  console.log(line);
  if (argv.includes('--receipt')) {
    mkdirSync(dirname(receiptsPath()), {recursive: true});
    appendFileSync(receiptsPath(), `${new Date().toISOString().slice(11, 16)} UTC ${process.env.WS_LANE_NAME || LANE} ${line}\n`);
  }
  rmSync(join(root, 'tmp', 'rehearsal', sha.slice(0, 12)), {recursive: true, force: true});
  return verdict.pass ? 0 : 1;
  } finally { unlock(); }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
