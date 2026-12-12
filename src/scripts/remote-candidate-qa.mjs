#!/usr/bin/env node
// Lane remote-qa (draft, branch plan/remote-qa; Jake decides whether to adopt it): run staging go-live's candidate legs on a
// hosted macOS runner instead of the release MacBook, whose link (0.4 to 4.7 MB/s, about half that while QA's own browsers
// run) held v0.1.142 on Pine's 73 MB first load against the 90 s reach-play budget. Where QA runs changes; how strict it is
// does not: the runner runs the release commit's own staging-qa.mjs --candidate --deploy-checks and zone-entry-tour.mjs
// --candidate with the same budgets, scenarios and P0/P1 rules, and this side judges the verdict with the same qaGap and
// zoneEntryGap. Runbook: docs/server-release.md "Remote candidate QA (draft)".
//
// Off by default. Staging go-live uses it only with WS_REMOTE_CANDIDATE_QA=1 (release-now.mjs and release.sh pass their
// environment through). WS_REMOTE_CANDIDATE_QA_REF names the workflow's ref (default main).
//
//   node src/scripts/remote-candidate-qa.mjs --root <stage clone> --leg qualification|zone-entry --out <dir> [--ref <ref>]
//       dispatch one leg against the candidate the stage clone's staging check names, wait, and print the verdict line.
//       Read-only: the workflow holds no secret, so it cannot move an alias, sign, publish or reach production.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { holds, worstFirst } from './staging-smoke/checks.mjs';
import { isStagingVersionUrl, packPaths, REMOTE_LEGS, treeDigest } from './remote-candidate-qa-runner.mjs';

export const WORKFLOW = 'release-candidate-qa.yml';
const STAGING_ORIGIN = 'https://staging.wildshard.io';
// D7: the rooms' /health is private to the tailnet. The runner is not on it, so its Doctor runs with WS_PRIVATE_HEALTH=skip
// and this side makes the Doctor's two private reads (before the dispatch, after the run) on the MacBook, which is.
export const PRIVATE_HEALTH = 'https://wildshard.tailb41b20.ts.net:8443/health';

/** @typedef {typeof REMOTE_LEGS[number]} RemoteLeg */
/** @typedef {import('./staging-smoke/checks.mjs').Finding} Finding */
/** @typedef {{id: string, url: string}} Deployment */
/** @typedef {{deployment: Deployment, serial: number}} Candidate */
/** @typedef {{build?: unknown, serial?: unknown, now?: unknown, allowOrigin?: string | null, problem?: string}} Health */
/** @typedef {{id: number, url: string, conclusion: string, ref: string}} Run */

/** True only when the release lane asked for it. @param {NodeJS.ProcessEnv} env */
export const remoteCandidateQa = env => env.WS_REMOTE_CANDIDATE_QA === '1';

/** The candidate a completed staging check named in the stage clone. @param {string} root @param {string} build @returns {Candidate} */
export function checkedCandidate(root, build) {
  const file = join(root, 'tmp', 'page-release', `staging-${build}.json`);
  const check = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8'))?.check : undefined;
  const deployment = check?.deployment;
  if (check?.build !== build || check?.channel !== 'staging' || typeof deployment?.id !== 'string' || typeof deployment?.url !== 'string' ||
      !isStagingVersionUrl(deployment.url, deployment.id) || !Number.isSafeInteger(check?.serial)) {
    throw new Error('Remote candidate QA needs the exact Worker version and rooms serial from a completed staging check');
  }
  return { deployment: { id: deployment.id, url: deployment.url }, serial: check.serial };
}

/**
 * The Doctor's private health assertions (e7-doctor-proof.mjs), made here: 200, CORS for the staging page, this build at the
 * signed serial. A read that fails or disagrees is the Doctor failing: a P0, as the Doctor proof's own failure is on the Mac.
 * @param {{before: Health, after: Health, build: string, serial: number}} reads @returns {Finding[]}
 */
export function healthFindings({ before, after, build, serial }) {
  return /** @type {const} */ ([['before', before], ['after', after]]).flatMap(([when, health]) => {
    const wrong = health.problem ?? (health.allowOrigin !== STAGING_ORIGIN && health.allowOrigin !== '*' ? 'no CORS for the staging page'
      : health.build !== build ? `it serves ${String(health.build).slice(0, 8)}, not ${build.slice(0, 8)}`
        : health.serial !== serial ? `it serves rooms/${String(health.serial)}, not rooms/${String(serial)}`
          : typeof health.now !== 'number' ? 'it names no time' : undefined);
    return wrong === undefined ? [] : [{ scenario: 'doctor', key: 'private-health', severity: /** @type {const} */ ('P0'), source: 'check',
      text: `the private staging /health read ${when} the remote run failed: ${wrong}` }];
  });
}

/**
 * Judge a remote candidate QA verdict for this exact candidate. The verdict is the release commit's staging-qa.mjs output,
 * untouched; this adds the Doctor's private health findings, recomputes hold/worst/status from all findings, and records the
 * run. A verdict for another build, deployment or serial is a problem (qaGap refuses it), never a pass.
 * @param {{verdict: any, build: string, release: string, candidate: Candidate, before: Health, after: Health, run: Run}} input
 */
export function readQualification({ verdict, build, release, candidate, before, after, run }) {
  if (verdict === undefined || verdict === null || typeof verdict !== 'object') {
    return { problem: `remote candidate QA run ${run.url} wrote no verdict (${run.conclusion})` };
  }
  const wrong = verdict.qa !== true || verdict.kind !== 'candidate' ? 'is not a candidate staging-qa.mjs verdict'
    : verdict.build !== build ? `names ${String(verdict.build).slice(0, 8)}, not ${build.slice(0, 8)}`
      : verdict.release !== release ? `names ${String(verdict.release)}, not ${release}`
        : verdict.deploymentId !== candidate.deployment.id ? `ran on Worker version ${String(verdict.deploymentId)}, not ${candidate.deployment.id}`
          : verdict.roomsSerial !== candidate.serial ? `ran on rooms/${String(verdict.roomsSerial)}, not rooms/${String(candidate.serial)}` : undefined;
  if (wrong !== undefined) return { ...verdict, problem: `remote candidate QA run ${run.url} ${wrong}` };
  /** @type {Finding[]} */
  const findings = [...(Array.isArray(verdict.findings) ? verdict.findings : []), ...healthFindings({ before, after, build, serial: candidate.serial })]
    .sort(worstFirst);
  const hold = holds(findings);
  return { ...verdict, findings, hold, worst: findings[0]?.severity ?? 'none', status: hold ? 'hold' : 'pass',
    remote: { run: run.url, runId: run.id, ref: run.ref, conclusion: run.conclusion, health: { before, after } } };
}

/**
 * The remote tour's proof, judged later by zoneEntryGap like the Mac's. A run that wrote none fails as runZoneEntry's does.
 * @param {{proof: any, run: Run}} input
 */
export function readZoneEntry({ proof, run }) {
  if (proof === undefined || proof === null || typeof proof !== 'object') {
    throw new Error(`The remote zone-entry tour (${run.url}) ended without a verdict: ${run.conclusion}`);
  }
  return { ...proof, remote: { run: run.url, runId: run.id, ref: run.ref, conclusion: run.conclusion } };
}

/** The `-f` inputs of one dispatch. @param {{leg: RemoteLeg, release: string, build: string, candidate: Candidate, paths: string, digest: string, request: string}} input */
export function dispatchInputs({ leg, release, build, candidate, paths, digest, request }) {
  return Object.entries({ leg, release, build, deployment_url: candidate.deployment.url, deployment_id: candidate.deployment.id,
    serial: String(candidate.serial), digest, request, paths }).flatMap(([key, value]) => ['-f', `${key}=${value}`]);
}

/** @param {string} url @returns {Promise<Health>} */
async function readHealth(url = PRIVATE_HEALTH) {
  try {
    const response = await fetch(url, { headers: { Origin: STAGING_ORIGIN }, cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    if (response.status !== 200) return { problem: `it answered ${String(response.status)}` };
    const body = await response.json();
    return { build: body.build, serial: body.serial, now: body.now, allowOrigin: response.headers.get('access-control-allow-origin') };
  } catch (error) { return { problem: `unread (${error instanceof Error ? error.message : String(error)})` }; }
}

/** @param {string[]} args @param {string} cwd */
const ghExec = (args, cwd) => execFileSync('gh', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 });

/** Find the newest file named `name` under `dir`. @param {string} dir @param {string} name @returns {string|undefined} */
function findFile(dir, name) {
  if (!existsSync(dir)) return undefined;
  const hits = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && entry.name === name)
    .map(entry => join(entry.parentPath, entry.name)).sort((a, b) => a.length - b.length);
  return hits[0];
}

/**
 * Dispatch one leg, wait for it and read its verdict. Writes `<dir>/verdict.json` (qualification) or `<dir>/zone-entry.json`
 * (zone-entry) and `logFile` the way the Mac's own legs do, and returns the judged verdict or proof.
 * @param {{leg: RemoteLeg, root: string, build: string, release: string, dir: string, logFile: string, log: (line: string) => void,
 *   ref?: string, gh?: (args: string[], cwd: string) => string, health?: () => Promise<Health>, pollMs?: number, deadlineMs?: number}} options
 */
export async function remoteLeg({ leg, root, build, release, dir, logFile, log, ref = process.env.WS_REMOTE_CANDIDATE_QA_REF || 'main',
  gh = ghExec, health = readHealth, pollMs = 20_000, deadlineMs = 90 * 60_000 }) {
  const candidate = checkedCandidate(root, build);
  const dist = join(root, 'dist');
  const { servedPaths } = await import('./page-release/hosts/workers.mjs');
  const served = servedPaths(dist);
  const request = `${build.slice(0, 8)}-${leg}-${Date.now().toString(36)}`;
  /** @type {string[]} */ const lines = [];
  const say = (/** @type {string} */ line) => { lines.push(line); log(line); };
  mkdirSync(dir, { recursive: true });
  const before = leg === 'qualification' ? await health() : {};
  gh(['workflow', 'run', WORKFLOW, '--ref', ref, ...dispatchInputs({ leg, release, build, candidate, paths: packPaths(served),
    digest: treeDigest(dist, served), request })], root);
  say(`remote-qa ${leg}: dispatched ${WORKFLOW}@${ref} for ${candidate.deployment.id} rooms/${String(candidate.serial)} (${request})`);
  const started = Date.now();
  /** @type {{databaseId: number, url: string, status: string, conclusion: string} | undefined} */ let found;
  try {
    while (found === undefined || found.status !== 'completed') {
      if (Date.now() - started > deadlineMs) throw new Error(`remote ${leg} did not finish within ${String(deadlineMs / 60_000)} minutes (${request})`);
      await delay(found === undefined ? Math.min(pollMs, 5000) : pollMs);
      if (found === undefined) {
        /** @type {{databaseId: number, url: string, status: string, conclusion: string, displayTitle: string}[]} */
        const runs = JSON.parse(gh(['run', 'list', '--workflow', WORKFLOW, '--event', 'workflow_dispatch', '-L', '30',
          '--json', 'databaseId,url,status,conclusion,displayTitle'], root));
        found = runs.find(row => row.displayTitle.includes(request));
        if (found !== undefined) say(`remote-qa ${leg}: run ${found.url}`);
        else if (Date.now() - started > 180_000) throw new Error(`the ${WORKFLOW} dispatch ${request} never appeared`);
      } else {
        found = { ...found, ...JSON.parse(gh(['run', 'view', String(found.databaseId), '--json', 'status,conclusion'], root)) };
      }
    }
    /** @type {Run} */
    const run = { id: found.databaseId, url: found.url, conclusion: found.conclusion, ref };
    say(`remote-qa ${leg}: ${run.conclusion} after ${((Date.now() - started) / 60_000).toFixed(1)} min`);
    const download = join(dir, 'remote');
    try { gh(['run', 'download', String(run.id), '-n', `candidate-qa-${leg}-${request}`, '-D', download], root); }
    catch (error) { say(`remote-qa ${leg}: no verdict artifact (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`); }
    const remoteLog = findFile(download, 'run.log');
    if (remoteLog !== undefined) lines.push(...readFileSync(remoteLog, 'utf8').trimEnd().split('\n').slice(-60));
    if (leg === 'qualification') {
      const file = findFile(download, 'verdict.json');
      const verdict = file === undefined ? undefined : JSON.parse(readFileSync(file, 'utf8'));
      const judged = readQualification({ verdict, build, release, candidate, before, after: await health(), run });
      if (judged.problem === undefined) {
        writeFileSync(join(dir, 'verdict.json'), `${JSON.stringify(judged, null, 2)}\n`);
        say(`remote-qa qualification: ${judged.hold ? `HOLD ${judged.findings.filter((/** @type {Finding} */ f) => holds([f])).map((/** @type {Finding} */ f) => `${f.severity} ${f.scenario} ${f.key}`).join(', ')}` : 'PASS'}`);
      } else say(`remote-qa qualification: ${judged.problem}`);
      return judged;
    }
    const file = findFile(download, 'zone-entry.json');
    const proof = readZoneEntry({ proof: file === undefined ? undefined : JSON.parse(readFileSync(file, 'utf8')), run });
    writeFileSync(join(dir, 'zone-entry.json'), `${JSON.stringify(proof, null, 2)}\n`);
    say(`remote-qa zone-entry: ${proof.pass === true ? 'PASS' : `HOLD ${proof.failure === undefined ? '' : `${String(proof.failure.from)} -> ${String(proof.failure.to)}`}`}`);
    return proof;
  } finally {
    writeFileSync(logFile, `${lines.join('\n')}\n`, { mode: 0o600 });
  }
}

async function cli() {
  /** @type {Map<string, string>} */ const args = new Map();
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i] ?? '', value = argv[i + 1];
    if (!['--root', '--leg', '--out', '--ref'].includes(name) || value === undefined) throw new Error(`Unknown or empty argument ${name}`);
    args.set(name.slice(2), value);
  }
  const root = resolve(args.get('root') ?? '.'), leg = args.get('leg'), out = args.get('out');
  if (leg === undefined || !(/** @type {readonly string[]} */ (REMOTE_LEGS)).includes(leg) || out === undefined) {
    throw new Error('Use --root <stage clone> --leg qualification|zone-entry --out <dir>');
  }
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const build = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const result = await remoteLeg({ leg: /** @type {RemoteLeg} */ (leg), root, build, release: `v${String(manifest.version)}`,
    dir: resolve(out, leg), logFile: resolve(out, `${leg}.log`), log: line => { console.log(line); },
    ...(args.has('ref') ? { ref: String(args.get('ref')) } : {}) });
  process.exitCode = result.problem === undefined && (leg === 'qualification' ? result.hold === false : result.pass === true) ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) await cli();
