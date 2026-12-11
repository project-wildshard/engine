// FS28: staging npm admission uses only exact CI and alias evidence.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { provesCode } from './ci-proof-jobs.mjs';
import { releaseOnlyParent } from './release-gate.mjs';

export const trainSha = /^[a-f0-9]{40}$/u;
export const trainTag = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;

/** @param {number} id @param {() => Promise<void>} watch
 * @param {(id: number) => import('./release-train-proof.mjs').Run} readRun
 * @param {{ tries?: number, pause?: () => Promise<void> }} [settle] */
export async function watchTrainRun(id, watch, readRun, settle = {}) {
  // The watcher can lose its connection after Actions has finished the run.
  const watchError = await watch().catch((/** @type {unknown} */ error) => error);
  let run = readRun(id);
  // It can also exit while the run is still going: v0.1.114 held at 22:45 UTC on npm next run 46762815736, read
  // in progress, which passed a minute later (meta FAST-ENGINE-RELEASE FER14). Re-read until it completes.
  const { tries = 30, pause = () => new Promise(done => setTimeout(done, 20_000)) } = settle;
  for (let left = tries; left > 0 && run?.databaseId === id && run.status !== 'completed'; left--) {
    await pause();
    run = readRun(id);
  }
  if (run?.databaseId !== id || run.status !== 'completed' || run.conclusion !== 'success') {
    throw new Error(`Actions run ${id} did not prove success`, { cause: watchError });
  }
  return run;
}

/** v0.1.127, v0.1.128 and v0.1.129 held on "the asset never became ready": the train's upload was refused because the exact
 * release CI's hosted uploader was already publishing the 400 MB archive, and the train judged it after five minutes of
 * polls (every 15 s), while GitHub Actions finished it later (v0.1.129: ready at 20:52 Cancun, digested, its own). An
 * archive the train uploaded itself is waited on for five minutes; one the CI owns, for forty.
 * @param {boolean} uploadedHere whether the train's own upload was accepted @returns {number} polls, 15 s apart */
export function assetWaitPolls(uploadedHere) { return uploadedHere ? 20 : 160; }

/** v0.1.124's train held on "Could not verify the uploaded devserver-client.tar.gz": the release CI's hosted uploader had
 * published that archive first, so the train's own upload was refused and the CI's bytes were judged against the train's
 * local build, which is not byte-identical. An archive the train uploaded must match its local bytes. One it did not
 * upload stands only when GitHub Actions uploaded it and its own version.json names this release: the exact build
 * commit, the tag's client version and the archive's kind (the release CI checks the same before its upload). A leftover
 * from any other run or commit, or another uploader, still refuses.
 * @param {{ digest: string } | undefined} ready the archive once uploaded, sized and digested, or undefined
 * @param {boolean} uploadedHere whether the train's own upload was accepted
 * @param {string} localDigest `sha256:<hex>` of the train's local build
 * @param {{ uploader?: string, version?: unknown } | undefined} published who uploaded the asset and its version.json
 * @param {{ build: string, version: string, preparation: boolean }} expected this release */
export function archiveAccepted(ready, uploadedHere, localDigest, published, expected) {
  return archiveRefusal(ready, uploadedHere, localDigest, published, expected) === undefined;
}

/** Why `archiveAccepted` refuses, or undefined when it accepts. v0.1.125's train held on "Could not verify the uploaded
 * devserver-client.tar.gz" with no reason, while the asset on the staging tag was GitHub Actions' and named that release;
 * the hold now says which check failed and what it read. Same arguments as `archiveAccepted`.
 * @param {{ digest: string } | undefined} ready @param {boolean} uploadedHere @param {string} localDigest
 * @param {{ uploader?: string, version?: unknown } | undefined} published
 * @param {{ build: string, version: string, preparation: boolean }} expected @returns {string | undefined} */
export function archiveRefusal(ready, uploadedHere, localDigest, published, expected) {
  if (ready === undefined) return 'the asset never became ready (uploaded, sized and digested) on the staging tag';
  if (uploadedHere) return ready.digest === localDigest ? undefined : `the train uploaded it, but the tag holds ${ready.digest}, not the local build's ${localDigest}`;
  const version = published?.version;
  if (published?.uploader !== 'github-actions[bot]') return `another uploader published it first (${published?.uploader ?? 'unknown'}), not GitHub Actions`;
  if (typeof version !== 'object' || version === null) return 'its version.json could not be read';
  const row = /** @type {{ build?: unknown, clientVersion?: unknown, preparationOnly?: unknown }} */ (version);
  const wrong = [
    row.build === expected.build ? '' : `build ${String(row.build)} (want ${expected.build})`,
    row.clientVersion === expected.version ? '' : `clientVersion ${String(row.clientVersion)} (want ${expected.version})`,
    (row.preparationOnly ?? false) === expected.preparation ? '' : `preparationOnly ${String(row.preparationOnly ?? false)} (want ${String(expected.preparation)})`,
  ].filter(Boolean);
  return wrong.length === 0 ? undefined : `GitHub Actions published it for another release: ${wrong.join(', ')}`;
}

/** @param {import('./release-train-proof.mjs').Run} run @param {string} build */
export function provesNpmNext(run, build) {
  return run.workflowName === 'npm-publish' && run.event === 'workflow_dispatch' &&
    run.headBranch === 'main' && run.displayTitle === `npm next ${build}` &&
    run.jobs.some(job => job.name === 'publish' && job.status === 'completed' && job.conclusion === 'success');
}

/** @param {string} build @param {string} tag @param {number} ci
 * @param {import('./release-train-proof.mjs').Alias} [alias] @param {import('./release-train-proof.mjs').Leg} [candidate] */
export function nextAdmission(build, tag, ci, alias, candidate) {
  const serial = alias?.serial;
  if (!trainSha.test(build) || !trainTag.test(tag) || !Number.isSafeInteger(ci) || ci <= 0 ||
      alias?.build !== build || alias.channel !== 'staging' || typeof serial !== 'number' ||
      !Number.isSafeInteger(serial) || serial <= 0 || candidate?.build !== build ||
      candidate.release !== tag || candidate.kind !== 'candidate' || candidate.status !== 'pass' ||
      candidate.hold !== false || candidate.roomsSerial !== serial ||
      !alias.deployment?.id || alias.deployment.id !== candidate.deploymentId) return undefined;
  return { staging_build: build, staging_qualification: JSON.stringify({ build, serial, j475: { releaseCi: ci } }) };
}

/** FAST-RELEASE FR6: a release branch's ci reuses main's proof of its cut (src/scripts/ci-selection.mjs) when the release
 * commit only stamps the version and adds notes. The train takes that run as proof only when it is green on the exact
 * build with every `tests` share green, and the build is release-only over `cut`, the main commit whose own ci already
 * passed provesTrainCi.
 * @param {import('./release-train-proof.mjs').Run} run @param {string} build @param {string} tag @param {string} cut
 * @param {string} cwd */
export function provesReleaseReuse(run, build, tag, cut, cwd) {
  const tests = run.jobs.filter(job => /^tests(?: \(.+\))?$/u.test(job.name));
  return trainSha.test(cut) && run.headSha === build && run.status === 'completed' && run.conclusion === 'success' &&
    tests.length > 0 && tests.every(job => job.status === 'completed' && job.conclusion === 'success') &&
    releaseOnlyParent(cwd, build, tag) === cut;
}

/** @param {import('./release-train-proof.mjs').Run} run @param {string} build */
export function provesTrainCi(run, build) {
  return run.headSha === build && run.status === 'completed' && run.conclusion === 'success' &&
    provesCode('ci.yml', run.jobs) &&
    ['boundaries', 'nine-ring1-build', 'memory-client-build'].every(name =>
      run.jobs.some(job => job.name === name && job.status === 'completed' && job.conclusion === 'success'));
}

/** Main's qualification dispatch runs the same ci.yml jobs on its own exact commit.
 * @param {import('./release-train-proof.mjs').Run} run @param {string} build */
export function provesTrainSource(run, build) {
  return run.workflowName === 'ci' && run.headBranch === 'main' &&
    (run.event === 'push' || run.event === 'workflow_dispatch') && provesTrainCi(run, build);
}

/** Why repo-kit's prepare would refuse this environment's commit, or undefined. Checked before local QA (opus-rel86,
 *  v0.1.86: the train spent its local QA, then prepare stopped on a missing ASSISTED_BY and removed its log).
 * @param {Record<string, string | undefined>} env @param {boolean} prepared @returns {string | undefined} */
export function attributionGap(env, prepared) {
  if (prepared || env.SKIP_ATTRIB === '1') return undefined;
  return (env.ASSISTED_BY ?? '').trim() !== '' ? undefined
    : 'set ASSISTED_BY=Claude:<model> (or Codex:<model>) for the prepared commit; SKIP_ATTRIB=1 only for a human-only release';
}

/**
 * Meta QA 11-25 row 7 (J505): v0.1.91's train held at 15:48 UTC on one `gh run` call that failed once (quota at 2,756
 * of 5,000, release CI queued), and the whole staging leg had to be rerun. A read-only `gh` call now gets more tries
 * before it holds the train. Meta COOK-READS-MIGRATED CM5: v0.1.121 held at 00:49 UTC 12-04 on three tries in ten seconds
 * (gh answered again two minutes later), so five tries now wait 5, 10, 20 and 40 s: about 75 s of outage rides through.
 * @template T @param {() => T} read @param {{tries?: number, pauseMs?: number, pause?: (ms: number) => void}} [opts]
 * @returns {T}
 */
// The train's tool runner kills a call at 30 s, which a client archive outlives: v0.1.131 to v0.1.138 held five times on
// "Could not run gh release" when the release CI had uploaded the 392 MB devserver archive first and the train downloaded
// it to read its version.json. A `gh release download` or `upload` gets 20 min; every other call keeps 30 s.
export function commandTimeout(file, args) {
  return file === 'gh' && args[0] === 'release' && ['download', 'upload'].includes(args[1] ?? '') ? 20 * 60_000 : 30_000;
}

// The hold names the tool's own last words (CM5: v0.1.121's hold said only "Could not run gh run"), and a call the
// runner killed says it timed out, since a killed tool leaves no stderr.
export function commandFailure(file, args, error, timeoutMs) {
  const stderr = error instanceof Error && 'stderr' in error ? String(error.stderr ?? '').trim().split('\n').at(-1) ?? '' : '';
  const timedOut = error instanceof Error && 'code' in error && error.code === 'ETIMEDOUT';
  const why = stderr !== '' ? stderr.slice(0, 200) : timedOut ? `timed out after ${timeoutMs / 1000} s` : '';
  return `Could not run ${file} ${args[0] ?? ''} from the release checkout${why === '' ? '' : `: ${why}`}`;
}

export function retryRead(read, {tries = 5, pauseMs = 5000, pause = ms => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }} = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return read();
    } catch (error) {
      if (attempt >= tries) throw error;
      pause(pauseMs * 2 ** (attempt - 1));
    }
  }
}

/**
 * Meta QA 11-25 (opus-rel86, J505): a wait on `gh run list --commit <short sha>` matched no run and sat 20 minutes past
 * a green ci (gh filters on the full SHA). Every `--commit` the train passes to gh is a full 40-hex SHA, or it throws.
 * @param {readonly string[]} args @returns {readonly string[]}
 */
export function fullCommitArgs(args) {
  args.forEach((arg, index) => {
    if (arg === '--commit' && !/^[0-9a-f]{40}$/u.test(args[index + 1] ?? '')) {
      throw new Error(`gh --commit needs a full 40-character SHA (git rev-parse first), not ${JSON.stringify(args[index + 1])}`);
    }
  });
  return args;
}

/**
 * Meta QA 11-25 (opus-rel86, J505): npm-publish.yml admits npm next on the exact green release CI alone (J475), yet the
 * train dispatched it only after a staging candidate passed, so a release waiting behind another's staging never reached
 * npm (the SDK waited on it). This is that J475 admission: the build and its release CI run, no staging serial.
 * @param {string} build @param {number} ci @returns {{staging_build: string, staging_qualification: string}}
 */
/** QA 11-25 row 80: a held local QA verdict stays as evidence, and a rerun runs local QA again in the next `local-N`
 * folder; v0.1.93's held phone-leg flake was otherwise read back on every rerun.
 * @param {string} saved @param {(dir: string) => boolean} held @returns {string} */
export function localAttemptDir(saved, held) {
  for (let attempt = 0; ; attempt += 1) {
    const dir = `${saved}/${attempt === 0 ? 'local' : `local-${attempt}`}`;
    if (!held(dir)) return dir;
  }
}

/**
 * Meta FAST-ENGINE-RELEASE FER32: a passing local QA verdict for this tag and cut that another lane's run kept. The
 * evidence folder is per lane (release-qa/<lane>/train-<tag>-<sha8>), so a lane resuming the timer's held tag ran local
 * QA again from scratch (v0.1.112 at 16:40, 5.2 minutes). The newest verdict `passes` accepts, or undefined.
 * @param {string} proofs release-qa/ @param {string} folder `train-<tag>-<sha8>` @param {(file: string) => boolean} passes
 * @returns {string | undefined}
 */
export function passedLocalQa(proofs, folder, passes) {
  /** @type {{file: string, at: number}[]} */ const found = [];
  const list = (/** @type {string} */ dir) => { try { return readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name); } catch { return []; } };
  for (const lane of list(proofs)) {
    const train = join(proofs, lane, folder);
    for (const attempt of list(train).filter(name => /^local(?:-\d+)?$/u.test(name))) {
      const file = join(train, attempt, 'verdict.json');
      if (existsSync(file)) found.push({ file, at: statSync(file).mtimeMs });
    }
  }
  return found.sort((a, b) => b.at - a.at).find(row => passes(row.file))?.file;
}

/**
 * Meta FAST-ENGINE-RELEASE FER34: the newest staging attempt verdict for this tag and cut that any lane's run kept
 * (release-qa/<lane>/train-<tag>-<sha8>/staging[-N]/verdict.json) and `held` accepts. The attempt counter and tour resume
 * were per lane, so a lane taking over the timer's held tag started again from attempt 0 and walked the whole tour.
 * @param {string} proofs release-qa/ @param {string} folder `train-<tag>-<sha8>` @param {(file: string) => boolean} held
 * @returns {string | undefined}
 */
export function heldStagingAttempt(proofs, folder, held) {
  /** @type {{file: string, at: number}[]} */ const found = [];
  const list = (/** @type {string} */ dir) => { try { return readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name); } catch { return []; } };
  for (const lane of list(proofs)) {
    const train = join(proofs, lane, folder);
    for (const attempt of list(train).filter(name => /^staging(?:-\d+)?$/u.test(name))) {
      const file = join(train, attempt, 'verdict.json');
      if (existsSync(file)) found.push({ file, at: statSync(file).mtimeMs });
    }
  }
  return found.sort((a, b) => b.at - a.at).find(row => held(row.file))?.file;
}

export function releaseCiAdmission(build, ci) {
  if (!trainSha.test(build) || !Number.isSafeInteger(ci) || ci <= 0) throw new Error('npm next needs the full build SHA and its release CI run');
  return { staging_build: build, staging_qualification: JSON.stringify({ build, j475: { releaseCi: ci } }) };
}

/** Whether a stopped prepare's log is the push gate seeing its installed inputs change mid-gate (push-proof-cache.mjs),
 * a passing stop that a second prepare clears. @param {string} log @returns {boolean} */
export function gateInputsMoved(log) {
  return /Full proof inputs unavailable; rerun the complete gate|Installed inputs changed during the gate/u.test(log);
}

/** QA 11-25 row 88: every leg the train spawns runs from its own clone at the cut, never the canonical checkout, so a
 * pull, a layout move or another lane's edit there mid-run cannot change the scripts a release runs. Opens, or reopens,
 * the clean `--shared` clone of `root` at `sha` in `dir`, pushing to the canonical checkout's origin.
 * @param {string} root @param {string} sha @param {string} dir @returns {string} */
export function cutTree(root, sha, dir) {
  const git = (/** @type {string[]} */ args, cwd = root) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (!existsSync(dir)) {
    git(['clone', '--quiet', '--shared', '--no-checkout', root, dir]);
    git(['remote', 'set-url', 'origin', git(['remote', 'get-url', 'origin'])], dir);
    git(['checkout', '--quiet', '--detach', sha], dir);
  }
  if (git(['rev-parse', 'HEAD'], dir) !== sha || git(['status', '--porcelain'], dir) !== '') {
    throw new Error(`The train runs its legs only from the clean clone at ${sha.slice(0, 10)}`);
  }
  return dir;
}

/**
 * Meta FAST-ENGINE-RELEASE FER6: a HOLD receipt names its step and the first line of what broke, so the Alarms list
 * names the cause (`HOLD vX.Y.Z train. <step>: <first line>. See <dir>.`). The staging verdict's deploy finding (staging-deploy.mjs
 * records the step it was on and the refusal) wins over the train's own stage; a held signing reads "signed candidate".
 * @param {{tag: string, stage: string, error: string, pair?: string, evidence?: string,
 *   verdict?: {findings?: readonly {scenario?: string, key?: string, severity?: string, text?: string}[]}}} input
 */
export function holdLine({tag, stage, error, pair = '', evidence, verdict}) {
  const finding = verdict?.findings?.find(row => row.key === 'deploy' && (row.severity === 'P0' || row.severity === 'P1') && row.text);
  const step = finding?.scenario ?? stage;
  const first = ((finding?.text ?? error).split('\n').map(line => line.trim()).find(Boolean) ?? 'no message').replace(/\.$/u, '');
  return `HOLD ${tag} train.${pair} ${step}: ${first.length > 240 ? `${first.slice(0, 239)}…` : first}.${evidence === undefined ? '' : ` See ${evidence}.`}`;
}

/** FER12: the staging train's stages, in order; its dry run names them and its clock writes each. */
export const TRAIN_STAGES = Object.freeze(['preflight', 'train clone', 'cook prefill', 'prepare', 'staging book', 'exact release CI', 'staging']);
/** FER36: stages on their own clock line, beside the train's: local QA runs from the cook prefill to the staging book. */
export const TRAIN_BESIDE = Object.freeze(['local QA']);

/** Meta FAST-ENGINE-RELEASE FER33: what the train runs from the cut on, and what runs beside what; its dry run prints it.
 * v0.1.113's release CI started a server-release run before the staging upload published the server book, so it held
 * ("no server book") and go-live dispatched a second (3.5 minutes); the staging cook then waited for the preparation
 * client, which the train built only after the exact CI. */
export const TRAIN_ORDER = Object.freeze([
  'local QA: from the cook prefill on, beside prepare, the staging page build and the exact CI; the train holds on it before the book upload and npm next (FER36)',
  'prepare the release branch (repo-kit)',
  'staging book: the stage clone and staging page build, the MS9 observer armed beside them, then the page upload with the grid server book',
  'client archives: both built beside the exact release CI, uploaded once its signer makes the staging release',
  'exact release CI: its server-release run reads the published book and signs staging',
  'staging go-live: the observer the train armed, candidate QA and the tour, the alias',
]);

/** FER9: the staging train rerun after its tag: say where the release goes next. @param {string} tag */
export const taggedRefusal = tag => `${tag} is already tagged, so its staging train is done: run the production half with `
  + `\`src/scripts/release.sh ${tag} --production\` (it resumes from its ledger), then nothing else; it ends with the merge-back`;

/** Past this a held log keeps only its last HOLD_LOG_BYTES in the copy beside hold.txt (a runaway log, not a whole disk). */
export const HOLD_LOG_BYTES = 32 << 20;

/** J505: a HOLD writes its reason into the folder it points at, with the last lines of each log the reason names; the
 * run's scratch, where those logs live, is removed on exit. v0.1.94's first HOLD pointed at an empty folder and a deleted
 * local.log. Meta WASM-HOST H19: each named log is also copied whole beside hold.txt (`log-<n>-<name>`), since v0.1.126's
 * local QA hold kept 11 lines and the train deleted the rest. @param {string} dir @param {string} reason
 * @returns {string} the hold file */
export function writeHold(dir, reason) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let text = `${reason}\n`, n = 0;
  for (const [, log] of reason.matchAll(/See (\/\S+\.log)\b/gu)) {
    try {
      const bytes = readFileSync(log), copy = join(dir, `log-${String(++n)}-${basename(log)}`);
      writeFileSync(copy, bytes.length > HOLD_LOG_BYTES ? bytes.subarray(bytes.length - HOLD_LOG_BYTES) : bytes, { mode: 0o600 });
      text += `\n--- ${log}, whole in ${copy}, last 200 lines\n${bytes.toString('utf8').split('\n').slice(-200).join('\n')}\n`;
    } catch { text += `\n--- ${log} could not be read\n`; }
  }
  const file = join(dir, 'hold.txt');
  writeFileSync(file, text, { mode: 0o600 });
  return file;
}

/** v0.1.94's 08:09 HOLD (QA 11-25 row 88): staging refused its upload because the train's own clone was dirty, and
 * nothing said which file or which leg. A leg that dirties its clone now holds the train there, naming both.
 * @param {string} tree @param {string} step @returns {string|undefined} why the clone is no longer clean */
export function treeDirt(tree, step) {
  const lines = execFileSync('git', ['status', '--porcelain'], { cwd: tree, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    .split('\n').filter(line => line !== '');
  if (lines.length === 0) return undefined;
  return `${step} left the train's clone at ${tree} dirty (${String(lines.length)}): ${lines.slice(0, 20).join('; ')}`;
}

/**
 * Meta COOK-READS-MIGRATED CM5: v0.1.121's cut run 47228051409 answered `gh run view --json jobs` with HTTP 502 on every try
 * (GitHub's `runs/<id>/jobs` list), while `runs/<id>/attempts/<n>/jobs` answered. A run read through those two REST
 * answers, in `gh run view`'s shape.
 * @param {{id: number, head_sha: string, status: string, conclusion: string | null, name?: string, event?: string,
 *   head_branch?: string, display_title?: string}} run
 * @param {{jobs: {name: string, status: string, conclusion: string | null}[]}} jobs
 * @returns {Run}
 */
export function runFromRest(run, jobs) {
  return {
    databaseId: run.id, headSha: run.head_sha, status: run.status, conclusion: run.conclusion ?? '',
    jobs: jobs.jobs.map(job => ({ name: job.name, status: job.status, conclusion: job.conclusion ?? '' })),
    ...(run.name === undefined ? {} : { workflowName: run.name }), ...(run.event === undefined ? {} : { event: run.event }),
    ...(run.head_branch === undefined ? {} : { headBranch: run.head_branch }),
    ...(run.display_title === undefined ? {} : { displayTitle: run.display_title }),
  };
}

/** Why main's workflows at `sha` are not all green, or undefined: the newest push, schedule or dispatch run of each workflow on main
 * counts, red or still running refuses (the rule of repo-kit's release-cut.mjs mainWorkflowRefusal, which a merge-back cut skips:
 * its `--from` has no exact-SHA run). @param {readonly { databaseId: number, name?: string, event?: string, headBranch?: string,
 * headSha?: string, status?: string, conclusion?: string }[]} rows @param {string} sha @returns {string | undefined} */
export function mainWorkflowRefusal(rows, sha) {
  /** @type {Map<string, (typeof rows)[number]>} */ const latest = new Map();
  for (const row of rows) {
    if (row.headSha !== sha || row.headBranch !== 'main' || !['push', 'schedule', 'workflow_dispatch'].includes(row.event ?? '') || typeof row.name !== 'string') continue;
    const seen = latest.get(row.name);
    if (seen === undefined || row.databaseId > seen.databaseId) latest.set(row.name, row);
  }
  const running = [], red = [];
  for (const [name, row] of [...latest].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    if (row.status !== 'completed') running.push(name);
    else if (!['success', 'skipped', 'neutral'].includes(row.conclusion ?? '')) red.push(`${name} (${row.conclusion})`);
  }
  if (red.length > 0) return `main workflows are red at ${sha.slice(0, 12)}: ${red.join(', ')}; fix main forward before cutting`;
  if (running.length > 0) return `main workflows still run at ${sha.slice(0, 12)}: ${running.join(', ')}; wait for them before cutting`;
  return undefined;
}

/** release-now.mjs `--cut=<sha>` (meta WASM-HOST H19): the named green main commit an unprepared train must cut, or undefined
 *  for the newest. A prepared tag's own commit always wins over it. @param {NodeJS.ProcessEnv} env @returns {string | undefined} */
export function trainCut(env) {
  const cut = env.WS_RELEASE_CUT?.trim();
  if (cut === undefined || cut === '') return undefined;
  if (!/^[0-9a-f]{40}$/u.test(cut)) throw new Error('WS_RELEASE_CUT is a full 40-character commit SHA');
  return cut;
}

/** Why a logged train step stopped, for the HOLD line and receipt. v0.1.126's hold said only "node did not finish", which read as
 *  a timeout: its cook prefill had cooked 36 heads for 39 minutes and exited 1 on a refusal, which only hold.txt held. The
 *  line names the exit code or signal and the log's last error line. @param {string} file @param {string} log
 *  @param {number | null} code @param {string | null} signal @param {string} text the log's contents @returns {string} */
export function stepFailure(file, log, code, signal, text) {
  const how = signal !== null ? `was stopped by ${signal}` : `exited ${String(code)}`;
  const lines = text.split('\n').map(line => line.trim()).filter(line => line !== '');
  const said = [...lines].reverse().find(line => /^(?:[A-Za-z]*Error|HOLD|FAIL)\b/u.test(line)) ?? lines.at(-1);
  return `${basename(file)} ${how}${said === undefined ? '' : `: ${said.slice(0, 300)}`}. See ${log}`;
}
