#!/usr/bin/env node
// The one release command (meta LEAN-RELEASE LR1, D1; Jake 12-02: "dont auto release, agents can release when they want
// to release"). No timer: a lane with a landed ship row runs it. It cuts the newest eligible green main CI run that carries
// commits since the last cut and runs the whole train in one go, holding release.lock: staging (cut, QA, staging go-live,
// npm next), the tag, production page, Doctor, placed-zone flip, cook, merge-back (which nudges the plans whose Ship rows it
// carries, and whose npm-final.mjs checks npm latest detached: meta FAST-ENGINE-RELEASE FER1, FER37). It refuses when a
// release holds the lock, the last cut is under an hour old (release-due.mjs), or main has nothing new or no green full
// CI; a merge-back that only stamps the last release over a green main commit counts as that commit's run (see eligibleGreen,
// release-gate.mjs mergeBackParent, docs/server-release.md "The merge-back is green by its parent"), so a release never
// waits for a fresh CI on its own merge-back. An on-demand release has no hours: it starts at any hour (meta LEAN-RELEASE D12;
// Jake 2026-12-10: "Ok the timer is off and it's on demand so we can nuke the 10pm to 8am quiet period for on demand, and
// keep it for timers"). The 08:00
// to 22:00 Cancún window binds only a timer-driven run (`decide({ timer: true })`); nothing in this repo schedules one
// today. A step that fails writes `<lane> HOLD vX.Y.Z train. ...`; the lane that ran it fixes the hold inside the release
// and runs this again, which resumes the prepared tag (Jake 11-30, FER26).
//
//   WS_LANE_NAME=<lane> node src/scripts/release-now.mjs [--dry-run]   the decision and the train's steps; runs nothing
//   WS_LANE_NAME=<lane> node src/scripts/release-now.mjs --live        decide, and when it may, run the train
//   ... --cut=<full sha>   cut that green main commit instead of the newest (a bridge release; parseCut)
//   WS_REMOTE_CANDIDATE_QA=1 ...   draft (lane remote-qa), off by default: staging go-live runs its candidate legs on a hosted
//                          Mac and reads their verdicts (src/scripts/remote-candidate-qa.mjs); the environment passes through
//
// Production needs inputs the train leaves behind or the Mac holds: the staging go-live verdict (newest verdict.json
// under the train's proof folder), the release signing key for the production page build (E7_RELEASE_SIGNING_KEY, else
// ~/.config/wildshard/e7-release-signing.pem), and for the static Doctor WS_DOCTOR_ORIGIN (else production's page,
// the only origin --human-static checks) and WS_DOCTOR_KEY (else ~/.config/wildshard/e7-release-signing.pub.hex, which
// must equal the pinned release key). A missing one holds.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cancelledRunIds, mainRunsPath, mainRunsRed, mergeBackOf, mergeBackParent } from './release-gate.mjs';
import { provesTrainSource } from './release-train-proof.mjs';
import { refreshReminderRefs, releaseDueFromRefs, supersededTags } from './release-due.mjs';
import { dropOnExit, running, takeLock } from './release-lock.mjs';
import { noteProblem } from './changelog.mjs';
import { readTimes, timesFile } from './release-times.mjs';

const HOUR = 3_600_000;
/** Cancún is UTC-5 all year (no DST). A timer-driven release starts only from 08:00 to 22:00 there (LEAN-RELEASE D1, grill
 * Q14); an on-demand one at any hour (Jake 2026-12-10, meta LEAN-RELEASE D12). */
export const CANCUN_OFFSET_HOURS = -5;
export const DAY_HOURS = { from: 8, to: 22 };
/** Cancún's hour of the day at `now`. @param {number} now */
export const cancunHour = (now) => new Date(now + CANCUN_OFFSET_HOURS * HOUR).getUTCHours();
/** Whether a timer-driven release may start at `now`: 08:00 to 22:00 Cancún. @param {number} now */
export const inReleaseHours = (now) => { const hour = cancunHour(now); return hour >= DAY_HOURS.from && hour < DAY_HOURS.to; };

/** The next patch tag. @param {string} tag */
export const nextTag = (tag) => { const [a, b, c] = tag.slice(1).split('.').map(Number); return `v${a}.${b}.${(c ?? 0) + 1}`; };

/** Engine main's newest main-watch verdict in the receipts: true green, false red, undefined none. @param {string} log */
export function mainGreen(log) {
  let green;
  for (const line of log.split('\n')) {
    if (!/^\S+ (?:UTC|Cancún) main-watch /u.test(line) || /main-watch (?!main |MAIN )\S+ (?:MAIN RED|LIFT)/u.test(line)) continue;
    if (/main-watch main green /u.test(line)) green = true;
    else if (/main-watch (?:MAIN RED \S+\.\.\S+ run|main still red )/u.test(line)) green = false;
  }
  return green;
}

/**
 * The lane that already started `tag` (a START, NOTE or HOLD receipt), if any. A HANDOFF naming the tag from that lane, after
 * it, frees the release for any lane: v0.1.108's lane held at the cook prefill and stopped (meta FAST-ENGINE-RELEASE FER14).
 * A tag the old release timer started is freed by the HANDOFF of the session that claimed and fixed its hold (FER24).
 * @param {string} log @param {string} tag
 */
export function startedBy(log, tag) {
  const name = tag.replaceAll('.', '\\.');
  const pattern = new RegExp(`^\\S+ (?:UTC|Cancún) (\\S+) (?:START|NOTE|HOLD) ${name}\\b`, 'u');
  const handoff = new RegExp(`^\\S+ (?:UTC|Cancún) (\\S+) HANDOFF\\b.*\\b${name}\\b`, 'u');
  let lane;
  for (const line of log.split('\n')) {
    const started = pattern.exec(line)?.[1];
    if (started !== undefined) lane = started;
    else {
      const from = handoff.exec(line)?.[1];
      if (lane !== undefined && from !== undefined && (from === lane || lane === 'release-timer')) lane = undefined;
    }
  }
  return lane;
}

/**
 * The newest green main CI run the train may cut (meta FAST-ENGINE-RELEASE FER3): it descends from the last release's
 * build, is on origin/main, and carries commits since that build. The train's own pick (release-train.ts) adds its
 * proofs on top; this only says one exists. Of several, the one carrying the most commits.
 *
 * A merge-back stands in for its own run (Jake 2026-12-10, "less waiting on CI"): `mergeBack` is the last release's
 * merge-back commit with the main-side parent whose green run proves it (release-gate.mjs `mergeBackOf`, which has read its
 * diff: only CHANGELOG.md and package.json's version, from the release tag's commit). A green run on that `proof` makes the
 * merge-back commit itself eligible, `{ sha: <merge-back>, proof: <the green commit> }`, so the next cut need not wait for a
 * CI run on a commit that only stamps a version and notes. The released code is that green tree.
 * @param {{ headSha: string, conclusion: string }[]} runs @param {string} build @param {(args: string[]) => string} readGit
 * @param {{ commit: string, proof: string } | null} [mergeBack]
 * @returns {{ sha: string, newCommits: number, proof?: string } | null}
 */
export function eligibleGreen(runs, build, readGit, mergeBack = null) {
  /** @type {{ sha: string, newCommits: number, proof?: string } | null} */ let best = null;
  // A merge-back with a green run of its own is cut on that run; the parent's covers only one with none.
  const own = new Set(runs.filter(run => run.conclusion === 'success').map(run => run.headSha));
  for (const run of runs) {
    if (run.conclusion !== 'success' || !/^[0-9a-f]{40}$/u.test(run.headSha)) continue;
    const covered = mergeBack !== null && run.headSha === mergeBack.proof && !own.has(mergeBack.commit);
    for (const sha of covered ? [run.headSha, mergeBack.commit] : [run.headSha]) {
      if (sha === best?.sha) continue;
      let newCommits;
      try {
        readGit(['merge-base', '--is-ancestor', build, sha]);
        readGit(['merge-base', '--is-ancestor', sha, 'refs/remotes/origin/main']);
        newCommits = Number(readGit(['rev-list', '--no-merges', '--count', `${build}..${sha}`]));
      } catch { continue; }
      if (newCommits > 0 && newCommits > (best?.newCommits ?? 0)) best = { sha, newCommits, ...(sha === run.headSha ? {} : { proof: run.headSha }) };
    }
  }
  return best;
}

/**
 * Start a release now? It refuses when a release holds the lock, the last cut is under an hour old or main has nothing new
 * (LEAN-RELEASE D1). Only a `timer` run also refuses outside 08:00 to 22:00 Cancún; on demand has no hours (D12).
 * `eligible` is `eligibleGreen`'s answer; when not read the main-watch verdict `green` stands in for it. `resume` (FER26) is a prepared, untagged tag this lane started, or one handed back: it
 * reruns that tag, whatever the hour's cadence says. `started` is the lane that started the next tag, if any; `lane` is ours.
 * @param {{ due: { status: string, tag: string, newCommits: number, cutAt: string, next?: string },
 *   holder?: { tag: string, lane: string }, started?: string, lane?: string, green: boolean | undefined,
 *   eligible?: { sha: string, newCommits: number, proof?: string } | null, resume?: string, now: number, timer?: boolean }} input
 * @returns {{ start: boolean, tag: string, why: string, resume?: boolean }}
 */
export function decide({ due, holder, started, lane, green, eligible, resume, now, timer = false }) {
  const tag = due.next ?? nextTag(due.tag);
  const minutes = Math.floor((now - Date.parse(due.cutAt)) / 60_000);
  const age = minutes < 120 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
  if (holder) return { start: false, tag, why: `${holder.tag} is running, lane ${holder.lane}; one release at a time` };
  if (timer && !inReleaseHours(now)) {
    return { start: false, tag: resume ?? tag, why: `it is ${String(cancunHour(now)).padStart(2, '0')}:00 Cancún; a timer starts releases from 08:00 to 22:00 (meta LEAN-RELEASE D1, D12)` };
  }
  if (resume !== undefined) return { start: true, tag: resume, resume: true, why: `${resume} resumes: prepared and held (FER26); no release running` };
  if (started !== undefined && started !== lane) return { start: false, tag, why: `${tag} was started by ${started}; that lane finishes it, or its HANDOFF frees it` };
  if (due.status === 'no-change') return { start: false, tag, why: `main has nothing new since ${due.tag}` };
  if (due.status === 'waiting') return { start: false, tag, why: `${due.tag} was cut ${age} ago; at most one cut an hour (meta LEAN-RELEASE D1)` };
  if (eligible === null) return { start: false, tag, why: `no eligible green main CI carries commits since ${due.tag}${green === false ? ' (main tip is red)' : ''}` };
  if (eligible === undefined && green !== true) return { start: false, tag, why: green === false ? 'engine main is red' : 'no main-watch verdict for engine main yet' };
  const source = eligible === undefined ? 'main green'
    : eligible.proof === undefined
      ? `green main ${eligible.sha.slice(0, 10)} carries ${eligible.newCommits}${green === false ? ' (main tip red; the cut is that green commit)' : ''}`
      : `merge-back ${eligible.sha.slice(0, 10)} carries ${eligible.newCommits}: it only stamps the last release over green main ${eligible.proof.slice(0, 10)}${green === false ? ' (main tip red)' : ''}`;
  return { start: true, tag, why: `${due.newCommits} commits since ${due.tag}, cut ${age} ago; ${source}; no release running` };
}

/**
 * The release notes repo-kit's release-branch.mjs takes: one to five `- ` bullets, each 14 to 142 characters. A line
 * for the release, then up to four changes, features and fixes first (v0.1.108's timer notes, a heading and every
 * commit, held prepare). Each change is its commit subject in plain words, and only one engine's changelog push guard
 * takes (changelog.mjs noteProblem): v0.1.112's prepare push was refused on `- fix(npm-final): read latest from
 * dist-tags`, a raw commit subject.
 * @param {string} tag
 * @param {string} base the last tag
 * @param {readonly string[]} subjects commit subjects since it, newest first
 * @returns {string}
 */
export function timerNotes(tag, base, subjects) {
  const clip = (/** @type {string} */ line) => (line.length > 140 ? `${line.slice(0, 137)}...` : line);
  const lead = subjects.filter((subject) => /^(feat|fix|perf)\b/u.test(subject));
  const shown = [...lead, ...subjects.filter((subject) => !lead.includes(subject))].map(plainNote)
    .filter((note) => note.length >= 12 && noteProblem(note) === null).slice(0, 4).map((note) => `- ${note}`);
  const count = subjects.length === 1 ? '1 green commit' : `${subjects.length} green commits`;
  return `${[`- ${clip(`Release ${tag}: ${count} since ${base}.`)}`, ...shown].join('\n')}\n`;

  /** A commit subject in plain words: no `type(scope):`, no backticks, a capital first letter, at most 140 characters. */
  function plainNote(/** @type {string} */ subject) {
    const words = subject.trim().replace(/^[a-z]+(\([^)]*\))?!?:\s*/u, '').replace(/`/gu, '');
    return clip(words.charAt(0).toUpperCase() + words.slice(1));
  }
}

/**
 * The whole train in order (Q19). FER9, FER10: the production half is one resumable command, `release-production.mjs`
 * (also `release.sh vX.Y.Z --production`), shared with the hand path; its `--upload` half (clone, page build and upload)
 * runs `beside` the staging train, and the production half's tag waits for that upload of the build. Each step's argv may
 * need what an earlier step left; `need` throws naming it.
 * @param {{ tag: string, root: string, notes: string }} input
 * @returns {{ name: string, cwd: string, argv: () => string[], env?: () => Record<string, string>, beside?: boolean, after?: string }[]}
 */
export function trainSteps({ tag, root, notes }) {
  const release = join(root, 'src/scripts/release.sh');
  return [
    { name: 'preflight', cwd: root, argv: () => ['node', 'src/scripts/release-preflight.mjs', 'production', tag] },
    { name: 'staging train', cwd: root, argv: () => ['bash', release, tag, '--notes', notes] },
    // FER32: beside the train, once the train's own staging page build ended. v0.1.113's production build ran over its exact
    // CI and staging page build (4.7 and 4.6 minutes, each 1.5 alone), and before prepare it waited 45 minutes for a branch
    // a held train never pushed, keeping the lock and the HOLD 40 minutes behind the train's (v0.1.108, v0.1.112).
    // FER33: the staging page build now runs before the exact CI, beside the client archive builds, so it waits for the CI.
    { name: 'production upload', cwd: root, beside: true, after: 'exact release CI', argv: () => ['node', 'src/scripts/release-production.mjs', tag, '--upload'] },
    { name: 'production', cwd: root, argv: () => ['bash', release, tag, '--production'] },
  ];
}

/**
 * Run one group: its first step, and each `beside` step next to it (meta FAST-ENGINE-RELEASE FER10, FER32). A beside step
 * starts once `ready` says its `after` stage ended; it never starts once the first step has ended (the step after the group
 * runs that work itself: the production half uploads its page when the ledger lacks it), and a failed first step stops a
 * beside step still running, so the HOLD comes at once and the lock goes with it. The first hold in step order wins.
 * @template {{ name: string, after?: string }} S
 * @param {S[]} group
 * @param {{ start: (step: S) => { done: Promise<string | undefined>, stop: () => void }, ready: (step: S) => boolean,
 *   sleep: (ms: number) => Promise<unknown>, pollMs?: number }} io  `done` answers the step's hold, or undefined
 * @returns {Promise<{ hold?: string, ran: string[] }>}
 */
export async function runGroup(group, { start, ready, sleep, pollMs = 10_000 }) {
  const [first, ...beside] = group;
  if (first === undefined) return { ran: [] };
  /** @type {string[]} */ const ran = [first.name];
  const main = start(first);
  /** @type {{ settled: boolean }} */ const ended = { settled: false };
  const mainDone = main.done.then((hold) => { ended.settled = true; return hold; });
  /** @type {{ done: Promise<string | undefined>, stop: () => void }[]} */ const running = [];
  for (const step of beside) {
    while (!ended.settled) {
      if (step.after === undefined || ready(step)) { running.push(start(step)); ran.push(step.name); break; }
      await Promise.race([mainDone, sleep(pollMs)]);
    }
  }
  const mainHold = await mainDone;
  if (mainHold !== undefined) for (const job of running) job.stop();
  const holds = [mainHold, ...await Promise.all(running.map((job) => job.done))];
  const hold = holds.find((row) => row !== undefined);
  return { ran, ...(hold === undefined ? {} : { hold }) };
}

/**
 * Whether stage `name` started at or after `since` (an ISO time) and ended, in the release's stage clock.
 * @param {string} tag @param {string} name @param {string} since @param {string} [file]
 */
export function stageEnded(tag, name, since, file = timesFile(tag)) {
  return readTimes(file, tag).stages.some((stage) => stage.name === name && stage.end !== undefined && stage.start >= since);
}

/** The staging go-live verdict the train kept for this tag: the newest verdict.json under a `train-<tag>-*` folder. */
export function stagingVerdict(tag, proofs = join(homedir(), '.cache/wildshard/plan-artifacts/release-qa')) {
  /** @type {{ file: string, at: number }[]} */ const found = [];
  const walk = (dir, inTrain, depth) => {
    if (depth > 6) return;
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path, inTrain || entry.name.startsWith(`train-${tag}-`), depth + 1);
      else if (inTrain && entry.name === 'verdict.json') found.push({ file: path, at: statSync(path).mtimeMs });
    }
  };
  walk(proofs, false, 0);
  return found.sort((a, b) => b.at - a.at)[0]?.file;
}

/** The production page's origin: the only one e7-doctor-proof's --human-static accepts. */
export const PRODUCTION_PAGE = 'https://play.wildshard.io';

/**
 * The static Doctor's key: WS_DOCTOR_KEY, else the Mac's public key file; undefined unless it equals `pinned`, the
 * release key every real release is signed with (page-release/flow.mjs RELEASE_PUBLIC_KEY).
 * @param {string} pinned @param {NodeJS.ProcessEnv} [env] @param {string} [file]
 */
export function doctorKey(pinned, env = process.env, file = join(homedir(), '.config/wildshard/e7-release-signing.pub.hex')) {
  let value = env.WS_DOCTOR_KEY?.trim();
  if (!value) { try { value = readFileSync(file, 'utf8').trim(); } catch { return undefined; } }
  return value === pinned ? value : undefined;
}

/** The production page build's signing key: the env var, else the Mac's key file; undefined when neither. */
export function signingKey(env = process.env, file = join(homedir(), '.config/wildshard/e7-release-signing.pem')) {
  if (env.E7_RELEASE_SIGNING_KEY) return env.E7_RELEASE_SIGNING_KEY;
  try { return readFileSync(file, 'utf8').trim() || undefined; } catch { return undefined; }
}

/**
 * A step's environment, as lane `lane`. With no ASSISTED_BY to name a model it sets SKIP_ATTRIB=1, or repo-kit's prepare
 * refuses its version-stamp commit and the release holds at the cut (FER1).
 * @param {NodeJS.ProcessEnv} base @param {Record<string, string>} step @param {string} lane
 */
/**
 * `--cut=<full sha>`: release a named green main commit instead of the newest (meta WASM-HOST H19, 2026-12-07: the bridge
 * v0.1.126 is cut at the last commit before ABI 1's deletion, so production's live heads reach ABI v2 on an engine that still
 * runs ABI 1, and the cutover follows from main). Only runs on that commit are eligible, and the train takes it as its
 * intended source (WS_RELEASE_CUT, release-train-proof.mjs trainCut). Undefined when not given.
 * @param {readonly string[]} argv @returns {string | undefined}
 */
export function parseCut(argv) {
  const given = argv.find(arg => arg.startsWith('--cut='));
  if (given === undefined) return undefined;
  const sha = given.slice('--cut='.length);
  if (!/^[0-9a-f]{40}$/u.test(sha)) throw new Error('--cut takes a full 40-character commit SHA');
  return sha;
}

/** The CI runs a cut may use: every run, or with `--cut` only that commit's (and, when it is a merge-back, its `proof`'s).
 * @template {{ headSha: string }} Run
 * @param {readonly Run[]} runs @param {string | undefined} cut @param {string} [proof] @returns {Run[]} */
export function cutRuns(runs, cut, proof) {
  return cut === undefined ? [...runs] : runs.filter(run => run.headSha === cut || run.headSha === proof);
}

/** v0.1.129's production tag step made its annotated tag, then its push was refused: the local tag stayed, and the next
 * release-now read v0.1.129 as released ("no release v0.1.130") instead of resuming it (FER26). A version tag counts only
 * once origin holds it; the kit's tag step reuses a local one on the rerun.
 * @param {readonly string[]} refs local `refs/tags/*`, `refs/heads/release/*`, `refs/remotes/origin/release/*`
 * @param {readonly string[]} remote origin's `refs/tags/*` @returns {string[]} */
export function publishedRefs(refs, remote) {
  const held = new Set(remote);
  return refs.filter(ref => !/^refs\/tags\/v\d+\.\d+\.\d+$/u.test(ref) || held.has(ref));
}

export function stepEnv(base, step, lane) {
  // v0.1.129's production tag push was refused: ALLOW_OUTSIDE_RELEASE_HOURS reached the push hook, which wants every set
  // ALLOW_* named in an outgoing commit or tag (J381). The waiver is gone (on demand has no hours since 2026-12-10, D12), but
  // a shell that still exports it must not hold a release's push, so a step never carries it.
  const { ALLOW_OUTSIDE_RELEASE_HOURS: _waiver, ...rest } = base;
  return { ...rest, ...step, WS_LANE_NAME: lane, ...(base.ASSISTED_BY ? {} : { SKIP_ATTRIB: '1' }) };
}

/**
 * Lane pins-catchup (2026-12-10): a release signs each zone at engine's pin, its rooms start on that file and
 * production-pointers moves the API's production pointers to it, so an upload since the last cut that nobody pinned goes
 * back (v0.1.139 put 18 zones back a version). The live uploads past main's pin,
 * one row per slug and revision. It warns and never refuses: a staging-only upload waiting on a walk is its lane's call.
 * @param {{shards: readonly {slug: string, uploadNumber: number, shardVersion?: string}[]}} pins  main's test/pins/shardfiles.json
 * @param {{shards: readonly {slug: string, live?: {revision: number, shardVersion?: string} | null,
 *   preview?: {revision: number, shardVersion?: string} | null}[]}} catalogue  GET /api/catalogue; `preview` is staging's pointer
 * @returns {{slug: string, revision: number, version?: string, channels: string[], pin: number, pinVersion?: string}[]}
 */
export function unpinnedUploads(pins, catalogue) {
  const pinned = new Map(pins.shards.map((pin) => [pin.slug, pin]));
  /** @type {Map<string, {slug: string, revision: number, version?: string, channels: string[], pin: number, pinVersion?: string}>} */
  const rows = new Map();
  for (const shard of catalogue.shards) {
    const pin = pinned.get(shard.slug);
    if (pin === undefined) continue;
    for (const [channel, pointer] of /** @type {const} */ ([['production', shard.live], ['staging', shard.preview]])) {
      if (pointer === undefined || pointer === null || pointer.revision <= pin.uploadNumber) continue;
      const key = `${shard.slug}@${pointer.revision}`;
      const row = rows.get(key) ?? { slug: shard.slug, revision: pointer.revision, ...(pointer.shardVersion === undefined ? {} : { version: pointer.shardVersion }),
        channels: [], pin: pin.uploadNumber, ...(pin.shardVersion === undefined ? {} : { pinVersion: pin.shardVersion }) };
      row.channels.push(channel);
      rows.set(key, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.slug.localeCompare(b.slug) || a.revision - b.revision);
}

/** The dry run's warning lines for `unpinnedUploads`. @param {ReturnType<typeof unpinnedUploads>} rows */
export function unpinnedLines(rows) {
  if (rows.length === 0) return ['  unpinned uploads: none; every live upload is pinned on main'];
  const named = (/** @type {number} */ revision, /** @type {string | undefined} */ version) => `r${revision}${version === undefined ? '' : ` ${version}`}`;
  return [`  WARN ${rows.length} live upload${rows.length === 1 ? '' : 's'} past main's pin: this release puts each back on its pin; land its plan/pin branch first (docs/server-release.md "Every release")`,
    ...rows.map((row) => `  WARN unpinned ${row.slug} ${named(row.revision, row.version)} (${row.channels.join(', ')}), main pins ${named(row.pin, row.pinVersion)}: plan/pin-${row.slug}-r${row.revision}`)];
}

// --- CLI ---

const stamp = () => new Date().toISOString().slice(11, 16);
const RECEIPTS = join(homedir(), '.cache/wildshard/lane-receipts.log');
const receipt = (lane, text) => { mkdirSync(dirname(RECEIPTS), { recursive: true }); appendFileSync(RECEIPTS, `${stamp()} UTC ${lane} ${text}\n`); };
const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 25_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();

function decisionNow(root, lane, cut) {
  refreshReminderRefs(root);
  const local = git(root, ['for-each-ref', '--format=%(refname)', 'refs/tags', 'refs/heads/release', 'refs/remotes/origin/release']).split('\n');
  const refs = publishedRefs(local, git(root, ['ls-remote', '--tags', '--refs', 'origin', 'v*']).split('\n').map(line => line.split(/\s+/u)[1] ?? ''));
  const log = existsSync(RECEIPTS) ? readFileSync(RECEIPTS, 'utf8') : '';
  // FER18: a superseded cut is no release; the clock reads the one before it, and the next version comes after both.
  const due = releaseDueFromRefs(refs, (args) => git(root, args), Date.now(), supersededTags(log));
  /** @type {{ sha: string, newCommits: number, proof?: string } | null | undefined} */ let eligible;
  if (due.status === 'due') {
    // The last release's merge-back has no run of its own; the green run of its main-side parent stands for it.
    const gh = (/** @type {string[]} */ args) => execFileSync('gh', args, { cwd: root, encoding: 'utf8', timeout: 60_000 });
    const list = (/** @type {string} */ status, /** @type {string | undefined} */ commit) => JSON.parse(gh(['run', 'list', '-R', 'project-wildshard/engine',
      '--workflow', 'ci.yml', '--branch', 'main', '--status', status, ...(commit === undefined ? [] : ['--commit', commit]), '--limit', '30', '--json', 'databaseId,headSha,conclusion']));
    const api = (/** @type {string} */ path) => JSON.parse(gh(['api', `repos/project-wildshard/engine/${path}`]));
    let mergeBack = mergeBackOf(root, due.build);
    if (mergeBack !== null) {
      // A merge-back with a red run of its own is no green by its parent; and the parent's run must be the full one the train takes
      // as a source (a docs-lane run proves no code): else the cut waits for a green run of its own.
      const at = api(mainRunsPath(mergeBack.commit));
      const jobs = new Map(cancelledRunIds(at).map(id => [id, api(`actions/runs/${id}/jobs?filter=latest&per_page=100`)]));
      const proof = mergeBack.proof;
      const run = list('success', proof).find((/** @type {{ headSha: string }} */ row) => row.headSha === proof);
      const full = run !== undefined && provesTrainSource(JSON.parse(gh(['run', 'view', String(run.databaseId), '-R', 'project-wildshard/engine',
        '--json', 'databaseId,headSha,status,conclusion,jobs,workflowName,event,headBranch,displayTitle'])), proof);
      if (mainRunsRed(at, id => jobs.get(id)) || !full) mergeBack = null;
    }
    const cutProof = cut === undefined ? undefined : mergeBackParent(root, cut) ?? undefined;
    const runs = cut === undefined ? list('success', undefined) : [...list('success', cut), ...(cutProof === undefined ? [] : list('success', cutProof))];
    const readGit = (/** @type {string[]} */ args) => git(root, args);
    eligible = eligibleGreen(cutRuns(runs, cut, cutProof), due.build, readGit, mergeBack?.commit === cut || cut === undefined ? mergeBack : null);
  }
  const resume = resumable(refs, log, supersededTags(log), lane);
  return { due, decision: decide({ due, holder: running(), started: startedBy(log, due.next ?? nextTag(due.tag)), lane, green: mainGreen(log), eligible, ...(resume === undefined ? {} : { resume }), now: Date.now() }) };
}

/**
 * Meta FAST-ENGINE-RELEASE FER26: the tag `lane` should resume, if any: some lane started it (a START receipt), it is
 * prepared (a release branch) but not tagged, nobody superseded it, and it is `lane`'s or nobody's now (`startedBy`: the
 * starting lane's HANDOFF gave it back). v0.1.112 held at staging's live smoke after its prepare, and the old timer read
 * "nothing new since v0.1.112" and never reran it.
 * @param {readonly string[]} refs `refs/tags/*` and `refs/remotes/origin/release/*` @param {string} log the receipts
 * @param {readonly string[]} superseded @param {string} lane
 */
export function resumable(refs, log, superseded, lane) {
  const tags = new Set(refs.filter(ref => ref.startsWith('refs/tags/')).map(ref => ref.slice('refs/tags/'.length)));
  const prepared = refs.map(ref => /^refs\/remotes\/origin\/release\/(v\d+\.\d+\.\d+)$/u.exec(ref)?.[1]).filter(tag => tag !== undefined);
  for (const tag of prepared.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) {
    if (tags.has(tag) || superseded.includes(tag)) continue;
    if (!new RegExp(`^\\S+ UTC \\S+ START ${tag.replaceAll('.', '\\.')}\\b`, 'mu').test(log)) continue;
    const owner = startedBy(log, tag);
    if (owner === undefined || owner === lane) return tag;
  }
  return undefined;
}

/**
 * Meta FAST-ENGINE-RELEASE FER6: the HOLD receipt for a failed step names its last error line, not only its exit code.
 * @param {string} tag @param {string} step @param {string} stderr @param {number | string | null} exit
 */
export function stepHold(tag, step, stderr, exit) {
  const lines = stderr.split('\n').map(line => line.trim()).filter(Boolean);
  const last = lines.findLast(line => /\b(?:error|refused|refuses|failed|HOLD|missing)\b/iu.test(line)) ?? lines.at(-1);
  const why = last === undefined ? `failed (exit ${exit})` : `${last.length > 240 ? `${last.slice(0, 239)}…` : last} (exit ${exit})`;
  return `HOLD ${tag} train. ${step}: ${why}; this lane fixes it inside the release and runs release-now.mjs again (meta LEAN-RELEASE D1)`;
}

/** A step, its stderr passed through to the log and its last 64 KB kept for the HOLD line; `stop` sends it SIGTERM. */
function runStep(argv, cwd, env) {
  const child = spawn(argv[0], argv.slice(1), { cwd, env, stdio: ['inherit', 'inherit', 'pipe'] });
  const done = new Promise((finish) => {
    let tail = '';
    child.stderr.on('data', (chunk) => { process.stderr.write(chunk); tail = `${tail}${chunk}`.slice(-65_536); });
    child.on('error', (error) => finish({ status: null, signal: null, stderr: `${tail}\n${error.message}` }));
    child.on('close', (status, signal) => finish({ status, signal, stderr: tail }));
  });
  return { done, stop: () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM'); } };
}

/** `unpinnedUploads` on origin/main's pins and the API's catalogue; an unreadable one is a line, never a refusal. @param {string} root */
async function readUnpinned(root) {
  try {
    const pins = JSON.parse(git(root, ['show', 'origin/main:test/pins/shardfiles.json']));
    const { agentFetch } = await import('./agent-requests.mjs');
    const answer = await agentFetch('https://api.wildshard.io/api/catalogue', { signal: AbortSignal.timeout(30_000) });
    if (!answer.ok) throw new Error(`GET /api/catalogue: HTTP ${answer.status}`);
    const rows = unpinnedUploads(pins, await answer.json());
    return { rows, lines: unpinnedLines(rows) };
  } catch (error) {
    return { rows: [], lines: [`  WARN unpinned uploads unread: ${error instanceof Error ? error.message : String(error)}`] };
  }
}

async function placements() {
  const { placedCells, readPlacementMoves } = await import('./server-release/production-placements.mjs');
  const { agentFetch } = await import('./agent-requests.mjs');
  const signed = await (await agentFetch('https://releases.wildshard.io/staging-placements.json')).json();
  const slugs = placedCells(signed, 'staging').map((cell) => cell.slug);
  const moves = (await readPlacementMoves(slugs)).filter((move) => move.from !== move.to);
  if (!moves.length) { console.log('placements: production matches staging'); return 0; }
  const list = moves.map((move) => move.slug).join(',');
  execFileSync('gh', ['workflow', 'run', 'production-placements.yml', '-f', `slugs=${list}`], { stdio: 'inherit' });
  execFileSync('bash', ['-c', 'sleep 15; id=$(gh run list --workflow production-placements.yml -L 1 --json databaseId -q ".[0].databaseId"); gh run watch "$id" --exit-status'], { stdio: 'inherit' });
  return 0;
}

async function main(argv) {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  if (argv.includes('--placements')) return placements();
  const live = argv.includes('--live');
  const lane = process.env.WS_LANE_NAME ?? '';
  if (live && !/^[a-z0-9][a-z0-9_-]*$/u.test(lane)) throw new Error('Set WS_LANE_NAME to your lane: its receipts and any HOLD are yours to fix (meta LEAN-RELEASE D1)');
  const cut = parseCut(argv);
  // The train reads the same cut (release-train-proof.mjs trainCut); every step inherits this process's environment.
  if (cut !== undefined) process.env.WS_RELEASE_CUT = cut;
  const { decision } = decisionNow(root, lane || 'unnamed', cut);
  console.log(`${new Date().toISOString()} release-now ${live ? 'live' : 'dry run'}: ${decision.start ? 'START' : 'no release'} ${decision.tag}: ${decision.why}`);
  if (!decision.start && live) return 1;
  const { tag } = decision;
  const unpinned = await readUnpinned(root);
  for (const line of unpinned.lines) console.log(line);
  if (live && unpinned.rows.length > 0) receipt(lane, `NOTE ${tag} release-now: ${unpinned.rows.length} live uploads past main's pin go back with this release: ${unpinned.rows.map((row) => `${row.slug} r${row.revision}`).join(', ')}`);
  const work = join(root, 'tmp', lane || 'unnamed');
  const notes = join(work, `${tag}-notes.md`);
  const steps = trainSteps({ tag, root, notes });
  if (!live) {
    if (!decision.start) console.log(`  the train, once ${tag} may start:`);
    for (const [index, step] of steps.entries()) {
      let shown;
      try { step.env?.(); shown = step.argv().join(' '); } catch (error) { shown = `(needs ${(error instanceof Error ? error.message : String(error)).replace(/^missing /u, '')}: an earlier step or this Mac's env supplies it)`; }
      console.log(`  would run ${index + 1}. ${step.name}: ${shown}`);
    }
    return 0;
  }
  const lock = takeLock({ pid: process.pid, tag, lane });
  if (!lock.ok) { console.log(lock.message); return 1; }
  dropOnExit(); // a finished or failed train leaves no lock behind (2026-12-06)
  process.env.WS_RELEASE_LOCK_PID = String(process.pid);
  // Meta LEAN-RELEASE LR4 (D5): the train's prepare, tag and merge-back commits skip the agent-only hooks under this lock.
  process.env.WS_RELEASE_BOT = '1';
  mkdirSync(work, { recursive: true });
  const base = git(root, ['describe', '--tags', '--abbrev=0', 'origin/main']);
  // FER26: a resumed tag is already prepared, so its notes stand; only a new cut writes them.
  if (!decision.resume || !existsSync(notes)) writeFileSync(notes, timerNotes(tag, base, git(root, ['log', '--no-merges', '--format=%s', `${base}..origin/main`]).split('\n').filter(Boolean)));
  receipt(lane, `NOTE ${tag} release-now starts the train (meta LEAN-RELEASE D1): ${decision.why}`);
  // A `beside` step starts with the step before it, and both finish before the next (FER10).
  /** @type {(typeof steps)[]} */ const groups = [];
  for (const step of steps) { if (step.beside && groups.length > 0) groups.at(-1)?.push(step); else groups.push([step]); }
  const since = new Date().toISOString();
  for (const group of groups) {
    const { hold } = await runGroup(group, {
      start: (step) => {
        let argv, env;
        try { env = step.env?.() ?? {}; argv = step.argv(); } catch (error) {
          return { done: Promise.resolve(`HOLD ${tag} train. ${step.name}: ${error instanceof Error ? error.message : String(error)}`), stop: () => {} };
        }
        console.log(`release-now ${tag}: ${step.name}`);
        const job = runStep(argv, step.cwd, stepEnv(process.env, env, lane));
        return { stop: job.stop, done: job.done.then((result) => (result.status === 0 ? undefined : stepHold(tag, step.name, result.stderr, result.status ?? result.signal))) };
      },
      ready: (step) => step.after === undefined || stageEnded(tag, step.after, since),
      sleep: (ms) => new Promise((wake) => { setTimeout(wake, ms); }),
    });
    if (hold !== undefined) { receipt(lane, hold); return 1; }
  }
  receipt(lane, `DONE ${tag} released by release-now: staging, production, cook and merge-back (meta LEAN-RELEASE D1)`);
  return 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
