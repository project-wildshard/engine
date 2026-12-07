#!/usr/bin/env node
// One release at a time (meta RETIRE-ODD-JOBS OJ5, D1; grill Q18). `release.sh vX.Y.Z ...` takes this lock for its
// whole run, under the shell's own pid, so every phase the run calls (the train, repo-kit's phases, the prune and npm
// steps, and a release.sh it starts itself) runs under it. A second start while the holder lives refuses and names it.
// A lock whose process is gone is stale and taken over. Meta's session brief reads the same file and prints
// "release vX.Y.Z running, lane L".
//
//   node src/scripts/release-lock.mjs take vX.Y.Z --pid <pid>     exit 0 taken (or already ours), 1 held by another run
//   node src/scripts/release-lock.mjs drop --pid <pid>            removes the lock only when <pid> holds it
//   node src/scripts/release-lock.mjs show                        prints the live holder, nothing when none
//
// The file is ~/.cache/wildshard/release.lock (WS_RELEASE_LOCK names another), a JSON line {pid, tag, lane, started}.
// It appears whole: a hard link of a file already written, so nobody reads it half-written. A child of the holding run
// carries WS_RELEASE_LOCK_PID, the holder's pid, and passes.
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @typedef {{ pid: number, tag: string, lane: string, started: string }} Holder */

/** The lock file. @param {NodeJS.ProcessEnv} [env] */
export const lockPath = (env = process.env) => env.WS_RELEASE_LOCK ?? join(homedir(), '.cache', 'wildshard', 'release.lock');

/** Is `pid` a live process? Another user's process (EPERM) counts as alive. @param {number} pid */
export function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error instanceof Error && 'code' in error && error.code === 'EPERM'; }
}

/** The holder written in the file, or undefined when there is none or it can't be read. @param {string} file @returns {Holder | undefined} */
export function readHolder(file) {
  try {
    const holder = JSON.parse(readFileSync(file, 'utf8'));
    return Number.isSafeInteger(holder?.pid) && holder.pid > 0 ? holder : undefined;
  } catch { return undefined; }
}

/** The live holder, or undefined when no release runs (no file, or its process is gone). @param {string} [file] */
export function running(file = lockPath()) {
  const holder = readHolder(file);
  return holder && alive(holder.pid) ? holder : undefined;
}

/**
 * Meta LEAN-RELEASE LR4 (D5): the release bot. The release command's prepare, tag and merge-back commits skip the agent-only
 * hooks (line width, the changelog push guard) when WS_RELEASE_BOT=1 and release.lock's live holder is the run that set
 * WS_RELEASE_LOCK_PID. The variable alone never passes. v0.1.108 and v0.1.112 held on the changelog guard, v0.1.115 on a
 * 72-column line. @param {NodeJS.ProcessEnv} [env] @param {string} [file]
 */
export function releaseBot(env = process.env, file = lockPath(env)) {
  if (env.WS_RELEASE_BOT !== '1') return false;
  const holder = running(file);
  return holder !== undefined && holder.pid === Number(env.WS_RELEASE_LOCK_PID);
}

/**
 * Take the lock for one run. A live holder refuses unless it is this run (same pid, or `parent` names it).
 * @param {{ file?: string, pid: number, tag: string, lane: string, parent?: number, now?: () => Date }} input
 * @returns {{ ok: true, took: boolean, stale?: Holder } | { ok: false, holder: Holder, message: string }}
 */
export function takeLock({ file = lockPath(), pid, tag, lane, parent, now = () => new Date() }) {
  mkdirSync(dirname(file), { recursive: true });
  const mine = `${file}.${pid}.${Math.random().toString(36).slice(2)}`;
  writeFileSync(mine, `${JSON.stringify({ pid, tag, lane, started: now().toISOString() })}\n`);
  /** @type {Holder | undefined} */ let stale;
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      try { linkSync(mine, file); return { ok: true, took: true, ...(stale ? { stale } : {}) }; } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
      }
      const holder = readHolder(file);
      if (holder && (holder.pid === pid || holder.pid === parent) && alive(holder.pid)) return { ok: true, took: false };
      if (holder && alive(holder.pid)) {
        return { ok: false, holder, message: `release: ${holder.tag} is running, lane ${holder.lane} (pid ${holder.pid}, since ${holder.started}); ` +
          'one release at a time (meta RETIRE-ODD-JOBS D1). Wait for it, or if it is wedged stop that process first; a lock whose process is gone is taken over.' };
      }
      // Gone or unreadable: take it over. Only the contender whose rename took this file drops it.
      const taken = `${file}.stale.${pid}`;
      try { renameSync(file, taken); } catch { continue; }
      const was = readHolder(taken);
      if (was && alive(was.pid)) { try { linkSync(taken, file); } catch { /* someone live holds it again */ } }
      else stale = was;
      rmSync(taken, { force: true });
    }
    throw new Error(`${file}: no stable holder after 100 tries`);
  } finally { rmSync(mine, { force: true }); }
}

/**
 * Drop the lock when `pid` holds it, so a finished run leaves none behind. v0.1.124's done release left its lock for
 * hours and meta's brief went on naming it whenever that pid was alive or reused (2026-12-06). Another holder's lock,
 * a parent release's included, stays. @param {{ file?: string, pid: number }} input @returns {boolean} dropped
 */
export function dropLock({ file = lockPath(), pid }) {
  if (readHolder(file)?.pid !== pid) return false;
  const taken = `${file}.drop.${pid}`;
  try { renameSync(file, taken); } catch { return false; }
  const was = readHolder(taken);
  // Taken over between the read and the rename: put the new holder's lock back.
  if (was?.pid !== pid) { try { linkSync(taken, file); } catch { /* a third run holds it now */ } }
  rmSync(taken, { force: true });
  return was?.pid === pid;
}

/** Drop this process's lock however it exits; 'exit' runs synchronous work only, which dropLock is. @param {string} [file] */
export function dropOnExit(file = lockPath()) {
  const pid = process.pid;
  process.on('exit', () => { dropLock({ file, pid }); });
}

function main(argv) {
  const [verb, tag] = argv;
  const file = lockPath();
  if (verb === 'show') {
    const holder = running(file);
    if (holder) console.log(`release ${holder.tag} running, lane ${holder.lane} (pid ${holder.pid}, since ${holder.started})`);
    return 0;
  }
  const at = argv.indexOf('--pid');
  const pid = Number(at > -1 ? argv[at + 1] : process.ppid);
  if (verb === 'drop' && Number.isSafeInteger(pid)) { dropLock({ file, pid }); return 0; }
  if (verb !== 'take' || !/^v\d+\.\d+\.\d+$/u.test(tag ?? '') || !Number.isSafeInteger(pid)) {
    console.error('usage: release-lock.mjs take vX.Y.Z --pid <pid> | drop --pid <pid> | show');
    return 2;
  }
  const parent = Number(process.env.WS_RELEASE_LOCK_PID) || undefined;
  const result = takeLock({ file, pid, tag, lane: process.env.WS_LANE_NAME || 'unnamed', parent });
  if (!result.ok) { console.error(result.message); return 1; }
  if (result.stale) console.error(`release: took over a stale lock from ${result.stale.tag}, lane ${result.stale.lane} (pid ${result.stale.pid} is gone)`);
  return 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
