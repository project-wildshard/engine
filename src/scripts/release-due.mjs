#!/usr/bin/env node
// The release clock (MA10, J391; meta LEAN-RELEASE D1: at most one cut an hour). Report only: release-now.mjs and the
// train read it; nothing schedules it.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

const HOUR = 3_600_000;
/** @param {{tag:string, build:string, cutAt:string, newCommits:number}} latest @param {number} now */
export function releaseDue(latest, now) {
  const cut = Date.parse(latest.cutAt);
  if (!Number.isFinite(cut) || !Number.isFinite(now) || !Number.isSafeInteger(latest.newCommits) || latest.newCommits < 0) throw new Error('Invalid release clock or commit count');
  const opens = cut + HOUR;
  const status = latest.newCommits === 0 ? 'no-change' : now < opens ? 'waiting' : 'due';
  return { ...latest, status, opens: new Date(opens).toISOString() };
}
/** Semantic version order includes a prepared branch; ignore unrelated and prerelease refs. @param {string[]} refs */
export function latestReleaseRef(refs) {
  return refs.map(ref => ({ ref, match: /^refs\/(?:tags\/|heads\/release\/|remotes\/origin\/release\/)(v\d+\.\d+\.\d+)$/u.exec(ref) }))
    .filter(row => row.match !== null).sort((a, b) => {
      const av = a.match?.[1]?.slice(1).split('.').map(Number) ?? [], bv = b.match?.[1]?.slice(1).split('.').map(Number) ?? [];
      for (let i = 0; i < 3; i++) { const difference = (bv[i] ?? 0) - (av[i] ?? 0); if (difference !== 0) return difference; }
      return a.ref.localeCompare(b.ref);
    })[0]?.ref;
}
/** Meta FAST-ENGINE-RELEASE FER18: the tags a receipt says were superseded (`SUPERSEDED vX.Y.Z by vX.Y.Z`). v0.1.108 never left
 * staging and was superseded by v0.1.109 at 04:28 UTC 12-01, yet its prepared branch still counted as the newest cut: MA10 refused
 * v0.1.109's cut as "waiting", and the release timer read a cut 0 h old. @param {string} log @returns {string[]} */
export function supersededTags(log) {
  return [...new Set([...log.matchAll(/ SUPERSEDED (v\d+\.\d+\.\d+) by v\d+\.\d+\.\d+/gu)].map(row => row[1] ?? ''))];
}
/** The one receipt line a supersede writes. @param {string} tag @param {string} by @param {string} why */
export function supersedeLine(tag, by, why) {
  if (!/^v\d+\.\d+\.\d+$/u.test(tag) || !/^v\d+\.\d+\.\d+$/u.test(by) || tag === by) throw new Error('Usage: release-due.mjs --supersede vX.Y.Z --by vX.Y.Z [--why <text>]');
  return `SUPERSEDED ${tag} by ${by}${why === '' ? '' : ` (${why})`}; it counts as no release: no rerun, and the cadence reads the cut before it (meta FAST-ENGINE-RELEASE FER18)`;
}
/** A superseded cut is no release: the clock runs from the cut before it, and the next version still comes after it.
 * @param {string[]} refs @param {(args:string[])=>string} readGit @param {number} now @param {readonly string[]} [superseded] */
export function releaseDueFromRefs(refs, readGit, now, superseded = []) {
  const ref = latestReleaseRef(refs.filter(row => !superseded.includes(row.split('/').at(-1) ?? '')));
  if (ref === undefined) throw new Error('No prepared or tagged release');
  const tag = ref.split('/').at(-1) ?? '', build = readGit(['rev-parse', `${ref}^{commit}`]);
  const cutAt = new Date(Number(readGit(['show', '-s', '--format=%ct', build])) * 1000).toISOString();
  const newCommits = Number(readGit(['rev-list', '--no-merges', '--count', `${build}..refs/remotes/origin/main`]));
  const [a = 0, b = 0, c = 0] = (latestReleaseRef(refs)?.split('/').at(-1) ?? tag).slice(1).split('.').map(Number);
  return { ...releaseDue({ tag, build, cutAt, newCommits }, now), next: `v${a}.${b}.${c + 1}` };
}
/** @param {string} value */
function mexico(value) { return `${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Cancun', dateStyle: 'short', timeStyle: 'short', hour12: false }).format(new Date(value))} Cancún`; }
/** @param {ReturnType<typeof releaseDue>} result */
export function reminderLine(result) { return `MA10 ${result.status}: ${result.tag} ${result.build.slice(0, 8)}, ${result.newCommits} new commits; next cut from ${mexico(result.opens)}, at most one an hour (meta LEAN-RELEASE D1); green main required`; }
/** @param {string[]} args @param {string} root */
function git(args, root) {
  return execFileSync('git', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 25_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', SSH_ASKPASS_REQUIRE: 'never' },
  }).trim();
}
/** @param {string} root @param {typeof git} runGit */
export function refreshReminderRefs(root, runGit = git) {
  try {
    runGit(['fetch', '--quiet', '--no-write-fetch-head', '--no-recurse-submodules', '--tags',
      'origin', 'refs/heads/main:refs/remotes/origin/main',
      '+refs/heads/release/*:refs/remotes/origin/release/*'], root);
    return true;
  } catch {
    return false;
  }
}
/** @param {string[]} args */
export function main(args) {
  const root = resolve(import.meta.dirname, '..', '..'), home = homedir();
  const log = join(home, '.cache/wildshard/lane-receipts.log');
  if (args[0] === '--supersede') {
    // FER18: whoever supersedes a cut writes its receipt with this one command, never by hand.
    const flag = (/** @type {string} */ name) => { const at = args.indexOf(name); return at < 0 ? undefined : args[at + 1]; };
    const line = supersedeLine(args[1] ?? '', flag('--by') ?? '', flag('--why') ?? '');
    mkdirSync(dirname(log), { recursive: true });
    appendFileSync(log, `${new Date().toISOString().slice(11, 16)} UTC ${process.env.WS_LANE_NAME || 'release-due'} ${line}\n`);
    console.log(line);
    return undefined;
  }
  if (args.some(arg => arg !== '--json')) throw new Error('Usage: release-due.mjs [--json] | --supersede vX.Y.Z --by vX.Y.Z [--why <text>]');
  refreshReminderRefs(root);
  const refs = git(['for-each-ref', '--format=%(refname)', 'refs/tags', 'refs/heads/release', 'refs/remotes/origin/release'], root).split('\n');
  const result = releaseDueFromRefs(refs, gitArgs => git(gitArgs, root), Date.now(), supersededTags(existsSync(log) ? readFileSync(log, 'utf8') : ''));
  console.log(args.includes('--json') ? JSON.stringify(result) : reminderLine(result));
  return result;
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
