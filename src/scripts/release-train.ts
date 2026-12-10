// FS28 and J475. The repo-kit still owns the release branch and page-release owns staging.
// oxlint-disable-next-line import/no-unassigned-import -- Mark the staging and production readbacks (METRICS MT16).
import './agent-fetch.mjs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, createReadStream, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve as absolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { archiveRefusal, attributionGap, cutTree, fullCommitArgs, treeDirt, writeHold, holdLine, taggedRefusal, TRAIN_STAGES, gateInputsMoved, localAttemptDir, nextAdmission, passedLocalQa, heldStagingAttempt, releaseCiAdmission, provesNpmNext, provesReleaseReuse, provesTrainCi, provesTrainSource, retryRead, runFromRest, TRAIN_BESIDE, TRAIN_ORDER, trainSha as sha, trainTag as tagPattern, watchTrainRun,
  stepFailure, trainCut, assetWaitPolls, mainWorkflowRefusal, type Alias, type Leg, type Run } from './release-train-proof.mjs';
import { CHANNELS, localQaGap, RELEASE_PUBLIC_KEY, type QaVerdict } from './page-release/flow.mjs';
import { pidLock } from './.kit/pid-lock.mjs';
import { latestReleaseRef, releaseDueFromRefs, reminderLine, supersededTags } from './release-due.mjs';
import { readPublication } from './server-release/sign.mjs';
import { keepReleaseProof, openReleaseRun } from './release-run.mjs';
import { stageClock, timesFile } from './release-times.mjs';
import { noteProblem } from './changelog.mjs';
import { cancelledRunIds, mainRunsPath, mainRunsRed, mergeBackOf, mergeBackParent } from './release-gate.mjs';

const repo = 'project-wildshard/engine';
const digest = /^sha256:[a-f0-9]{64}$/u;
const stage = CHANNELS.staging;
const qualification = ['qualification', 'leg.json'];
const stopping = new AbortController();
const wait = (ms: number) => delay(ms, undefined, { signal: stopping.signal });

interface Verdict {
  build: string;
  status: string;
  hold?: boolean;
  findings?: { scenario?: string; key?: string; severity?: string; text?: string }[];
  deploy?: { zoneEntry?: { build?: string; pass?: boolean; failures?: { from: string; to: string }[] } };
}
interface Asset { name: string; state: string; size: number; digest: string }
interface Version { build?: string; clientVersion?: string; preparationOnly?: boolean }
interface Room { build?: string; serial?: number }

function command(cwd: string, file: string, args: string[], input?: string): string {
  try {
    return execFileSync(file, args, { cwd, input, encoding: 'utf8', timeout: 30_000, maxBuffer: 8 << 20,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    // The hold names the tool's own last words (CM5: v0.1.121's hold said only "Could not run gh run").
    const stderr = error instanceof Error && 'stderr' in error ? String(error.stderr ?? '').trim().split('\n').at(-1) ?? '' : '';
    throw new Error(`Could not run ${file} ${args[0] ?? ''} from the release checkout${stderr === '' ? '' : `: ${stderr.slice(0, 200)}`}`);
  }
}

function runLogged(cwd: string, log: string, file: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  stopping.signal.throwIfAborted();
  const fd = openSync(log, 'a', 0o600);
  let child: ReturnType<typeof spawn>;
  try { child = spawn(file, args, { cwd, env, detached: true, stdio: ['ignore', fd, fd] }); }
  finally { closeSync(fd); }
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      if (child.pid !== undefined) {
        try { process.kill(-child.pid, 'SIGTERM'); } catch { /* The process group already exited. */ }
      }
    };
    stopping.signal.addEventListener('abort', stop, { once: true });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      stopping.signal.removeEventListener('abort', stop);
      if (code === 0) { resolve(); return; }
      let text = '';
      try { text = readFileSync(log, 'utf8'); } catch { /* a step that never wrote its log still names its exit */ }
      reject(new Error(stepFailure(file, log, code, signal, text)));
    });
  });
}

function read(path: string): unknown {
  try { return JSON.parse(readFileSync(path, 'utf8')) as unknown; }
  catch (error) {
    // page-release can be writing its evidence when the train reads it.
    if (error instanceof SyntaxError || (error instanceof Error && 'code' in error && error.code === 'ENOENT')) return undefined;
    throw error;
  }
}

function record(path: string, value: unknown) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

async function failure(task: Promise<void>): Promise<Error | undefined> {
  try { await task; return undefined; }
  catch (error) { return error instanceof Error ? error : new Error('Release step failed'); }
}

/** A check the train starts and never waits for: it writes its own receipts (release-boot.mjs, npm-next-listing.mjs). */
function startDetached(cwd: string, log: string, args: string[]) {
  const fd = openSync(log, 'a', 0o600);
  try { spawn(process.execPath, args, { cwd, env: process.env, detached: true, stdio: ['ignore', fd, fd] }).unref(); }
  finally { closeSync(fd); }
}

function receipt(lane: string, message: string) {
  const file = join(homedir(), '.cache/wildshard/lane-receipts.log');
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${new Date().toISOString().slice(11, 16)} UTC ${lane} ${message}\n`);
  console.log(message);
}

async function get(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Staging readback returned ${response.status}`);
  return response.json() as Promise<unknown>;
}

async function requireSignedAlias(build: string, tag: string, serial: number) {
  const [rawPage, publication, rawHealth] = await Promise.all([get(`${stage.origin}/version.json`), get(stage.release), get(stage.health)]);
  const page = rawPage as Version | null, health = rawHealth as Room | null;
  const signed = readPublication(JSON.stringify(publication), RELEASE_PUBLIC_KEY);
  if (page?.build !== build || page.clientVersion !== tag.slice(1) || signed.channel !== 'staging' ||
      signed.engineBuild !== build || signed.serial !== serial || health?.build !== build || health.serial !== serial) {
    throw new Error('The public staging page and signed rooms must match candidate QA');
  }
}

async function sha256(path: string) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(path) as AsyncIterable<Uint8Array>) hash.update(bytes);
  return `sha256:${hash.digest('hex')}`;
}

/**
 * Meta FAST-ENGINE-RELEASE FER33: the MS9 observer seats its two baseline bots on the staging rooms before the train publishes
 * the server book, which lets the exact release CI's signer switch those rooms. Staging go-live armed it before its own upload
 * (staging-deploy.mjs observeMove); it is the same command. `armed` answers false when it exits or 4 minutes pass first. Its
 * report is copied to `report`, where go-live reads it (`--observer-armed`).
 */
function armObserver(tree: string, log: string, report: string) {
  const base = join(tree, 'tmp', 'train-observer');
  mkdirSync(base, { recursive: true });
  const real = realpathSync(base);
  const fd = openSync(log, 'a', 0o600);
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(process.execPath, ['--import', './src/scripts/bake-loader.mjs', 'src/scripts/mmo-release-observer.mjs', 'staging',
      '--seconds', '3600', '--work-dir', 'tmp/train-observer'], { cwd: tree, env: { ...process.env, BROWSER: 'none' }, detached: true, stdio: ['ignore', 'pipe', fd] });
  } finally { closeSync(fd); }
  let ready: (armed: boolean) => void = () => undefined;
  const armed = new Promise<boolean>(resolve => { ready = resolve; });
  const timer = setTimeout(() => ready(false), 240_000);
  timer.unref();
  if (child.stdout !== null) createInterface({ input: child.stdout }).on('line', line => {
    appendFileSync(log, `${line}\n`);
    if (!line.startsWith('{')) return;
    try {
      const row = JSON.parse(line) as { phase?: string; report?: string };
      if (row.phase === 'baseline-playing') ready(true);
      if (typeof row.report === 'string' && absolute(tree, row.report).startsWith(`${real}/`)) {
        const body = read(row.report);
        if (body !== undefined) { mkdirSync(dirname(report), { recursive: true }); record(report, body); }
      }
    } catch { /* Unstructured output stays in the log. */ }
  });
  child.once('error', () => ready(false));
  child.once('close', () => ready(false));
  return {
    armed: armed.finally(() => clearTimeout(timer)),
    stop: () => {
      if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
      try { process.kill(-child.pid, 'SIGTERM'); } catch { /* The observer already exited. */ }
    },
  };
}

async function main(args: string[]) {
  const [tag, ...options] = args;
  const { values } = parseArgs({ args: options, options: {
    notes: { type: 'string' }, 'dry-run': { type: 'boolean' },
    require: { type: 'string', multiple: true },
  } });
  if (!tag || !tagPattern.test(tag) || !values.notes) {
    throw new Error('Usage: src/scripts/release.sh vX.Y.Z --notes <file> [--dry-run] [--require <sha>]…');
  }
  const notes = absolute(values.notes);
  readFileSync(notes);
  const newer = (a: string, b: string) => {
    const [majorA = 0, minorA = 0, patchA = 0] = a.slice(1).split('.').map(Number);
    const [majorB = 0, minorB = 0, patchB = 0] = b.slice(1).split('.').map(Number);
    return (majorA - majorB || minorA - minorB || patchA - patchB) > 0;
  };
  const root = command(process.cwd(), 'git', ['rev-parse', '--show-toplevel']);
  const git = (cmd: string[], cwd = root) => command(cwd, 'git', cmd);
  // A `list` or `view` read retries a passing hiccup (retryRead); an upload or a workflow run happens once.
  // A `--commit` is a full SHA (fullCommitArgs): gh matches no run on a short one.
  const gh = (cmd: string[], input?: string) => input === undefined && ['list', 'view'].includes(fullCommitArgs(cmd)[1] ?? '')
    ? retryRead(() => command(root, 'gh', cmd)) : command(root, 'gh', cmd, input);
  const runView = (id: number): Run => {
    try {
      return JSON.parse(gh(['run', 'view', String(id), '-R', repo,
        '--json', 'databaseId,headSha,status,conclusion,jobs,workflowName,event,headBranch,displayTitle'])) as Run;
    } catch (error) {
      // CM5 (runFromRest): GitHub's run-jobs list can fail for one run while its attempt's list answers.
      const api = (path: string) => JSON.parse(retryRead(() => command(root, 'gh', ['api', path]))) as unknown;
      const run = api(`repos/${repo}/actions/runs/${id}`) as Parameters<typeof runFromRest>[0] & {run_attempt?: number};
      if (run.id !== id) throw error;
      return runFromRest(run, api(`repos/${repo}/actions/runs/${id}/attempts/${run.run_attempt ?? 1}/jobs?per_page=100`) as Parameters<typeof runFromRest>[1]);
    }
  };
  const watchRun = (id: number, log: string) => watchTrainRun(id,
    () => runLogged(root, log, 'gh', ['run', 'watch', String(id), '-R', repo, '--exit-status', '--interval', '20']),
    runId => {
      stopping.signal.throwIfAborted();
      return runView(runId);
    });
  const ancestor = (base: string, head: string) => {
    try { git(['merge-base', '--is-ancestor', base, head]); return true; } catch { return false; }
  };
  if (!/^(?:git@github\.com:|ssh:\/\/git@github\.com\/|https:\/\/github\.com\/)project-wildshard\/engine(?:\.git)?$/u.test(git(['remote', 'get-url', 'origin'])) ||
      git(['branch', '--show-current']) !== 'main' || git(['rev-parse', '--path-format=absolute', '--git-common-dir']) !== join(root, '.git')) {
    throw new Error('Run the train from the canonical engine main checkout');
  }
  const { WS_LANE_NAME: lane = 'codex-ms' } = process.env;
  const kit = join(root, '..', 'repo-kit', 'release.sh');
  const branch = `release/${tag}`, branchRef = `refs/remotes/origin/${branch}`;
  const tree = join(root, '.worktrees', `release-${tag}`);
  const mainRef = 'refs/remotes/origin/main';
  git(['fetch', '--quiet', '--prune', '--tags', 'origin']);
  const refs = git(['for-each-ref', '--format=%(refname)', 'refs/tags', 'refs/remotes/origin/release']).split('\n');
  const last = latestReleaseRef(refs.filter(ref => ref.startsWith('refs/tags/')));
  // FER9 (v0.1.107): a rerun once the tag exists means staging is done; it used to say "Merge the last release tag into main".
  if (refs.includes(`refs/tags/${tag}`)) throw new Error(taggedRefusal(tag));
  if (!last || !ancestor(last, mainRef)) throw new Error('Merge the last release tag into main first');
  const lastTag = last.split('/').at(-1) ?? '';
  if (!newer(tag, lastTag)) throw new Error('The train version must be newer than the last release tag');
  const previous = git(['rev-parse', `${last}^{commit}`]);
  const prepared = refs.includes(branchRef) ? git(['rev-parse', branchRef]) : undefined;
  const required = (values.require ?? []).map(commit => {
    if (!/^[a-f0-9]{7,40}$/u.test(commit)) throw new Error('Use a commit SHA for each --require');
    if (!ancestor(commit, mainRef)) throw new Error(`Required commit ${commit} is absent from main`);
    return git(['rev-parse', `${commit}^{commit}`]);
  });
  // FER18: a superseded cut is no release (v0.1.108 made MA10 refuse v0.1.109's cut as "waiting"), and is never rerun.
  const receiptsFile = process.env.WS_RECEIPTS_LOG ?? join(homedir(), '.cache/wildshard/lane-receipts.log');
  const receipts = existsSync(receiptsFile) ? readFileSync(receiptsFile, 'utf8') : '';
  const superseded = supersededTags(receipts);
  if (superseded.includes(tag)) throw new Error(`${tag} was superseded (a SUPERSEDED receipt): cut the next version instead`);
  const cadence = releaseDueFromRefs(refs, git, Date.now(), superseded);
  // Meta LEAN-RELEASE D1: at most one cut an hour, and none with nothing new (release-due.mjs).
  if (!prepared && cadence.status !== 'due') {
    throw new Error(reminderLine(cadence));
  }

  const unattributed = attributionGap(process.env, prepared !== undefined);
  if (unattributed !== undefined) throw new Error(unattributed);

  const intended = prepared ? git(['rev-parse', `${prepared}^`]) : trainCut(process.env);
  // Jake 2026-12-10, "less waiting on CI": the last release's merge-back has no run of its own. When it only stamps that release
  // over its main-side parent (release-gate.mjs mergeBackParent: CHANGELOG.md and package.json's version, from the tag's commit),
  // the parent's green run stands for it: the cut is the merge-back commit, its proof that run. `proof` is the commit that run ran.
  // A merge-back whose own run failed, or has a green one of its own, is cut on that run, never on its parent's.
  const runsAt = (status: string, commit?: string) => JSON.parse(gh(['run', 'list', '-R', repo, '--workflow', 'ci.yml', '--branch', 'main',
    '--status', status, ...(commit ? ['--commit', commit] : []), '--limit', '100', '--json', 'databaseId,headSha,status,conclusion'])) as Run[];
  let mergeBack = mergeBackOf(root, previous);
  if (mergeBack !== null) {
    // A red run at the merge-back itself (a cancel that hid a failed job counts) leaves it to its own run.
    const api = (path: string) => JSON.parse(retryRead(() => command(root, 'gh', ['api', `repos/${repo}/${path}`]))) as unknown;
    const at = api(mainRunsPath(mergeBack.commit));
    const jobs = new Map(cancelledRunIds(at).map(id => [id, api(`actions/runs/${id}/jobs?filter=latest&per_page=100`)]));
    if (mainRunsRed(at, id => jobs.get(id))) mergeBack = null;
  }
  const intendedProof = intended ? mergeBackParent(root, intended) ?? undefined : undefined;
  const candidates = intended ? [...runsAt('success', intended), ...(intendedProof ? runsAt('success', intendedProof) : [])] : runsAt('success');
  const ownGreen = new Set(candidates.map(row => row.headSha));
  const rows: (Run & { proof?: string })[] = candidates.flatMap(row => mergeBack !== null && row.headSha === mergeBack.proof && !ownGreen.has(mergeBack.commit)
    ? [row, { ...row, headSha: mergeBack.commit, proof: row.headSha }] : [row]);
  const green = rows.filter(row => row.conclusion === 'success' && row.status === 'completed' &&
    sha.test(row.headSha) && (!intended || row.headSha === intended) && ancestor(previous, row.headSha) &&
    ancestor(row.headSha, mainRef) && required.every(commit => ancestor(commit, row.headSha)));
  green.sort((a, b) => a.headSha === b.headSha ? b.databaseId - a.databaseId : ancestor(a.headSha, b.headSha) ? 1 : -1);
  // Meta LEAN-RELEASE LR2 (D4): a green main is a cut; its checks run at the steps they guard (notes, prefill).
  const source = green.find(row => provesTrainSource(runView(row.databaseId), row.proof ?? row.headSha));
  if (!source) throw new Error('No eligible green main CI contains the previous release');
  if (source.proof !== undefined) {
    // A merge-back cut is vouched for by its parent: every workflow on that parent must be green too, as repo-kit's cut check
    // asks of a cut with its own runs (it skips them for a --from that has no exact-SHA green run).
    const refusal = mainWorkflowRefusal(JSON.parse(gh(['run', 'list', '-R', repo, '--commit', source.proof, '--limit', '100',
      '--json', 'databaseId,name,event,headBranch,headSha,status,conclusion'])), source.proof);
    if (refusal !== undefined) throw new Error(`The merge-back cut ${source.headSha.slice(0, 10)} rides on ${source.proof.slice(0, 10)}: ${refusal}`);
  }
  // repo-kit's cut check wants exact-SHA green on --from, which a merge-back never has: `--proof` names the green parent it rides on
  // (this train has read the merge-back's content, release-gate.mjs mergeBackParent, and the parent's workflows above).
  const proofArgs = source.proof === undefined ? [] : ['--proof', source.proof];
  if (proofArgs.length > 0 && !readFileSync(join(root, '..', 'repo-kit', 'scripts', 'release-branch.mjs'), 'utf8').includes("'--proof'")) {
    throw new Error(`The cut is a merge-back riding on ${source.proof?.slice(0, 10)}, and repo-kit's release-branch.mjs has no --proof yet: wait for a green main CI on a descendant of ${lastTag}`);
  }
  if (!prepared && Number(git(['rev-list', '--no-merges', '--count', `${cadence.build}..${source.headSha}`])) === 0) {
    throw new Error(`Newest eligible green main has no changes since ${cadence.tag}`);
  }
  if (values['dry-run']) {
    console.log(JSON.stringify({ release: tag, source: source.headSha, mainCi: source.databaseId, prepared, required, stages: TRAIN_STAGES, beside: TRAIN_BESIDE, order: TRAIN_ORDER }));
    return;
  }

  const unlock = pidLock(join(root, '.git', `release-train-${tag}.lock`));
  if (!unlock) throw new Error(`Another train command for ${tag} is active`);
  let unlockStaging: (() => void) | undefined;
  let stagingVerdict: string | undefined;
  let scratch: ReturnType<typeof openReleaseRun> | undefined;
  let evidence: string | undefined;
  let stopObserver: (() => void) | undefined;
  // FER6: the stage a HOLD receipt names when staging's own verdict names none.
  let holdStage = 'preflight';
  // FER12: the stage clock beside the evidence; FER14 reads it.
  const clock = stageClock(timesFile(tag), tag);
  const enter = (name: string) => { holdStage = name; clock.stage(name); };
  try {
    clock.stage(holdStage);
    // Meta FAST-ENGINE-RELEASE FER8: production's inputs are proved before any cut, build, tag or upload, so a missing key
    // or a dead box refuses in seconds instead of an hour in (Jake: "we should have production fail fast if borked").
    const checked = spawnSync(process.execPath, ['src/scripts/release-preflight.mjs', 'production', tag], { cwd: root, encoding: 'utf8', timeout: 60_000 });
    if (checked.status !== 0) {
      const bad = `${checked.stdout}`.split('\n').filter(line => /^(?:MISSING|BROKEN) /u.test(line));
      throw new Error(`Production preflight refused: ${bad.length > 0 ? bad.join('; ') : `${checked.stderr}`.trim() || `exit ${checked.status}`}`);
    }
    // FER17: v0.1.108's hand notes passed every check here and repo-kit refused them at prepare, after local QA. A first cut
    // reads its notes through engine's changelog push guard (v0.1.112's prepare push was refused there; a dry run pushes
    // nothing) and runs repo-kit's dry prepare of them at this cut first (20 s; it pushes nothing).
    if (!prepared) {
      const refused = readFileSync(notes, 'utf8').split('\n').filter(line => line.startsWith('- '))
        .map(line => [line, noteProblem(line.slice(2).trim())]).filter(([, problem]) => problem !== null);
      if (refused.length > 0) throw new Error(`The changelog push guard refuses ${refused.map(([line, problem]) => `"${line}" (${problem})`).join('; ')}`);
      const dry = spawnSync(kit, [tag, '--prepare', '--dry-run', '--from', source.headSha, ...proofArgs, '--notes', notes],
        { cwd: root, encoding: 'utf8', timeout: 300_000, env: { ...process.env, ...(process.env.ASSISTED_BY ? {} : { SKIP_ATTRIB: '1' }) } });
      if (dry.status !== 0) {
        const said = `${dry.stderr}`.split('\n').filter(line => line.trim() !== '' && !/^\s+at /u.test(line)).at(-1) ?? `exit ${dry.status}`;
        throw new Error(`repo-kit's dry prepare refused ${tag} at ${source.headSha.slice(0, 10)}: ${said}`);
      }
    }
    enter('train clone');
    scratch = openReleaseRun(root, 'train');
    const out = scratch.work, saved = join(dirname(scratch.proof), `train-${tag}-${source.headSha.slice(0, 8)}`);
    const legTree = async (at: string, name: string, dir = join(out, name)) => {
      const leg = cutTree(root, at, dir);
      if (!existsSync(join(leg, 'node_modules/.pnpm/lock.yaml'))) {
        await runLogged(leg, join(out, `${name}-install.log`), 'pnpm', ['install', '--frozen-lockfile', '--config.ci=false']);
      }
      return leg;
    };
    evidence = saved;
    mkdirSync(saved, { recursive: true, mode: 0o700 });
    const localDir = localAttemptDir(saved, dir => existsSync(join(dir, 'verdict.json'))
      && localQaGap(read(join(dir, 'verdict.json')) as QaVerdict | undefined, source.headSha, tag) !== undefined);
    // FER32: a lane taking over another's held tag reads that run's passing local QA instead of running it again.
    const elsewhere = existsSync(join(localDir, 'verdict.json')) ? undefined
      : passedLocalQa(dirname(dirname(saved)), basename(saved), file => localQaGap(read(file) as QaVerdict | undefined, source.headSha, tag) === undefined);
    if (elsewhere !== undefined) console.log(`Local QA for ${tag} at ${source.headSha.slice(0, 10)} already passed: ${elsewhere}`);
    const local = elsewhere ?? join(localDir, 'verdict.json');
    let localRun: Promise<Error | undefined> = Promise.resolve(undefined);
    // QA 11-25 row 88: local QA runs from the train's own clone at the cut, never the canonical checkout.
    if (!existsSync(local)) {
      const cut = await legTree(source.headSha, 'cut-tree');
      // QA 11-26 row 92: the staging page reads every pinned zone at the cut's cook, which the staging cook only writes at go-live;
      // v0.1.103 held here when the cook hash moved. Cook the missing indexes first (cook.env holds the scoped cook keys).
      const cookEnv = join(homedir(), '.config', 'wildshard', 'cook.env');
      enter('cook prefill');
      await runLogged(cut, join(out, 'cook-prefill.log'), process.execPath, [
        ...(existsSync(cookEnv) ? [`--env-file=${cookEnv}`] : []), '--import', './src/scripts/bake-loader.mjs',
        'src/scripts/cook-prefill.mjs', `--scratch=${join(out, 'cook-prefill')}`,
      ]);
      // ENGINE-BENCHMARKS EB18 (D6): every pin now has an index at this cut's cook, so its cook seconds are read against the
      // cooks before it, detached: a zone over 25 % slower is a COOK-SLOWER receipt, an Alarm in the session brief (meta
      // scripts/alarms.mjs), never a row and never a hold.
      if (existsSync(join(cut, 'src/scripts/cook-seconds.mjs'))) startDetached(cut, join(out, 'cook-seconds.log'), [
        ...(existsSync(cookEnv) ? [`--env-file=${cookEnv}`] : []), '--import', './src/scripts/bake-loader.mjs', 'src/scripts/cook-seconds.mjs', '--receipt', '--tag', tag,
      ]);
      // Meta FAST-ENGINE-RELEASE FER36: local QA (4.8 to 7.7 minutes) runs beside prepare, the staging page build and the
      // exact CI, which do not read it; the train holds on it before staging: the book upload, npm next or go-live. A local
      // QA hold now burns the prepared version, as a staging hold does. Its own line on the stage clock, beside the train's.
      const beside = stageClock(timesFile(tag), tag);
      beside.stage('local QA');
      localRun = failure((async () => {
        try {
          await runLogged(cut, join(out, 'local.log'), 'bash', [
            'src/scripts/browser-lane.sh', '--max', '20', process.execPath, 'src/scripts/staging-qa.mjs',
            '--local', '--release', tag, '--build', source.headSha, '--out', localDir,
          ], { ...process.env, BROWSER: 'none' });
          const dirt = treeDirt(cut, 'Local QA');
          if (dirt !== undefined) throw new Error(dirt);
        } finally { beside.end(); }
      })());
    } else {
      const gap = localQaGap(read(local) as QaVerdict | undefined, source.headSha, tag);
      if (gap !== undefined) throw new Error(`Local QA refused the cut: ${gap}`);
    }
    const localPassed = async () => {
      const error = await localRun;
      const gap = error === undefined ? localQaGap(read(local) as QaVerdict | undefined, source.headSha, tag) : undefined;
      if (error === undefined && gap === undefined) return;
      holdStage = 'local QA';
      throw error ?? new Error(`Local QA refused the cut: ${gap}`);
    };
    if (!prepared) {
      receipt(lane, `START ${tag} cut from ${source.headSha.slice(0, 10)}, main CI ${source.databaseId}${source.proof === undefined ? '' : ` (the run of ${source.proof.slice(0, 10)}, the merge-back's main-side parent)`}.`);
      enter('prepare');
      // Kept with the evidence: the run's scratch is removed on exit, and a stopped prepare must still say why.
      const prepare = () => runLogged(root, join(saved, 'prepare.log'), kit, [tag, '--prepare', '--from', source.headSha, ...proofArgs, '--notes', notes]);
      try {
        await prepare();
      } catch (error) {
        // J505 (opus-rel86, 11-25): v0.1.93's prepare stopped when its push gate saw the installed inputs change mid-gate
        // (a land refreshed the shared install). That is passing; repo-kit rolls back the half-made branch, so prepare once more.
        if (!gateInputsMoved(readFileSync(join(saved, 'prepare.log'), 'utf8'))) throw error;
        receipt(lane, `NOTE ${tag} prepare's push gate saw its installed inputs move mid-gate; preparing once more.`);
        await prepare();
      }
    }
    const build = git(['rev-parse', branchRef]);
    if (git(['rev-parse', `${build}^`]) !== source.headSha || git(['rev-parse', 'HEAD'], tree) !== build ||
        git(['status', '--porcelain'], tree) !== '') throw new Error('The clean release worktree must match the exact published branch');
    receipt(lane, `NOTE ${tag} prepared at ${build.slice(0, 10)}. The staging book and exact release CI follow.`);

    // FER33: staging is taken before the exact CI, so the train publishes the server book before the CI's signer reads it.
    // J505: a busy staging alias has no say over preparing or proving another release.
    unlockStaging = pidLock(join(root, '.git', 'release-train.lock'));
    const stagingPage = unlockStaging ? await get(`${stage.origin}/version.json`) as Version | null : undefined;
    const liveTag = `v${stagingPage?.clientVersion ?? ''}`;
    if (unlockStaging && tagPattern.test(liveTag) && newer(liveTag, tag)) throw new Error(`Staging already serves newer ${liveTag}`);
    const env = { ...process.env, BROWSER: 'none', E7_RELEASE_SIGNING_KEY: readFileSync(join(homedir(), '.config/wildshard/e7-release-signing.pem'), 'utf8') };
    const pageArgs = [`--env-file=${join(homedir(), '.config/wildshard/cook.env')}`, 'src/scripts/page-release.mjs', 'staging'];
    const deployRoot = join(out, 'deployment');
    const stageTag = `server-staging-${build}`;
    const archiveNames = ['devserver-client.tar.gz', 'preparation-client.tar.gz'];
    const assetList = () => {
      const row = JSON.parse(gh(['release', 'view', stageTag, '-R', repo, '--json', 'isDraft,assets'])) as {isDraft: boolean; assets: Asset[]};
      return row.isDraft ? [] : row.assets;
    };
    const readyAsset = (assets: Asset[], name: string) =>
      assets.find(asset => asset.name === name && asset.state === 'uploaded' && asset.size > 0 && digest.test(asset.digest));
    // FER33: both client archives build beside the exact CI (they waited for it, and the staging cook waits for the
    // preparation client), from the release worktree at the build. A rerun whose release already holds one skips it.
    const buildArchives = async () => {
      let assets: Asset[] = [];
      try { assets = assetList(); } catch { /* The staging release is made by the CI's signer, later. */ }
      for (const name of archiveNames) {
        const archive = join(out, name), preparation = name === archiveNames[1];
        if (readyAsset(assets, name) || existsSync(archive)) continue;
        await runLogged(tree, join(out, 'client-archives.log'), 'python3', [
          'src/scripts/heavy-lane.py', 'build', '--', process.execPath, 'src/scripts/devserver-client.mjs',
          ...(preparation ? ['--kind', 'preparation'] : []), '--out', archive,
        ], { ...process.env, BROWSER: 'none', WS_BUILD_ID: build });
        const version = JSON.parse(command(tree, 'tar', ['-xOzf', archive, './version.json'])) as Version;
        if (version.build !== build || version.clientVersion !== tag.slice(1) || Boolean(version.preparationOnly) !== preparation) {
          throw new Error(`Client archive does not match ${tag}`);
        }
      }
    };
    let builtArchives: Promise<Error | undefined> | undefined;
    let bookTree: string | undefined;
    let observerArmed = false;
    if (unlockStaging) {
      enter('staging book');
      builtArchives = failure(buildArchives());
      // FER34: the stage tree, its page state and built output outlive a held attempt, for every lane on this Mac: a retry
      // reuses the build, upload and check. Only the lane holding staging keeps one; any other tag's or cut's goes.
      const stageHome = join(root, 'tmp', 'release-stage'), kept = join(stageHome, basename(saved));
      mkdirSync(stageHome, { recursive: true });
      for (const name of readdirSync(stageHome)) if (name !== basename(saved)) rmSync(join(stageHome, name), { recursive: true, force: true });
      let leg: string;
      try { leg = await legTree(build, 'stage-tree', kept); }
      catch {
        // A held go-live that left its clone dirty: start that clone again.
        rmSync(kept, { recursive: true, force: true });
        leg = await legTree(build, 'stage-tree', kept);
      }
      bookTree = leg;
      const pageState = () => read(join(leg, 'tmp/page-release', `staging-${build}.json`)) as { build?: { build?: string }; upload?: { build?: string } } | undefined;
      if (stagingPage?.build !== build) {
        let signedBuild: string | undefined;
        try { signedBuild = readPublication(JSON.stringify(await get(stage.release)), RELEASE_PUBLIC_KEY).engineBuild; }
        catch { /* Unreadable: go-live reads it again and says why its observer could not arm. */ }
        // The observer seats its baseline beside the page build; the book waits for it, since the book lets the rooms switch.
        const observer = signedBuild === undefined || signedBuild === build ? undefined : armObserver(leg, join(saved, 'observer.log'), join(deployRoot, 'mmo-observer.json'));
        stopObserver = observer?.stop;
        if (pageState()?.build?.build !== build) await runLogged(leg, join(out, 'staging-build.log'), process.execPath, [...pageArgs, 'build'], env);
        const builtDirt = treeDirt(leg, 'The staging build');
        if (builtDirt !== undefined) throw new Error(builtDirt);
        observerArmed = observer !== undefined && await observer.armed;
        if (observer !== undefined && !observerArmed) {
          observer.stop();
          stopObserver = undefined;
          rmSync(join(deployRoot, 'mmo-observer.json'), { force: true });
          receipt(lane, `NOTE ${tag} the MS9 observer did not arm before the staging book (see ${join(saved, 'observer.log')}); go-live tries its own.`);
        }
        // Packs first (J234): the grid server book and parts, then the page, unaliased. Go-live finds the upload done.
        // FER36: the book lets the CI's signer switch the staging rooms, so local QA passes first.
        await localPassed();
        if (pageState()?.upload?.build !== build) await runLogged(leg, join(out, 'staging-upload.log'), process.execPath, [...pageArgs, 'upload'], env);
        receipt(lane, `NOTE ${tag} staging book and page uploaded for ${build.slice(0, 10)} before the exact release CI's signer reads them.`);
      }
    }
    enter('exact release CI');
    // PLAY-IN-30S TP20 (D2): the phone's 30 s boot cap is read here on the MacBook, once per release, on the client of
    // the main CI the release was cut from. Detached while the train waits on its CI: it logs a RED budget receipt per
    // phone key over the cap and never holds the release (J444). A rerun of the train does not read it again.
    const bootLog = join(saved, 'release-boot.log');
    if (!existsSync(bootLog)) {
      const fd = openSync(bootLog, 'a', 0o600);
      try {
        spawn(process.execPath, [join(root, 'src/scripts/loading-flow/release-boot.mjs'), '--tag', tag, '--ci', String(source.databaseId),
          '--out', join(saved, 'release-boot')], { cwd: root, env: { ...process.env, WS_LANE_NAME: lane }, detached: true, stdio: ['ignore', fd, fd] }).unref();
      } finally { closeSync(fd); }
    }

    const listRelease = () => JSON.parse(gh(['run', 'list', '-R', repo, '--workflow', 'ci.yml', '--branch', branch,
      '--commit', build, '--event', 'push', '--limit', '1', '--json', 'databaseId'])) as { databaseId: number }[];
    let ci = listRelease()[0]?.databaseId;
    for (let poll = 0; ci === undefined && poll < 18; poll++) { await wait(10_000); ci = listRelease()[0]?.databaseId; }
    if (!ci) throw new Error('Exact release CI was not listed');
    // FR6: a release-only build reuses the main CI that proved its cut (source); its own run is the docs lane.
    const releaseCi = await watchRun(ci, join(out, 'release-ci.log'));
    const proved = provesTrainCi(releaseCi, build);
    const reused = !proved && provesReleaseReuse(releaseCi, build, tag, source.headSha, root);
    if (!proved && !reused) {
      throw new Error('Exact release CI did not prove the release build');
    }
    receipt(lane, `DONE ${tag} ${build.slice(0, 10)} exact release CI ${ci} green${reused ? `, reusing main CI ${source.databaseId} at the cut` : ''}.`);
    // FER36: npm next and staging go out only on a passing local QA.
    await localPassed();

    // J505 (opus-rel86, 11-25): npm next needs only an admission (J475's exact green release CI, or the staging
    // candidate's), so a release whose staging waits behind another still reaches npm next.
    const publishNext = async (input: { staging_build: string; staging_qualification: string }, beforeDispatch?: () => Promise<void>) => {
    const publish = join(saved, 'npm-next-run.json');
    const previousRun = read(publish) as {build: string; run?: number} | undefined;
    let run = previousRun?.build === build ? previousRun.run : undefined;
    if (run === undefined) {
      const history = JSON.parse(gh(['run', 'list', '-R', repo, '--workflow', 'npm-publish.yml', '--branch', 'main',
        '--event', 'workflow_dispatch', '--limit', '100', '--json', 'displayTitle,databaseId'])) as { displayTitle: string; databaseId: number }[];
      run = history.find(row => row.displayTitle === `npm next ${build}`)?.databaseId;
    }
    if (run === undefined) {
      if (previousRun) throw new Error('An earlier exact npm dispatch is still unconfirmed in Actions');
      await beforeDispatch?.();
      record(publish, { build });
      const result = gh(['workflow', 'run', 'npm-publish.yml', '-R', repo, '--ref', 'main', '--json'], JSON.stringify(input));
      run = Number(/actions\/runs\/(\d+)/u.exec(result)?.[1]);
      if (!Number.isSafeInteger(run) || run <= 0) throw new Error('Could not confirm the npm next dispatch');
    }
    if (!Number.isSafeInteger(run) || run <= 0) throw new Error('The recorded npm next run is invalid');
    record(publish, { build, run });
    receipt(lane, `NOTE ${tag} npm next run ${run}.`);
    if (!provesNpmNext(await watchRun(run, join(out, 'npm-next.log')), build)) {
      throw new Error(`Actions run ${run} did not prove npm next for this build`);
    }
    // Meta FAST-ENGINE-RELEASE FER7: the run proved the publish; npm's public listing is read detached, as release-boot is,
    // and writes its own DONE or RED npm next receipt. The staging leg no longer waits on it (up to an hour).
    startDetached(root, join(saved, 'npm-next-listing.log'), [join(root, 'src/scripts/npm-next-listing.mjs'), '--tag', tag, '--build', build,
      '--run', String(run), '--out', saved, '--lane', lane]);
    receipt(lane, `NOTE ${tag} npm next run ${run} proved the publish; its public listing is checked detached (npm-next-listing.mjs).`);
    };

    if (!unlockStaging || bookTree === undefined) {
      receipt(lane, `NOTE ${tag} is cut and CI is green. Staging is in use: npm next goes out on the release CI now; rerun this command to stage the same build.`);
      await publishNext(releaseCiAdmission(build, ci));
      process.exitCode = 1;
      return;
    }
    receipt(lane, `NOTE ${tag} starting staging.`);
    enter('staging');
    const stageTree = bookTree;
    const attemptPath = join(saved, 'staging-attempt.json');
    const attempt = (read(attemptPath) as { attempt: number } | undefined)?.attempt ?? 0;
    if (!Number.isSafeInteger(attempt) || attempt < 0) throw new Error('The staging attempt number is invalid');
    const attemptRoot = (id: number) => join(saved, id === 0 ? 'staging' : `staging-${id}`);
    const previousVerdictPath = join(attemptRoot(attempt), 'verdict.json');
    const previousVerdict = read(previousVerdictPath) as Verdict | undefined;
    if (previousVerdict && previousVerdict.build !== build) throw new Error('The prior staging verdict names another build');
    const retry = previousVerdict?.hold === true || (!previousVerdict && existsSync(attemptRoot(attempt)));
    // FER34: go-live keeps the held attempt's passing legs and resumes its tour; a lane taking over reads the newest held
    // attempt any lane kept for this tag and cut.
    const heldPath = previousVerdict?.hold === true ? previousVerdictPath : previousVerdict === undefined
      ? heldStagingAttempt(dirname(dirname(saved)), basename(saved), file => {
        const held = read(file) as Verdict | undefined;
        return held?.build === build && held.hold === true;
      }) : undefined;
    const legsFrom = heldPath === undefined ? [] : [`--legs-from=${heldPath}`];
    if (heldPath !== undefined && heldPath !== previousVerdictPath) receipt(lane, `NOTE ${tag} staging resumes another lane's held attempt ${heldPath}.`);
    const deployEvidence = attemptRoot(attempt + Number(retry));
    record(attemptPath, { attempt: attempt + Number(retry) });
    const pageState = join(stageTree, 'tmp/page-release', `staging-${build}.json`);
    const state = () => read(pageState) as { build?: { build?: string }; 'go-live'?: Alias } | undefined;
    const savedAlias = join(saved, 'staging-alias.json');
    const alias = () => state()?.['go-live'] ?? (read(savedAlias) as Alias | undefined);
    const stageVerdict = join(deployEvidence, 'verdict.json');
    stagingVerdict = stageVerdict;
    let pageDone = existsSync(stageVerdict);
    if (!pageDone && state()?.build?.build !== build) await runLogged(stageTree, join(out, 'staging-build.log'), process.execPath,
      [...pageArgs, 'build'], env);
    const builtDirt = treeDirt(stageTree, 'The staging build');
    if (builtDirt !== undefined) throw new Error(builtDirt);
    const runPage = async () => {
      if (pageDone) return;
      try {
        await runLogged(stageTree, join(out, 'staging.log'), process.execPath,
          [...pageArgs, 'go-live', `--local-qa=${local}`, `--qa-out=${deployRoot}`, ...legsFrom, ...(observerArmed ? ['--observer-armed'] : [])], env);
      } catch (error) {
        const dirt = treeDirt(stageTree, 'Staging go-live');
        throw dirt === undefined ? error : new Error(`${error instanceof Error ? error.message : String(error)}\n${dirt}`);
      } finally {
        pageDone = true;
        stopObserver?.();
        keepReleaseProof(deployRoot, deployEvidence, [
          'verdict.json', 'qualification/leg.json', 'qualification.log', 'live.log', 'zone-entry/zone-entry.json', 'mmo-observer.json',
        ]);
        const live = state()?.['go-live'];
        if (live?.build === build) record(savedAlias, live);
      }
    };
    // Install the rejection handler before waiting on the early npm handoff.
    const pageResult = failure(runPage());

    // An archive the release CI published first: its uploader and the version.json it carries (archiveAccepted).
    const publishedArchive = (name: string): { uploader?: string; version?: unknown } => {
      const release = JSON.parse(gh(['api', `repos/${repo}/releases/tags/${stageTag}`])) as { assets?: { name?: string; uploader?: { login?: string } }[] };
      const uploader = release.assets?.find(asset => asset.name === name)?.uploader?.login;
      const dir = mkdtempSync(join(out, 'published-'));
      try {
        gh(['release', 'download', stageTag, '-R', repo, '-p', name, '-D', dir]);
        const version: unknown = JSON.parse(execFileSync('tar', ['-xOzf', join(dir, name), './version.json'], { encoding: 'utf8' }));
        return { ...(uploader === undefined ? {} : { uploader }), version };
      } finally { rmSync(dir, { recursive: true, force: true }); }
    };
    const clientArchives = async () => {
      const bundle = `engine-server-${build}.tar.gz`;
      let assets: Asset[] = [];
      for (let poll = 0; poll < 60; poll++) {
        try { assets = assetList(); } catch { /* Release CI publication may still be queued. */ }
        if (assets.some(asset => asset.name === bundle && asset.state === 'uploaded')) break;
        if (pageDone) throw new Error('Immutable staging release was not published');
        await wait(15_000);
      }
      const currentTag = git(['ls-remote', '--tags', 'origin', `refs/tags/${stageTag}`, `refs/tags/${stageTag}^{}`]);
      if (!currentTag.split('\n').some(line => line.split(/\s+/u)[0] === build) || !assets.some(asset => asset.name === bundle)) {
        throw new Error('The immutable staging tag and server bundle must match the build');
      }
      const built = await (builtArchives ?? failure(buildArchives()));
      if (built !== undefined) throw built;
      for (const name of archiveNames) {
        if (readyAsset(assets, name)) continue;
        const archive = join(out, name);
        if (!existsSync(archive)) throw new Error(`${name} was not built beside the exact release CI`);
        assets = assetList();
        if (!readyAsset(assets, name)) {
          let uploadedHere = true;
          try { gh(['release', 'upload', stageTag, archive, '-R', repo]); }
          catch { uploadedHere = false; /* The exact release CI's hosted uploader published this archive first. */ }
          // v0.1.123's train held here: GitHub lists a 400 MB asset before its digest, so the first read had none. Wait for a
          // ready asset (uploaded, sized, digested) before judging its bytes.
          assets = assetList();
          for (let poll = 0; poll < assetWaitPolls(uploadedHere) && !readyAsset(assets, name); poll++) { await wait(15_000); assets = assetList(); }
          const ready = readyAsset(assets, name);
          const published = ready === undefined || uploadedHere ? undefined : publishedArchive(name);
          const refused = archiveRefusal(ready, uploadedHere, await sha256(archive), published, { build, version: tag.slice(1), preparation: name === archiveNames[1] });
          if (refused !== undefined) throw new Error(`Could not verify the uploaded ${name}: ${refused}`);
        }
      }
      const verified = archiveNames.map(name => readyAsset(assets, name));
      if (verified.some(asset => asset === undefined)) throw new Error('Both immutable client archives are required');
      record(join(saved, 'author-archives.json'), { stageTag, assets: verified });
      receipt(lane, `DONE ${tag} ${build.slice(0, 10)} immutable staging tag and both client archives verified.`);
    };
    const archives = failure(clientArchives());

    const npmNext = async () => {
      const candidateProof = () => {
        const active = nextAdmission(build, tag, ci, alias(), read(join(deployRoot, ...qualification)) as Leg | undefined);
        if (active) return active;
        for (let id = attempt + Number(retry); id >= 0; id--) {
          const proof = nextAdmission(build, tag, ci, alias(), read(join(attemptRoot(id), ...qualification)) as Leg | undefined);
          if (proof) return proof;
        }
        return undefined;
      };
      let input = candidateProof();
      while (!input) {
        if (pageDone) break;
        await wait(3_000);
        input = candidateProof();
      }
      if (!input) throw new Error('No passing candidate and matching staging alias for npm next');
      const { serial } = JSON.parse(input.staging_qualification) as { serial: number };
      await publishNext(input, async () => {
        await requireSignedAlias(build, tag, serial);
        receipt(lane, `DONE ${tag} staging ${build} rooms/${serial}. Live QA and J451 follow.`);
      });
    };
    const npm = failure(npmNext());
    const failures = (await Promise.all([pageResult, archives, npm])).filter(error => error !== undefined);
    if (failures.length > 0) throw new Error(failures.map(error => error.message).join('\n'));
    const verdict = read(stageVerdict) as Verdict | undefined;
    if (verdict?.build !== build || verdict.status !== 'pass' || verdict.hold !== false) throw new Error(`Staging is held. See ${stageVerdict}`);
    receipt(lane, `DONE FS28 ${tag} staging QA and J451 passed. Delivery evidence in ${saved}.`);
    // FER34: staging passed, so nothing retries from the kept stage tree.
    rmSync(stageTree, { recursive: true, force: true });
  } catch (error) {
    const verdict = stagingVerdict === undefined ? undefined : read(stagingVerdict) as Verdict | undefined;
    const failed = verdict?.deploy?.zoneEntry?.failures?.[0];
    const pair = failed && /^[a-z0-9_-]+$/u.test(failed.from) && /^[a-z0-9_-]+$/u.test(failed.to)
      ? ` ${failed.from} -> ${failed.to}.` : '';
    const message = error instanceof Error ? error.message : String(error);
    // J505: the folder a HOLD names holds its reason and the failed leg's log, before the scratch is removed.
    if (evidence !== undefined) writeHold(evidence, message);
    receipt(lane, holdLine({ tag, stage: holdStage, error: message, pair, ...(evidence === undefined ? {} : { evidence }), ...(verdict === undefined ? {} : { verdict }) }));
    throw error;
  } finally {
    clock.end();
    stopObserver?.();
    // FER33: an archive build still running beside a train that stopped goes with it, before its scratch does.
    if (!stopping.signal.aborted) stopping.abort();
    try { scratch?.close(); }
    finally { unlockStaging?.(); unlock(); }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.once('SIGINT', () => stopping.abort());
  process.once('SIGTERM', () => stopping.abort());
  try { await main(process.argv.slice(2)); }
  catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
