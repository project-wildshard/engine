// J434: stage the checked build, exercise the existing proofs and write one deploy decision.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve as absolute } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { readPublication } from '../server-release/sign.mjs';
import { worstFirst } from '../staging-smoke/checks.mjs';
import { CHANNELS, RELEASE_PUBLIC_KEY, RefusedError, localQaGap, qaGap, zoneEntryGap } from './flow.mjs';

/** @typedef {{deploymentId?: string, serial?: number}} Place */
/**
 * Meta FAST-ENGINE-RELEASE FER34: what a held attempt's legs leave this attempt, on the same Worker deployment and signed
 * rooms serial. A passing candidate QA or tour is kept; a tour held on crossings resumes them. v0.1.112's attempt 4 walked
 * the whole tour (12.6 minutes) after attempt 3's had passed, and attempt 3 ran all of candidate QA after attempt 2's passed.
 * @param {any} prior the held attempt's verdict.json @param {string} build @param {Place} place
 * @returns {{qa?: DeploymentQa, tour?: import('./flow.mjs').ZoneEntryProof, resumeTour: boolean}}
 */
export function keptLegs(prior, build, place) {
  const there = prior?.build === build && place.deploymentId !== undefined && place.serial !== undefined &&
    prior?.deploy?.candidate?.deploymentId === place.deploymentId && prior.deploy.candidate.serial === place.serial;
  if (!there) return { resumeTour: false };
  const qa = prior.deploy.qualification, tour = prior.deploy.zoneEntry;
  const qaKept = qaGap(qa, build) === undefined && qa?.kind === 'candidate' && qa.deploymentId === place.deploymentId && qa.roomsSerial === place.serial;
  const tourKept = zoneEntryGap(tour, build) === undefined;
  const resumeTour = !tourKept && tour?.build === build && tour.mode === 'smoke' && tour.pass === false;
  return { ...(qaKept ? { qa } : {}), ...(tourKept ? { tour } : {}), resumeTour };
}
import { keepReleaseProof, openReleaseRun } from '../release-run.mjs';
import { remoteCandidateQa, remoteLeg } from '../remote-candidate-qa.mjs';

const stage = CHANNELS.staging;
const scripts = absolute(import.meta.dirname, '..');
// The repository root: the lean move (f928fdae2) put scripts in src/scripts, and `scripts/..` became src/, so v0.1.94's
// deploy scratch landed in an unignored src/tmp/ and staging refused its dirty release clone (QA 11-25 row 88).
export const toolsRoot = absolute(scripts, '..', '..');
const observerFile = 'mmo-observer.json';
/** @typedef {import('./flow.mjs').QaVerdict & {findings?: readonly import('../staging-smoke/checks.mjs').Finding[]}} DeploymentQa */
/** @typedef {{status?:string,reason?:string,continuity?:string,to?:{build?:string,serial?:number}}} Observation */
const read = (/** @type {string} */ path) => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
const write = (/** @type {string} */ path, /** @type {unknown} */ body) => writeFileSync(path, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600 });

/** A retry after a harness kept sending the retired wire can resume from an owned, exact capture.
 * @param {string} root @param {string} path @param {Observation|undefined} observed @returns {Observation|undefined} */
function resumedObservation(root, path, observed) {
  if (observed?.reason !== 'reconnect-budget' || !existsSync(path)) return observed;
  const recovery = read(join(root, 'mmo-reload.json'));
  /** @type {{moved:boolean,laterCheckpoint:boolean,sameShard:boolean,ledgerKept:boolean,coinsKept:boolean}[]|undefined} */
  const comparisons = recovery?.recovery?.comparisons;
  const prior = createHash('sha256').update(readFileSync(path)).digest('hex');
  if (recovery?.recovery?.baselineSha256 !== prior || recovery?.recovery?.kind !== 'exact-client-after-reload' ||
    observed.to?.build !== recovery.recovery.clientBuild || observed.to?.serial !== recovery.to?.serial ||
    !Array.isArray(comparisons) || comparisons.length !== 2 ||
    !comparisons.every(row => row.moved && row.laterCheckpoint && row.sameShard && row.ledgerKept && row.coinsKept)) return observed;
  return recovery;
}

/** @param {{ file: string, args: string[], cwd: string, out: string, name: string, observe?: (row: {phase?:string,report?:string}) => void }} job */
function start({ file, args, cwd, out, name, observe }) {
  const log = openSync(join(out, `${name}.log`), 'w', 0o600);
  const child = spawn(file, args, { cwd, env: { ...process.env, BROWSER: 'none' }, stdio: ['ignore', 'pipe', log] });
  if (child.stdout === null) {
    child.kill();
    closeSync(log);
    throw new Error(`Could not open ${name}'s output`);
  }
  const lines = createInterface({ input: child.stdout });
  /** @type {unknown} */ let failure;
  child.once('error', error => { failure = error; });
  lines.on('line', line => {
    writeSync(log, `${line}\n`);
    if (observe !== undefined && line.startsWith('{')) {
      try { observe(JSON.parse(line)); } catch { /* Unstructured output remains in the log. */ }
    }
  });
  /** @type {Promise<number|null>} */
  const done = new Promise(resolve => {
    child.once('close', code => { lines.close(); closeSync(log); resolve(failure === undefined ? code : null); });
  });
  return { done, stop: () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM'); } };
}

/** @param {{ root:string, out:string, shared:string }} options */
function observeMove({ root, out, shared }) {
  /** @type {((value: boolean) => void) | undefined} */ let ready;
  /** @type {Promise<boolean>} */
  const baseline = new Promise(resolve => { ready = resolve; });
  const job = start({ file: process.execPath, args: ['--import', join(scripts, 'bake-loader.mjs'),
    join(scripts, 'mmo-release-observer.mjs'), 'staging', '--seconds', '3600', '--work-dir', shared], cwd: toolsRoot, out, name: 'mmo',
    observe: row => {
      if (row.phase === 'baseline-playing') ready?.(true);
      if (typeof row.report === 'string' && absolute(row.report).startsWith(`${shared}/`)) {
        const report = read(row.report);
        if (report !== undefined) write(join(root, observerFile), report);
      }
    } });
  return { ...job, baseline: async () => {
    const controller = new AbortController();
    try {
      const armed = await Promise.race([baseline, job.done.then(() => false), delay(240_000, false, { signal: controller.signal })]);
      if (!armed) throw new RefusedError('The MMO observer did not seat both baseline bots with durable checkpoints');
    } finally { controller.abort(); }
  } };
}

/** Keep the child's output before the run scratch is closed.
 * @param {{work:string, proof:string, name:string, code:number|null, log:(line:string)=>void}} options */
export function finishQaLeg({work, proof, name, code, log}) {
  const logFile = `${name}.log`;
  keepReleaseProof(work, proof, [logFile]);
  const path = join(work, name, 'verdict.json'), result = read(path);
  if (result === undefined || (code !== 0 && result.hold !== true)) {
    const saved = join(proof, logFile);
    log(`${name} exited ${code ?? 'without a status'} (${saved})`);
    const tail = readFileSync(saved, 'utf8').trimEnd().split('\n').slice(-12).join('\n').slice(-3000);
    if (tail !== '') log(tail);
    throw new RefusedError(`${name} did not produce its QA verdict`);
  }
  renameSync(path, join(work, name, 'leg.json'));
  return result;
}

/** @param {{ root:string, out:string, proof:string, build:string, release:string, name:string, candidate?:string, deploy:boolean, log:(line:string)=>void }} options */
async function runQa({ root, out, proof, build, release, name, candidate, deploy, log }) {
  const dir = join(out, name);
  const job = start({ file: 'bash', args: [join(scripts, 'browser-lane.sh'), '--max', '20', process.execPath,
    join(scripts, 'staging-qa.mjs'), '--root', root, '--build', build, '--release', release, '--out', dir,
    ...(candidate === undefined ? ['--url', stage.origin] : ['--candidate', candidate]), ...(deploy ? ['--deploy-checks'] : [])],
  cwd: toolsRoot, out, name });
  return finishQaLeg({work: out, proof, name, code: await job.done, log});
}

/**
 * Lane remote-qa (draft): the candidate QA leg on a hosted Mac (WS_REMOTE_CANDIDATE_QA=1, src/scripts/remote-candidate-qa.mjs).
 * The remote verdict lands where runQa's would, and finishQaLeg keeps it the same way.
 * @param {{ root:string, out:string, proof:string, build:string, release:string, name:string, log:(line:string)=>void }} options
 */
async function runRemoteQa({ root, out, proof, build, release, name, log }) {
  const verdict = await remoteLeg({ leg: 'qualification', root, build, release, dir: join(out, name), logFile: join(out, `${name}.log`), log });
  if (verdict.problem !== undefined) {
    keepReleaseProof(out, proof, [`${name}.log`]);
    return verdict;
  }
  return finishQaLeg({ work: out, proof, name, code: verdict.hold === false ? 0 : 1, log });
}

/**
 * Why a zone-entry tour ended without a verdict: its exit and the last lines it printed (meta FAST-ENGINE-RELEASE FER14).
 * @param {number|null} code @param {string} log @returns {string}
 */
export function tourDied(code, log) {
  const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').map(line => line.trim()).filter(line => line !== '') : [];
  const said = lines.findLast(line => line.startsWith('HOLD zone-entry:') || line.startsWith('browser-lane:') || line.startsWith('Warning:'));
  const tail = (said ?? lines.at(-1) ?? 'no output').slice(0, 240);
  return `The zone-entry tour ${code === null ? 'could not start' : `exited ${code} without a verdict`}: ${tail}`;
}

/** @param {string} out @param {string} build @param {string} [resume] @param {{root:string, url:string}} [candidate]
 * @returns {Promise<import('./flow.mjs').ZoneEntryProof | undefined>} */
async function runZoneEntry(out, build, resume, candidate) {
  const dir = join(out, 'zone-entry');
  const job = start({file:'bash', args:[join(scripts, 'browser-lane.sh'), '--max', '120', process.execPath,
    join(scripts, 'zone-entry-tour.mjs'), `--out=${dir}`, `--expected-build=${build}`,
    ...(candidate === undefined ? [] : [`--candidate=${candidate.url}`, `--root=${candidate.root}`]),
    ...(resume === undefined ? [] : [`--zone-entry-resume=${resume}`])], cwd:toolsRoot, out, name:'zone-entry'});
  const code = await job.done, proof = read(join(dir, 'zone-entry.json'));
  // FER14: a tour that dies without a verdict says how, from its own log; it used to name a made-up first leg.
  if (code !== 0 && proof?.failure === undefined) throw new Error(tourDied(code, join(out, 'zone-entry.log')));
  return proof;
}

/** Whether go-live runs candidate QA and the zone-entry tour one after the other (`WS_QA_SERIAL=1`) instead of side by side
 * (the default, FER7). For a release Mac on a slow link: the parallel legs split it and a large zone's spawn download misses 90 s.
 * @param {NodeJS.ProcessEnv} [env] @returns {boolean} */
export const qaSerial = (env = process.env) => env.WS_QA_SERIAL === '1';

/**
 * Meta LEAN-RELEASE LR5 (D6): a staging leg that fails (candidate QA, the tour's crossings, the live smoke) runs once more in
 * place before the train holds. A retry that passes writes `FLAKE vX.Y.Z <leg>: <first error>`, which the weekly release
 * report counts; a second failure is the leg's answer. `run(attempt)` is called with 1, then 2.
 * @template T
 * @param {{leg:string, release:string, run:(attempt:number) => Promise<T>, problem:(value:T|undefined) => string|undefined,
 *   flake:(line:string) => void, log:(line:string) => void}} input
 * @returns {Promise<T>}
 */
export async function retryLeg({leg, release, run, problem, flake, log}) {
  /** @type {string|undefined} */ let first;
  try {
    const value = await run(1);
    first = problem(value);
    if (first === undefined) return value;
  } catch (error) { first = error instanceof Error ? error.message : String(error); }
  const why = first.split('\n').map(line => line.trim()).find(line => line !== '')?.slice(0, 160) ?? 'failed';
  log(`LR5: ${leg} failed once (${why}); running it once more before the train holds`);
  const value = await run(2);
  if (problem(value) === undefined) flake(`FLAKE ${release} ${leg}: ${why}`);
  return value;
}

/** The FLAKE receipt, as the lane running the release. @param {string} line */
export function flakeReceipt(line) {
  const file = process.env.WS_RECEIPTS_LOG ?? join(homedir(), '.cache/wildshard/lane-receipts.log');
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${new Date().toISOString().slice(11, 16)} UTC ${process.env.WS_LANE_NAME || 'release'} ${line} (meta LEAN-RELEASE LR5)\n`);
}

/**
 * Meta FAST-ENGINE-RELEASE FER7: candidate QA and the zone-entry tour walk the candidate at the same time (the tour used to
 * follow the live smoke, after the alias); the alias moves only after both pass. Saves the shorter leg, about 12 minutes.
 * @template Q, T
 * @param {{build:string, qa:() => Promise<Q>, tour:() => Promise<T>, qaProblem:(qa:Q|undefined) => string|undefined,
 *   tourProblem:(tour:T|undefined) => string|undefined, serial?:boolean}} legs  `serial`: one leg after the other (qaSerial)
 * @returns {Promise<{qa?:Q, tour?:T, problem?:string, step?:'deploy smoke'|'zone entry'}>}
 */
export async function candidateLegs({qa, tour, qaProblem, tourProblem, serial = qaSerial()}) {
  // WS_QA_SERIAL=1: the tour starts after candidate QA ends, so a slow link carries one leg's downloads at a time. Both still
  // run and judge exactly as in parallel; only the wall time grows.
  const [qaRun, tourRun] = serial ? [(await Promise.allSettled([qa()]))[0], (await Promise.allSettled([tour()]))[0]]
    : await Promise.allSettled([qa(), tour()]);
  const why = (/** @type {unknown} */ error) => (error instanceof Error ? error.message : String(error));
  const qaValue = qaRun.status === 'fulfilled' ? qaRun.value : undefined, tourValue = tourRun.status === 'fulfilled' ? tourRun.value : undefined;
  const values = {...(qaValue === undefined ? {} : {qa: qaValue}), ...(tourValue === undefined ? {} : {tour: tourValue})};
  const qaGapNow = qaRun.status === 'rejected' ? why(qaRun.reason) : qaProblem(qaValue);
  if (qaGapNow !== undefined) return {...values, problem: qaGapNow, step: 'deploy smoke'};
  const tourGap = tourRun.status === 'rejected' ? why(tourRun.reason) : tourProblem(tourValue);
  if (tourGap !== undefined) return {...values, problem: tourGap, step: 'zone entry'};
  return values;
}

/** @param {{ root:string, build:string, release:string, source:string, out:string, observerProof?:string, zoneEntryResume?:string,
 * localQa?:import('./flow.mjs').QaVerdict, readState:() => any, get:(url:string) => Promise<any>,
 * phase:(name:import('./flow.mjs').Phase, qa?:import('./flow.mjs').QaVerdict) => Promise<unknown>, log:(line:string)=>void,
 * waitPacks?:() => Promise<void>, observerArmed?:boolean, legsFrom?:string, flake?:(line:string) => void }} opts
 * `observerArmed`: the release train armed the MS9 observer before it published the build's server book (meta
 * FAST-ENGINE-RELEASE FER33), and its report lands at `<out>/mmo-observer.json`; go-live arms no second one.
 * `legsFrom`: a held attempt's verdict.json; its passing legs on the same deployment and rooms serial are kept (FER34). */
export async function deployStaging({ root, build, release, source, out, observerProof, zoneEntryResume, localQa, readState, get, phase, log, waitPacks, observerArmed = false, legsFrom, flake = flakeReceipt }) {
  const reportPath = join(out, 'verdict.json');
  if (existsSync(reportPath)) throw new RefusedError('Choose a fresh staging deploy evidence directory');
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const scratch = openReleaseRun(toolsRoot, 'deploy');
  const work = scratch.work, shared = join(work, 'observer');
  const observedPath = join(out, observerFile);
  /** @type {ReturnType<typeof observeMove>|undefined} */ let running;
  /** @type {DeploymentQa|undefined} */ let qa;
  /** @type {DeploymentQa|undefined} */ let live;
  /** @type {import('./flow.mjs').ZoneEntryProof|undefined} */ let zoneEntry;
  /** @type {Observation|undefined} */ let observation;
  /** @type {Place|undefined} */ let place;
  let aliasMoved = false;
  let step = 'local QA';
  /** @type {import('../staging-smoke/checks.mjs').Finding|undefined} */ let observerNote;
  const noteObserver = (/** @type {string} */ key, /** @type {string} */ text) => {
    observerNote = {scenario: 'MMO observer', key, severity: 'P2', source: 'check', text};
    log(`MS9 NOTE ${text}`);
  };
  const record = (/** @type {string|undefined} */ problem) => {
    /** @type {import('../staging-smoke/checks.mjs').Finding[]} */
    const findings = [...(qa?.findings ?? []), ...(live?.findings ?? [])];
    if (observerNote !== undefined) findings.push(observerNote);
    if (problem !== undefined) findings.push({ scenario: step, key: 'deploy', severity: 'P1', source: 'check', text: problem });
    findings.sort(worstFirst);
    const hold = findings.some(row => row.severity === 'P0' || row.severity === 'P1');
    write(reportPath, { ...(live ?? qa), build, release, status: hold ? 'hold' : 'pass', hold, worst: findings[0]?.severity ?? 'none', findings,
      aliasMoved,
      deploy: { local: localQa?.build, qualification: qa, live, observation, zoneEntry, ...(place === undefined ? {} : { candidate: place }) } });
  };
  try {
    const gap = localQaGap(localQa, source, release);
    if (gap !== undefined) throw new RefusedError(`staging go-live needs --local-qa=<verdict.json>: ${gap}`);
    const page = await get(`${stage.origin}/version.json`), alreadyLive = page.build === build;
    if (!alreadyLive && zoneEntryResume !== undefined) throw new RefusedError('A zone-entry resume requires the build already live on staging');
    try {
      observation = read((alreadyLive ? observerProof : undefined) ?? observedPath);
      if (!alreadyLive && observation === undefined && !observerArmed) {
        const signed = readPublication(JSON.stringify(await get(stage.release)), RELEASE_PUBLIC_KEY);
        if (signed.engineBuild === build) {
          noteObserver('rooms-already-switched', 'Signed rooms already changed before the observer could seat its baseline.');
        } else {
          running = observeMove({ root: out, out: work, shared });
          await running.baseline();
        }
      }
    } catch (error) {
      // Say why, and keep the observer's log: its scratch goes with this run (QA 11-25 row 120 hid for a day behind a bare note).
      const why = read(observedPath)?.reason ?? (error instanceof Error ? error.message : String(error));
      keepReleaseProof(work, out, ['mmo.log']);
      noteObserver('baseline-unavailable', `The staging observer could not arm or read its baseline (${why}; mmo.log kept).`);
    }
    if (!alreadyLive) {
      step = 'page upload';
      if (readState().upload === undefined) await phase('upload');
      step = 'signed candidate';
      // FER34: a retry keeps the held attempt's check while the rooms still serve its signed serial.
      let stale = false;
      if (legsFrom !== undefined && readState().check !== undefined) {
        try { stale = (await get(stage.health)).serial !== readState().check.serial; } catch { stale = true; }
      }
      if (readState().check === undefined || stale) {
        const signed = readPublication(JSON.stringify(await get(stage.release)), RELEASE_PUBLIC_KEY);
        if (signed.engineBuild !== build) {
          const signer = start({file: 'gh', args: ['workflow', 'run', 'server-release.yml', '--ref', 'main', '-f', `build=${build}`], cwd: root, out: work, name: 'sign'});
          await signer.done; // The exact hosted-CI admission also invokes the signer automatically.
        }
        await phase('check');
      }
    }
    // FR-A19: never tour a build mid-recook (v0.1.89 and v0.1.90 held on 404 packs); wait, bounded, for every staging head.
    if (waitPacks !== undefined) {
      step = 'packs';
      await waitPacks();
    }
    step = 'deploy smoke';
    const candidate = alreadyLive ? undefined : readState().check.deployment.url;
    // Lane remote-qa (draft): off unless the lane sets WS_REMOTE_CANDIDATE_QA=1; only the candidate legs move, never the live smoke.
    const remote = candidate !== undefined && remoteCandidateQa(process.env);
    if (remote) log(`remote-qa: candidate QA and the zone-entry tour run on ${process.env.WS_REMOTE_CANDIDATE_QA_REF || 'main'}'s release-candidate-qa.yml`);
    if (!alreadyLive) place = { deploymentId: readState().check.deployment.id, serial: readState().check.serial };
    const prior = legsFrom === undefined ? undefined : read(legsFrom), priorTour = prior?.deploy?.zoneEntry;
    // Already live: the tour walks the live page, so only its held crossings carry over.
    const kept = place !== undefined ? keptLegs(prior, build, place)
      : { resumeTour: prior?.build === build && priorTour?.build === build && priorTour.mode === 'smoke' && priorTour.pass === false };
    if (kept.qa !== undefined) log(`FER34 keeps the held attempt's passing candidate QA on ${place?.deploymentId} rooms/${place?.serial}`);
    if (kept.tour !== undefined) log(`FER34 keeps the held attempt's passing zone-entry tour on ${place?.deploymentId} rooms/${place?.serial}`);
    if (kept.resumeTour) log(`FER34 resumes the held attempt's tour crossings on ${place?.deploymentId} rooms/${place?.serial}`);
    const legs = await candidateLegs({ build,
      qa: async () => {
        if (kept.qa !== undefined) {
          mkdirSync(join(out, 'qualification'), { recursive: true });
          write(join(out, 'qualification', 'leg.json'), kept.qa);
          return kept.qa;
        }
        const verdict = await retryLeg({ leg: 'candidate QA', release, flake, log, problem: value => qaGap(value, build), run: () => {
          rmSync(join(work, 'qualification'), { recursive: true, force: true });
          if (remote) return runRemoteQa({ root, build, release, out: work, proof: out, log, name: 'qualification' });
          return runQa({ root, build, release, out: work, proof: out, log, name: 'qualification', ...(candidate === undefined ? {} : { candidate }), deploy: true });
        } });
        keepReleaseProof(work, out, ['qualification/leg.json']);
        return verdict;
      },
      tour: async () => {
        // LR5: a held tour's retry resumes its failed crossings from the first run's proof, as FER34 resumes a held attempt.
        const firstProof = join(work, 'zone-entry-first.json');
        if (kept.tour === undefined) return retryLeg({ leg: 'zone entry', release, flake, log, problem: proof => zoneEntryGap(proof, build), run: attempt => {
          const held = join(work, 'zone-entry', 'zone-entry.json');
          const resume = attempt === 1 ? zoneEntryResume ?? (kept.resumeTour ? legsFrom : undefined)
            : existsSync(held) && read(held)?.failure !== undefined ? (renameSync(held, firstProof), firstProof) : undefined;
          if (attempt > 1) rmSync(join(work, 'zone-entry'), { recursive: true, force: true });
          // remote-qa: a remote tour walks every crossing (no resume input), stricter than a resume, never looser
          if (remote) return remoteLeg({ leg: 'zone-entry', root, build, release, dir: join(work, 'zone-entry'), logFile: join(work, 'zone-entry.log'), log });
          return runZoneEntry(work, build, resume, candidate === undefined ? undefined : { root, url: candidate });
        } });
        mkdirSync(join(work, 'zone-entry'), { recursive: true });
        write(join(work, 'zone-entry', 'zone-entry.json'), kept.tour);
        return kept.tour;
      },
      qaProblem: verdict => qaGap(verdict, build), tourProblem: proof => zoneEntryGap(proof, build) });
    qa = legs.qa;
    zoneEntry = legs.tour;
    if (legs.problem !== undefined) { step = legs.step ?? step; throw new RefusedError(legs.problem); }
    const serial = alreadyLive ? (await get(stage.health)).serial : readState().check.serial;
    /** @type {string|undefined} */ let liveProblem;
    if (!alreadyLive) {
      step = 'alias';
      await phase('go-live', qa);
      aliasMoved = true;
      step = 'live smoke';
      try {
        live = await retryLeg({ leg: 'live smoke', release, flake, log, problem: value => qaGap(value, build), run: () => {
          rmSync(join(work, 'live'), { recursive: true, force: true });
          return runQa({ root, build, release, out: work, proof: out, log, name: 'live', deploy: false });
        } });
        liveProblem = qaGap(live, build);
      } catch (error) {
        liveProblem = error instanceof RefusedError ? error.message : 'Live M3 did not complete';
      }
    }
    try {
      observation ??= read(observedPath);
      observation = resumedObservation(out, observedPath, observation);
      const exact = observation?.to?.build === build && observation.to.serial === serial;
      if (exact && observation?.status === 'observed' && observation.continuity === 'restored') {
        observerNote = undefined;
      } else if (exact && observation?.continuity === 'lost') {
        noteObserver('checkpoint-progress-lost', 'MS9 observed lost checkpoint progress after the staging rooms changed.');
      } else if (exact && observation?.status === 'inconclusive' && observation.reason === 'checkpoint-progress-changed') {
        noteObserver('checkpoint-progress-changed', 'Both observers returned with newer saves and retained coins and ledger. A progress hash changed between the captures.');
      } else if (observerNote === undefined) {
        noteObserver('continuity-unverified', 'MS9 did not verify checkpoint continuity for the signed staging rooms.');
      }
    } catch {
      noteObserver('report-unavailable', 'The staging observer report could not be read.');
    }
    if (liveProblem !== undefined) { step = 'live smoke'; throw new RefusedError(liveProblem); }
    record(undefined);
    log(`staging go-live PASS ${release} ${build.slice(0,8)} rooms/${serial} (${reportPath})`);
  } catch (error) {
    if (step === 'alias' && !aliasMoved) aliasMoved = (await get(`${stage.origin}/version.json`).catch(() => undefined))?.build === build;
    record(error instanceof RefusedError ? error.message : `${step} failed`);
    log(`staging go-live HOLD ${release} ${build.slice(0,8)} (${reportPath})`);
    throw error;
  } finally {
    try {
      running?.stop();
      await running?.done;
      keepReleaseProof(work, out, ['live/leg.json', 'zone-entry/zone-entry.json', 'zone-entry.log']);
    } finally { scratch.close(); }
  }
}
