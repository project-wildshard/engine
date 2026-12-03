#!/usr/bin/env node
// The production half of an engine release, one resumable command (meta FAST-ENGINE-RELEASE FER9, FER10, FER11). The
// release timer runs it after the staging train, and a lane runs it by hand as `src/scripts/release.sh vX.Y.Z --production`,
// so both share one production half (v0.1.107's hand-driven train moved the production servers and never the page).
//
// Order (FER10): the production page is built and uploaded, unaliased, before the tag; the tag waits for that upload of
// this build, so the moment the tag moves the rooms the page that goes with them is already uploaded, and `check,go-live`
// follows at once. After the tag, the tag's server-release run is read (FER11): a held publish stops before `check`, and
// a red production-pointers job holds only when the pointers differ. Merge-back refuses until production serves the tag.
//
// The ledger (FER9): `<evidence>/production.json` names each step done with its proof, and the production clone lives
// beside it, not in a scratch folder. A rerun after a crash, a SIGTERM or a reboot skips each step whose proof still holds
// against the live world and resumes at the next. Each step writes a `PROD vX.Y.Z <step>` receipt; a failure writes
// `HOLD vX.Y.Z train. production <step>: <why>`, which meta's Alarms list shows until `DONE vX.Y.Z released`.
//
//   node src/scripts/release-production.mjs vX.Y.Z [--upload] [--dry-run]
//     --upload   only the steps before the tag (clone, page upload): the timer starts it beside the staging train
//     --dry-run  print each step, and whether the ledger already holds it; runs nothing
import {execFileSync, spawn} from 'node:child_process';
import {appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {readTimes, stageClock, timesFile, timesLine} from './release-times.mjs';

export const REPO = 'project-wildshard/engine';
export const PRODUCTION_PAGE = 'https://play.wildshard.io';
/** The steps `--upload` runs: everything the tag waits for. */
export const BEFORE_TAG = Object.freeze(['preflight', 'clone', 'page upload']);

/**
 * @typedef {{name: string, cwd: string, argv?: () => string[], env?: () => Record<string, string>,
 *   act?: () => Promise<string | undefined>, always?: boolean,
 *   gate?: () => Promise<string | undefined>, proof?: () => Promise<boolean>}} ProductionStep
 *   `argv` runs a command; `act` runs in-process and answers a note. `gate` refuses the step before it runs (a reason);
 *   `proof` says the step's effect still holds in the live world, so a rerun may skip it. `always` steps never skip.
 * @typedef {{tag: string, build?: string, steps: Record<string, {at: string, note?: string}>}} Ledger
 */

/**
 * Run the steps in order against the ledger (FER9): a step the ledger holds whose proof still holds is skipped; any other
 * runs, must then prove itself, and is written to the ledger before the next starts. Throws on the first failure, naming it.
 * @param {{steps: ProductionStep[], ledger: {read: () => Ledger, write: (ledger: Ledger) => void},
 *   run: (step: ProductionStep) => Promise<string | undefined>, log: (line: string) => void, now?: () => Date}} input
 * @returns {Promise<{ran: string[], skipped: string[]}>}
 */
export async function runLedger({steps, ledger, run, log, now = () => new Date()}) {
  /** @type {string[]} */ const ran = [], skipped = [];
  for (const step of steps) {
    const held = ledger.read().steps[step.name];
    if (held !== undefined && step.always !== true && (step.proof === undefined || await step.proof())) {
      skipped.push(step.name);
      log(`skip ${step.name}: the ledger holds it (${held.at})${step.proof === undefined ? '' : ' and its proof holds'}`);
      continue;
    }
    const refused = await step.gate?.();
    if (refused !== undefined) throw new StepError(step.name, refused);
    let note;
    try { note = await run(step); } catch (error) { throw new StepError(step.name, error instanceof Error ? error.message : String(error)); }
    if (step.proof !== undefined && !await step.proof()) throw new StepError(step.name, 'it finished, but its proof does not hold');
    ran.push(step.name);
    const next = ledger.read();
    next.steps[step.name] = {at: now().toISOString(), ...(note === undefined ? {} : {note})};
    ledger.write(next);
  }
  return {ran, skipped};
}

export class StepError extends Error {
  /** @param {string} step @param {string} why */
  constructor(step, why) { super(`${step}: ${why}`); this.step = step; this.why = why; }
}

/** The ledger file, read and written whole. @param {string} file @param {string} tag @param {string} build */
export function fileLedger(file, tag, build) {
  return {
    read: () => {
      /** @type {Ledger} */ let ledger = {tag, build, steps: {}};
      try { ledger = JSON.parse(readFileSync(file, 'utf8')); } catch { /* a first run */ }
      if (ledger.tag !== tag || (ledger.build !== undefined && ledger.build !== build)) {
        throw new Error(`${file} is ${ledger.tag} ${ledger.build ?? ''}, not ${tag} ${build}: another release's ledger`);
      }
      return ledger;
    },
    /** @param {Ledger} ledger */
    write: ledger => { mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, `${JSON.stringify({...ledger, tag, build}, null, 2)}\n`, {mode: 0o600}); },
  };
}

/**
 * What the tag's server-release run says (FER11), once it finished. `held` stops before `check`; a red pointers job is
 * a note when production-pointers.mjs --check passes and a hold naming the fix-forward otherwise.
 * @param {{publish?: string, pointers?: string, held?: string}} run  job conclusions and the publish's held notice
 * @param {() => boolean} pointersMatch
 * @returns {{stop?: string, note?: string}}
 */
export function publishVerdict(run, pointersMatch) {
  if (run.held !== undefined) return {stop: `the tag's publish held: ${run.held}`};
  if (run.publish !== 'success') return {stop: `the tag's server-release publish job is ${run.publish ?? 'missing'}`};
  if (run.pointers === undefined || run.pointers === 'success' || run.pointers === 'skipped') return {};
  if (pointersMatch()) return {note: `production-pointers is ${run.pointers}, but production-pointers.mjs --check finds the pointers match`};
  return {stop: `production-pointers is ${run.pointers} and the API's pointers differ from the signed file: fix forward with `
    + '`gh workflow run server-release.yml` on the tag, or `node src/scripts/server-release/production-pointers.mjs` (QA 11-25 row 127)'};
}

/**
 * Why production does not serve this build yet, or undefined. Merge-back and npm latest wait for it (v0.1.107).
 * @param {{build?: unknown} | undefined} served  production's version.json @param {string} build
 */
export const productionGap = (served, build) => (served?.build === build ? undefined
  : `production serves ${served === undefined ? 'nothing readable' : String(served.build)}, not ${build}: the page go-live has not happened`);

/**
 * The production half's steps, in order.
 * @param {{tag: string, root: string, clone: string, need: (what: string) => string,
 *   build: () => string, cloneAt: () => string | undefined, uploaded: () => boolean, tagged: () => string | undefined,
 *   served: () => Promise<{build?: unknown} | undefined>, tagRun: () => Promise<{publish?: string, pointers?: string, held?: string}>,
 *   pointersMatch: () => boolean}} input
 * @returns {ProductionStep[]}
 */
export function productionSteps({tag, root, clone, need, build, cloneAt, uploaded, tagged, served, tagRun, pointersMatch}) {
  const release = join(root, 'src/scripts/release.sh');
  const page = (/** @type {string} */ phases, /** @type {string[]} */ more = []) => ['node', 'src/scripts/page-release.mjs', 'production', phases, ...more];
  const key = () => ({E7_RELEASE_SIGNING_KEY: need('E7_RELEASE_SIGNING_KEY')});
  const live = async () => productionGap(await served(), build()) === undefined;
  return [
    {name: 'preflight', cwd: root, always: true, argv: () => ['node', 'src/scripts/release-preflight.mjs', 'production', tag]},
    {name: 'clone', cwd: root, proof: () => Promise.resolve(cloneAt() === build()),
      argv: () => ['bash', '-c', 'rm -rf "$1" && git clone --quiet --no-hardlinks "$2" "$1" && git -C "$1" checkout --quiet --detach "$3" && pnpm --dir "$1" install --frozen-lockfile --prefer-offline --silent',
        'clone', clone, root, build()]},
    // FER10: an unaliased version players never see; staging's verdict is read only at go-live.
    {name: 'page upload', cwd: clone, env: key, proof: () => Promise.resolve(uploaded()), argv: () => page('build,upload')},
    {name: 'tag', cwd: root, proof: () => Promise.resolve(tagged() === build()),
      gate: () => Promise.resolve(uploaded() ? undefined : `no production upload of ${build()} in ${clone}: the tag waits for it, or the rooms would move without their page (FER10)`),
      argv: () => ['bash', release, tag, '--finish']},
    {name: 'signed', cwd: root, act: async () => {
      const verdict = publishVerdict(await tagRun(), pointersMatch);
      if (verdict.stop !== undefined) throw new Error(verdict.stop);
      return verdict.note;
    }},
    {name: 'page go-live', cwd: clone, env: key, proof: live, argv: () => page('check,go-live', [`--qa=${need('staging verdict')}`])},
    {name: 'static Doctor', cwd: clone, argv: () => ['node', 'src/scripts/e7-doctor-proof.mjs', need('WS_DOCTOR_ORIGIN'), build(), need('WS_DOCTOR_KEY'), '--human-static']},
    {name: 'placed-zone flip', cwd: root, argv: () => ['node', join(root, 'src/scripts/release-now.mjs'), '--placements']},
    {name: 'cook', cwd: root, argv: () => ['node', 'src/scripts/release-cook.mjs', tag]},
    {name: 'merge-back', cwd: root, gate: async () => productionGap(await served(), build()), argv: () => ['bash', release, tag, '--merge-back']},
  ];
}

// --- CLI ---

const stamp = () => new Date().toISOString().slice(11, 16);

/** @param {string} cwd @param {string[]} args */
const git = (cwd, args) => execFileSync('git', args, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, env: {...process.env, GIT_TERMINAL_PROMPT: '0'}}).trim();
/** @param {string[]} args */
const gh = args => execFileSync('gh', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000});

/** A step's command, its stderr teed to ours and its last error line kept. @param {string[]} argv @param {string} cwd @param {NodeJS.ProcessEnv} env */
function command(argv, cwd, env) {
  return new Promise((done, fail) => {
    const child = spawn(argv[0] ?? '', argv.slice(1), {cwd, env, stdio: ['ignore', 'inherit', 'pipe']});
    let tail = '';
    child.stderr.on('data', chunk => { process.stderr.write(chunk); tail = `${tail}${chunk}`.slice(-65_536); });
    child.on('error', fail);
    child.on('close', (status, signal) => {
      if (status === 0) { done(undefined); return; }
      const lines = tail.split('\n').map(line => line.trim()).filter(Boolean);
      const last = lines.findLast(line => /\b(?:error|refused|refuses|failed|HOLD|missing)\b/iu.test(line)) ?? lines.at(-1);
      fail(new Error(`${last ?? 'failed'} (exit ${status ?? signal})`));
    });
  });
}

/**
 * Has the tag's server-release run answered for production (meta FAST-ENGINE-RELEASE FER32)? Only its `publish` job (the
 * signing, and its held notice) and the `production-pointers` job after it decide the release. The run also builds the
 * devserver and preparation clients (`devserver-client`, 12 minutes), which the tag step already attached from staging:
 * v0.1.111's publish and pointers ended at 08:09:11 and the step waited for the whole run, to 08:21:09.
 * @param {{status: string}} run @param {readonly {name: string, status?: string, conclusion?: string}[]} jobs
 * @returns {{publish?: string, pointers?: string} | undefined} the two conclusions, or undefined while either may still change
 */
export function tagRunAnswer(run, jobs) {
  const job = (/** @type {string} */ name) => jobs.find(row => row.name === name || row.name.startsWith(`${name} `));
  const publish = job('publish'), pointers = job('production-pointers');
  const done = (/** @type {{status?: string} | undefined} */ row) => row?.status === 'completed';
  if (run.status !== 'completed') {
    if (!done(publish)) return undefined;
    // A failed or held publish skips the pointers job; a successful one starts it.
    if (publish?.conclusion === 'success' && !done(pointers)) return undefined;
  }
  return {publish: publish?.conclusion, pointers: pointers?.conclusion};
}

/** The tag's server-release run (a push of the tag), waited for up to 45 minutes. @param {string} build @param {string} tag */
async function tagRun(build, tag) {
  const {signerHeld} = await import('./page-release/signer.mjs');
  const deadline = Date.now() + 45 * 60_000;
  for (;;) {
    const runs = /** @type {{databaseId: number, status: string, headSha: string, event: string}[]} */ (JSON.parse(gh(['run', 'list', '-R', REPO,
      '--workflow', 'server-release.yml', '--limit', '20', '--json', 'databaseId,status,headSha,event,createdAt,conclusion,url'])));
    const run = runs.find(row => row.headSha === build && row.event === 'push');
    if (run !== undefined) {
      const jobs = /** @type {{name: string, status: string, conclusion: string, databaseId: number}[]} */ (JSON.parse(gh(['run', 'view', String(run.databaseId), '-R', REPO, '--json', 'jobs'])).jobs ?? []);
      const answer = tagRunAnswer(run, jobs);
      if (answer !== undefined) {
        // signerHeld reads only the publish job's notice, which has finished: the run counts as finished for it.
        const held = signerHeld({build, channel: 'production', since: Date.now(), github: {
          runs: () => [/** @type {any} */ ({...run, status: 'completed'})], jobs: () => jobs, annotations: job => JSON.parse(gh(['api', `repos/${REPO}/check-runs/${job}/annotations`]))}});
        return {...answer, ...(held === undefined ? {} : {held: held.held})};
      }
    }
    if (Date.now() >= deadline) throw new Error(`the tag ${tag}'s server-release publish did not finish in 45 minutes`);
    await delay(15_000);
  }
}

/** @param {string[]} argv */
async function main(argv) {
  const tag = argv[0] ?? '';
  if (!/^v\d+\.\d+\.\d+$/u.test(tag)) { console.error('usage: node src/scripts/release-production.mjs vX.Y.Z [--upload] [--dry-run]'); return 2; }
  const dry = argv.includes('--dry-run'), uploadOnly = argv.includes('--upload');
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const lane = process.env.WS_LANE_NAME ?? 'release-production';
  const receipts = join(homedir(), '.cache/wildshard/lane-receipts.log');
  const receipt = (/** @type {string} */ text) => { mkdirSync(dirname(receipts), {recursive: true}); appendFileSync(receipts, `${stamp()} UTC ${lane} ${text}\n`); console.log(text); };
  const evidence = join(homedir(), '.cache/wildshard/plan-artifacts/release-qa', `production-${tag}`), clone = join(evidence, 'clone');
  const {stagingVerdict, signingKey, doctorKey} = await import('./release-now.mjs');
  const {RELEASE_PUBLIC_KEY} = await import('./page-release/flow.mjs');
  const {agentFetch} = await import('./agent-requests.mjs');
  /** @type {Record<string, () => string | undefined>} */
  const inputs = {
    'staging verdict': () => stagingVerdict(tag), E7_RELEASE_SIGNING_KEY: () => signingKey(),
    WS_DOCTOR_ORIGIN: () => process.env.WS_DOCTOR_ORIGIN || PRODUCTION_PAGE, WS_DOCTOR_KEY: () => doctorKey(RELEASE_PUBLIC_KEY),
  };
  const need = (/** @type {string} */ what) => { const value = inputs[what]?.(); if (!value) throw new Error(`missing ${what}`); return value; };
  // The build: the tag's commit once it exists, else the release branch head the tag will name. Waited for under --upload,
  // which the timer starts beside the staging train before prepare has pushed the branch (up to 45 minutes).
  const readBuild = () => {
    git(root, ['fetch', '--quiet', '--tags', 'origin', `+refs/heads/release/${tag}:refs/remotes/origin/release/${tag}`]);
    try { return git(root, ['rev-parse', `refs/tags/${tag}^{commit}`]); } catch { return git(root, ['rev-parse', `refs/remotes/origin/release/${tag}^{commit}`]); }
  };
  let build;
  for (const deadline = Date.now() + (uploadOnly && !dry ? 45 * 60_000 : 0); ;) {
    try { build = readBuild(); break; } catch {
      if (Date.now() >= deadline) { console.error(`release-production: ${tag} has no tag and no release/${tag} branch yet: run the staging train first`); return 1; }
      await delay(30_000);
    }
  }
  const ledger = fileLedger(join(evidence, 'production.json'), tag, build);
  const steps = productionSteps({tag, root, clone, need, build: () => build,
    cloneAt: () => { try { return existsSync(join(clone, 'node_modules')) ? git(clone, ['rev-parse', 'HEAD']) : undefined; } catch { return undefined; } },
    uploaded: () => { try { return JSON.parse(readFileSync(join(clone, 'tmp/page-release', `production-${build}.json`), 'utf8')).upload?.build === build; } catch { return false; } },
    tagged: () => { try { return git(root, ['ls-remote', '--tags', 'origin', `refs/tags/${tag}^{}`]).split('\t')[0] || undefined; } catch { return undefined; } },
    served: async () => { try { const response = await agentFetch(`${PRODUCTION_PAGE}/version.json`, {cache: 'no-store', signal: AbortSignal.timeout(20_000)}); return response.ok ? await response.json() : undefined; } catch { return undefined; } },
    tagRun: () => tagRun(build, tag),
    pointersMatch: () => { try { execFileSync(process.execPath, ['src/scripts/server-release/production-pointers.mjs', '--check'], {cwd: root, stdio: 'inherit', timeout: 120_000}); return true; } catch { return false; } },
  }).filter(step => !uploadOnly || BEFORE_TAG.includes(step.name));
  if (dry) {
    const held = ledger.read().steps;
    for (const [index, step] of steps.entries()) {
      let shown;
      try { step.env?.(); shown = step.argv?.().join(' ') ?? '(in-process)'; } catch (error) { shown = `(needs ${(error instanceof Error ? error.message : String(error)).replace(/^missing /u, '')})`; }
      console.log(`  ${index + 1}. ${step.name}${held[step.name] === undefined ? '' : ' [ledger holds it]'}: ${shown}`);
    }
    return 0;
  }
  mkdirSync(evidence, {recursive: true, mode: 0o700});
  const clock = stageClock(timesFile(tag), tag);
  try {
    const {ran, skipped} = await runLedger({steps, ledger, log: line => console.log(`release-production ${tag}: ${line}`), run: async step => {
      console.log(`release-production ${tag}: ${step.name}`);
      // FER12: each step that runs is a stage on the release's clock (a ledger skip costs nothing and is not one).
      clock.stage(step.name);
      let note;
      try { note = step.act === undefined ? await command(step.argv?.() ?? [], step.cwd, {...process.env, ...step.env?.(), WS_LANE_NAME: lane}) : await step.act(); }
      finally { clock.end(); }
      receipt(`PROD ${tag} ${step.name} done${note === undefined ? '' : `: ${note}`} (meta FAST-ENGINE-RELEASE FER9)`);
      return note;
    }});
    if (uploadOnly) { receipt(`NOTE ${tag} production page uploaded before the tag (${ran.join(', ') || 'from the ledger'}; FER10)`); return 0; }
    rmSync(clone, {recursive: true, force: true});
    const times = timesLine(readTimes(timesFile(tag), tag));
    if (times !== undefined) receipt(`${times} (meta FAST-ENGINE-RELEASE FER12; stages in ${timesFile(tag)})`);
    receipt(`DONE ${tag} released: production page live, Doctor, placed zones, cook and merge-back${skipped.length > 0 ? `; resumed past ${skipped.join(', ')}` : ''} (meta FAST-ENGINE-RELEASE FER9)`);
    return 0;
  } catch (error) {
    const why = error instanceof StepError ? `${error.step}: ${error.why}` : error instanceof Error ? error.message : String(error);
    receipt(`HOLD ${tag} train. production ${why.length > 240 ? `${why.slice(0, 239)}…` : why}; ledger ${join(evidence, 'production.json')}; a rerun resumes; UNCLAIMED until a session writes CLAIM release ${tag} (meta RETIRE-ODD-JOBS D1)`);
    return 1;
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
