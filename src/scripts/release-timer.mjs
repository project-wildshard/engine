#!/usr/bin/env node
// The 4-hour release timer (meta RETIRE-ODD-JOBS OJ6, D1; grill Q18, Q19, Q21). A launchd job on the MacBook (J482)
// runs this every 10 minutes (FER32). When engine main has new commits no release carries and the last cut is over 4 hours old
// (release-due.mjs, J391), an eligible green main CI run carries commits since that cut (FER3: a red tip no longer
// delays it; the train cuts only that proven-green commit, release-train.ts) and no release runs
// (release-lock.mjs), it starts the next patch release and runs the whole train in one go: staging (cut, QA, staging
// go-live, npm next), the tag, production page, Doctor, placed-zone flip, cook, merge-back (which nudges the plans
// whose Ship rows it carries, and whose npm-final.mjs checks npm latest detached: meta FAST-ENGINE-RELEASE FER1, FER37). It starts a
// release only between 08:00 and 22:00 Cancún (FER1, grill Q22). It holds the release lock for the whole run. A step that fails, or an input it cannot
// find, writes `release-timer HOLD vX.Y.Z train. ...`: meta's Alarms list shows it UNCLAIMED until a session writes
// `CLAIM release vX.Y.Z` (Q21). Success writes `release-timer DONE vX.Y.Z released`.
//
//   node src/scripts/release-timer.mjs [--dry-run]   the decision and the train's steps, due or not; runs nothing (the default)
//   node src/scripts/release-timer.mjs --live        decide, and when due run the train (the launchd job, once live)
//   node src/scripts/release-timer.mjs --brief       one "start a release" line when due, nothing otherwise (no fetch)
//   node src/scripts/release-timer.mjs --install [--live]   install io.wildshard.release-timer (dry run unless --live)
//
// Production needs inputs the train leaves behind or the Mac holds: the staging go-live verdict (newest verdict.json
// under the train's proof folder), the release signing key for the production page build (E7_RELEASE_SIGNING_KEY, else
// ~/.config/wildshard/e7-release-signing.pem), and for the static Doctor WS_DOCTOR_ORIGIN (else production's page,
// the only origin --human-static checks) and WS_DOCTOR_KEY (else ~/.config/wildshard/e7-release-signing.pub.hex, which
// must equal the pinned release key). A missing one holds.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { refreshReminderRefs, releaseDueFromRefs, supersededTags } from './release-due.mjs';
import { running, takeLock } from './release-lock.mjs';
import { noteProblem } from './changelog.mjs';
import { standingVerdict } from './release-rehearsal.mjs';
import { readTimes, timesFile } from './release-times.mjs';

export const LANE = 'release-timer';
export const LABEL = 'io.wildshard.release-timer';
const HOUR = 3_600_000;
/** The launchd interval (FER32). */
export const TICK_SECONDS = 600;
/** Cancún is UTC-5 all year (no DST). The timer starts a release only from 08:00 to 22:00 there (FER1, grill Q22). */
export const CANCUN_OFFSET_HOURS = -5;
export const DAY_HOURS = { from: 8, to: 22 };
/** Cancún's hour of the day at `now`. @param {number} now */
export const cancunHour = (now) => new Date(now + CANCUN_OFFSET_HOURS * HOUR).getUTCHours();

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
 * The lane that already started `tag` by hand (a START, NOTE or HOLD receipt), if any. A HANDOFF naming the tag from that
 * lane, after it, hands the release back to the timer: v0.1.108's lane held at the cook prefill and stopped, and the timer
 * would otherwise never rerun it (meta FAST-ENGINE-RELEASE FER14). A tag the timer itself started and held is handed
 * back by the HANDOFF of the session that claimed and fixed its hold: v0.1.112 held at prepare, the claiming session
 * landed the fix, and only the timer's own HANDOFF freed the tag (FER24).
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
      if (lane !== undefined && from !== undefined && (from === lane || lane === LANE)) lane = undefined;
    }
  }
  return lane;
}

/**
 * The newest green main CI run the train may cut (meta FAST-ENGINE-RELEASE FER3): it descends from the last release's
 * build, is on origin/main, and carries commits since that build. The train's own pick (release-train.ts) adds its
 * proofs on top; this only says one exists. Of several, the one carrying the most commits.
 * @param {{ headSha: string, conclusion: string }[]} runs @param {string} build @param {(args: string[]) => string} readGit
 * @returns {{ sha: string, newCommits: number } | null}
 */
export function eligibleGreen(runs, build, readGit, rehearsed = () => true) {
  /** @type {{ sha: string, newCommits: number } | null} */ let best = null;
  for (const run of runs) {
    if (run.conclusion !== 'success' || !/^[0-9a-f]{40}$/u.test(run.headSha) || run.headSha === best?.sha || !rehearsed(run.headSha)) continue;
    let newCommits;
    try {
      readGit(['merge-base', '--is-ancestor', build, run.headSha]);
      readGit(['merge-base', '--is-ancestor', run.headSha, 'refs/remotes/origin/main']);
      newCommits = Number(readGit(['rev-list', '--no-merges', '--count', `${build}..${run.headSha}`]));
    } catch { continue; }
    if (newCommits > 0 && newCommits > (best?.newCommits ?? 0)) best = { sha: run.headSha, newCommits };
  }
  return best;
}

/**
 * Start a release now? `eligible` is `eligibleGreen`'s answer; when not read (the brief does not call GitHub) the
 * main-watch verdict `green` stands in for it.
 * `resume` (FER26) is a tag the timer started that holds past its prepare and was handed back: it reruns that tag.
 * @param {{ due: { status: string, tag: string, newCommits: number, cutAt: string, next?: string },
 *   holder?: { tag: string, lane: string }, started?: string, green: boolean | undefined,
 *   eligible?: { sha: string, newCommits: number } | null, unrehearsed?: string, resume?: string, now: number }} input
 * @returns {{ start: boolean, tag: string, why: string, resume?: boolean }}
 */
export function decide({ due, holder, started, green, eligible, unrehearsed, resume, now }) {
  const tag = due.next ?? nextTag(due.tag);
  const age = `${Math.floor((now - Date.parse(due.cutAt)) / HOUR)} h`;
  if (holder) return { start: false, tag, why: `${holder.tag} is running, lane ${holder.lane}` };
  if (resume !== undefined) {
    const hour = cancunHour(now);
    if (hour < DAY_HOURS.from || hour >= DAY_HOURS.to) return { start: false, tag: resume, why: `${resume} waits to resume: it is ${String(hour).padStart(2, '0')}:00 Cancún; the timer runs from 08:00 to 22:00 (grill Q22)` };
    return { start: true, tag: resume, resume: true, why: `${resume} resumes: prepared and held, then handed back (FER26); no release running` };
  }
  if (started) return { start: false, tag, why: `${tag} was started by ${started}; that lane (or a CLAIM) finishes it` };
  if (!['due', 'overdue'].includes(due.status)) return { start: false, tag, why: due.status === 'no-change' ? `nothing new since ${due.tag}` : `${due.tag} was cut ${age} ago; the window opens at 4 h` };
  // FER17: `unrehearsed` is the green main the timer would cut, had its rehearsal passed.
  if (eligible === null && unrehearsed !== undefined) return { start: false, tag, why: `green main ${unrehearsed.slice(0, 10)} has no passing rehearsal; the timer cuts only a rehearsed sha (meta FAST-ENGINE-RELEASE FER17; release-rehearsal.mjs)` };
  if (eligible === null) return { start: false, tag, why: `no eligible green main CI carries commits since ${due.tag}${green === false ? ' (main tip is red)' : ''}` };
  if (eligible === undefined && green !== true) return { start: false, tag, why: green === false ? 'engine main is red' : 'no main-watch verdict for engine main yet' };
  const hour = cancunHour(now);
  if (hour < DAY_HOURS.from || hour >= DAY_HOURS.to) return { start: false, tag, why: `it is ${String(hour).padStart(2, '0')}:00 Cancún; the timer starts releases from 08:00 to 22:00 (grill Q22)` };
  const source = eligible === undefined ? 'main green'
    : `green main ${eligible.sha.slice(0, 10)} carries ${eligible.newCommits}${green === false ? ' (main tip red; the cut is that green commit)' : ''}`;
  return { start: true, tag, why: `${due.newCommits} commits since ${due.tag}, cut ${age} ago; ${source}; no release running` };
}

/** The brief's line, or '' when no release is due. @param {ReturnType<typeof decide>} decision */
export const briefLine = (decision) => (decision.start
  ? `--- start a release (meta RETIRE-ODD-JOBS D1): ${decision.tag}: ${decision.why}. The release timer starts it within 10 minutes once live; by hand: src/scripts/release.sh ${decision.tag} --notes <file>.`
  : '');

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
  return `${[`- ${clip(`The release timer's ${tag}: ${count} since ${base}.`)}`, ...shown].join('\n')}\n`;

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
    // a held train never pushed, keeping the lock and the timer's HOLD 40 minutes behind the train's (v0.1.108, v0.1.112).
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
 * A step's environment. The timer is a script, not an agent: with no ASSISTED_BY to name a model it sets SKIP_ATTRIB=1,
 * or repo-kit's prepare refuses its version-stamp commit and the first live release holds at the cut (FER1).
 * @param {NodeJS.ProcessEnv} base @param {Record<string, string>} step
 */
export function stepEnv(base, step) {
  return { ...base, ...step, WS_LANE_NAME: LANE, ...(base.ASSISTED_BY ? {} : { SKIP_ATTRIB: '1' }) };
}

// --- CLI ---

const stamp = () => new Date().toISOString().slice(11, 16);
const RECEIPTS = join(homedir(), '.cache/wildshard/lane-receipts.log');
const receipt = (text) => { mkdirSync(dirname(RECEIPTS), { recursive: true }); appendFileSync(RECEIPTS, `${stamp()} UTC ${LANE} ${text}\n`); };
const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 25_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();

function decisionNow(root, fetch) {
  if (fetch) refreshReminderRefs(root);
  const refs = git(root, ['for-each-ref', '--format=%(refname)', 'refs/tags', 'refs/heads/release', 'refs/remotes/origin/release']).split('\n');
  const log = existsSync(RECEIPTS) ? readFileSync(RECEIPTS, 'utf8') : '';
  // FER18: a superseded cut is no release; the clock reads the one before it, and the next version comes after both.
  const due = releaseDueFromRefs(refs, (args) => git(root, args), Date.now(), supersededTags(log));
  /** @type {{ sha: string, newCommits: number } | null | undefined} */ let eligible;
  /** @type {string | undefined} */ let unrehearsed;
  if (fetch && ['due', 'overdue'].includes(due.status)) {
    const runs = JSON.parse(execFileSync('gh', ['run', 'list', '-R', 'project-wildshard/engine', '--workflow', 'ci.yml', '--branch', 'main',
      '--status', 'success', '--limit', '30', '--json', 'headSha,conclusion'], { cwd: root, encoding: 'utf8', timeout: 60_000 }));
    const readGit = (/** @type {string[]} */ args) => git(root, args);
    const allow = process.env.ALLOW_UNREHEARSED === '1';
    // FER28: a pass from before a RELEASE-FIX the sha lacks is stale; ancestry is read now, not at the rehearsal.
    const carries = (/** @type {string} */ fix, /** @type {string} */ sha) => { try { readGit(['merge-base', '--is-ancestor', fix, sha]); return true; } catch { return false; } };
    eligible = eligibleGreen(runs, due.build, readGit, allow ? undefined : (sha) => standingVerdict(log, sha, carries)?.pass === true);
    if (eligible === null && !allow) unrehearsed = eligibleGreen(runs, due.build, readGit)?.sha;
  }
  const resume = resumable(refs, log, supersededTags(log));
  return { due, decision: decide({ due, holder: running(), started: startedBy(log, due.next ?? nextTag(due.tag)), green: mainGreen(log), eligible, ...(unrehearsed === undefined ? {} : { unrehearsed }), ...(resume === undefined ? {} : { resume }), now: Date.now() }) };
}

/**
 * Meta FAST-ENGINE-RELEASE FER26: the tag the timer should resume, if any: it started it (a `release-timer START`), it is
 * prepared (a release branch) but not tagged, nobody superseded it, and nobody holds it now (`startedBy` is undefined: the
 * claiming session's HANDOFF gave it back). v0.1.112 held at staging's live smoke after its prepare, and the timer read
 * "nothing new since v0.1.112" and never reran it.
 * @param {readonly string[]} refs `refs/tags/*` and `refs/remotes/origin/release/*` @param {string} log the receipts
 * @param {readonly string[]} superseded
 */
export function resumable(refs, log, superseded) {
  const tags = new Set(refs.filter(ref => ref.startsWith('refs/tags/')).map(ref => ref.slice('refs/tags/'.length)));
  const prepared = refs.map(ref => /^refs\/remotes\/origin\/release\/(v\d+\.\d+\.\d+)$/u.exec(ref)?.[1]).filter(tag => tag !== undefined);
  for (const tag of prepared.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) {
    if (tags.has(tag) || superseded.includes(tag)) continue;
    if (!new RegExp(`^\\S+ UTC ${LANE} START ${tag.replaceAll('.', '\\.')}\\b`, 'mu').test(log)) continue;
    if (startedBy(log, tag) === undefined) return tag;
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
  return `HOLD ${tag} train. ${step}: ${why}; log ~/.cache/wildshard/release-timer.log; UNCLAIMED until a session writes CLAIM release ${tag} (meta RETIRE-ODD-JOBS D1)`;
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

/**
 * launchd starts a job with PATH=/usr/bin:/bin:/usr/sbin:/sbin, where `gh` and `pnpm` are missing: cook-ahead's first live
 * run on 11-30 died on `spawnSync gh ENOENT`, and the timer's eligible-run read (FER3) would have too. Both plists set it.
 * @param {string} home
 */
export const launchdPath = (home) => [join(home, 'Library/pnpm'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');

/**
 * The plist: every 10 minutes, a dry run unless installed --live. Meta FAST-ENGINE-RELEASE FER32: a tick is a fetch and one
 * gh read, and every start waits for one: the 4-hour window, a rehearsal pass and a handed-back hold (FER26) each waited
 * 15 minutes on average at 30 (v0.1.112's first start came 23 minutes after the 08:00 window opened).
 * @param {string} root @param {string} home @param {boolean} live
 */
export function timerPlist(root, home, live) {
  const x = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const log = x(join(home, '.cache/wildshard/release-timer.log'));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n` +
    `<key>Label</key><string>${LABEL}</string>\n` +
    `<key>ProgramArguments</key><array><string>${x(join(home, '.nvm/nvm-exec'))}</string><string>node</string><string>${x(join(root, 'src/scripts/release-timer.mjs'))}</string><string>${live ? '--live' : '--dry-run'}</string></array>\n` +
    `<key>EnvironmentVariables</key><dict><key>NODE_VERSION</key><string>default</string><key>WS_LANE_NAME</key><string>${LANE}</string><key>BROWSER</key><string>none</string><key>PATH</key><string>${x(launchdPath(home))}</string></dict>\n` +
    `<key>WorkingDirectory</key><string>${x(root)}</string>\n<key>StandardOutPath</key><string>${log}</string><key>StandardErrorPath</key><string>${log}</string>\n` +
    `<key>StartInterval</key><integer>${TICK_SECONDS}</integer><key>RunAtLoad</key><true/>\n</dict></plist>\n`;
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
  if (argv.includes('--install')) {
    if (process.platform !== 'darwin') throw new Error('The release timer installs only on the MacBook (J482)');
    if (dirname(git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'])) !== root) throw new Error('Install only from the canonical engine checkout');
    const home = homedir(), file = join(home, 'Library/LaunchAgents', `${LABEL}.plist`), domain = `gui/${process.getuid?.()}`;
    writeFileSync(file, timerPlist(root, home, argv.includes('--live')));
    execFileSync('plutil', ['-lint', file], { stdio: 'ignore' });
    spawnSync('launchctl', ['bootout', `${domain}/${LABEL}`], { stdio: 'ignore' });
    execFileSync('launchctl', ['bootstrap', domain, file], { stdio: 'ignore' });
    console.log(`Installed ${LABEL}, every ${TICK_SECONDS / 60} minutes, ${argv.includes('--live') ? 'LIVE: it starts releases' : 'dry run: it starts nothing'}; log ~/.cache/wildshard/release-timer.log`);
    return 0;
  }
  if (argv.includes('--brief')) {
    try { const line = briefLine(decisionNow(root, false).decision); if (line) console.log(line); } catch { /* no release refs here */ }
    return 0;
  }
  const live = argv.includes('--live');
  const { decision } = decisionNow(root, true);
  console.log(`${new Date().toISOString()} release-timer ${live ? 'live' : 'dry run'}: ${decision.start ? 'START' : 'no release'} ${decision.tag}: ${decision.why}`);
  if (!decision.start && live) return 0;
  const { tag } = decision;
  const work = join(root, 'tmp', LANE);
  const notes = join(work, `${tag}-notes.md`);
  const steps = trainSteps({ tag, root, notes });
  if (!live) {
    if (!decision.start) console.log(`  the train, once ${tag} is due:`);
    for (const [index, step] of steps.entries()) {
      let shown;
      try { step.env?.(); shown = step.argv().join(' '); } catch (error) { shown = `(needs ${(error instanceof Error ? error.message : String(error)).replace(/^missing /u, '')}: an earlier step or this Mac's env supplies it)`; }
      console.log(`  would run ${index + 1}. ${step.name}: ${shown}`);
    }
    return 0;
  }
  const lock = takeLock({ pid: process.pid, tag, lane: LANE });
  if (!lock.ok) { console.log(lock.message); return 0; }
  process.env.WS_RELEASE_LOCK_PID = String(process.pid);
  mkdirSync(work, { recursive: true });
  const base = git(root, ['describe', '--tags', '--abbrev=0', 'origin/main']);
  // FER26: a resumed tag is already prepared, so its notes stand; only a new cut writes them.
  if (!decision.resume || !existsSync(notes)) writeFileSync(notes, timerNotes(tag, base, git(root, ['log', '--no-merges', '--format=%s', `${base}..origin/main`]).split('\n').filter(Boolean)));
  receipt(`START ${tag} cut from green main by the release timer (meta RETIRE-ODD-JOBS D1): ${decision.why}`);
  // A `beside` step starts with the step before it, and both finish before the next (FER10).
  /** @type {(typeof steps)[]} */ const groups = [];
  for (const step of steps) { if (step.beside && groups.length > 0) groups.at(-1)?.push(step); else groups.push([step]); }
  const since = new Date().toISOString();
  for (const group of groups) {
    const { hold } = await runGroup(group, {
      start: (step) => {
        let argv, env;
        try { env = step.env?.() ?? {}; argv = step.argv(); } catch (error) {
          return { done: Promise.resolve(`HOLD ${tag} train. ${step.name}: ${error instanceof Error ? error.message : String(error)}; UNCLAIMED until a session writes CLAIM release ${tag} (meta RETIRE-ODD-JOBS D1)`), stop: () => {} };
        }
        console.log(`release-timer ${tag}: ${step.name}`);
        const job = runStep(argv, step.cwd, stepEnv(process.env, env));
        return { stop: job.stop, done: job.done.then((result) => (result.status === 0 ? undefined : stepHold(tag, step.name, result.stderr, result.status ?? result.signal))) };
      },
      ready: (step) => step.after === undefined || stageEnded(tag, step.after, since),
      sleep: (ms) => new Promise((wake) => { setTimeout(wake, ms); }),
    });
    if (hold !== undefined) { receipt(hold); return 1; }
  }
  receipt(`DONE ${tag} released by the release timer: staging, production, cook and merge-back (meta RETIRE-ODD-JOBS D1)`);
  return 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
