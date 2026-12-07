// @vitest-environment node
// Meta odd jobs 11-30 row 10: docs/server-release.md finishes a release with `src/scripts/release.sh vX.Y.Z --merge-back`,
// but the wrapper handed every argument to release-train.ts, which refused `--merge-back` as an unknown option. The
// wrapper now sends repo-kit's phases to repo-kit's helper; after a merge-back it prunes the superseded release branches
// (row 12) and proves npm latest (row 11). Stubs stand in for every script it runs: nothing merges, prunes or publishes.
import {spawn, spawnSync} from 'node:child_process';
import {chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, expect, test} from 'vitest';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, {recursive: true, force: true}); });

/** An engine checkout holding the real wrapper beside a repo-kit folder, every script it calls a stub that logs its argv. */
function rig(kitExit = 0, guardExit = 0) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-sh-')));
  roots.push(root);
  const engine = join(root, 'engine'), scripts = join(engine, 'src/scripts'), log = join(root, 'calls.log');
  mkdirSync(join(scripts, 'page-release'), {recursive: true});
  mkdirSync(join(root, 'repo-kit'));
  copyFileSync(join(import.meta.dirname, '../src/scripts/release.sh'), join(scripts, 'release.sh'));
  copyFileSync(join(import.meta.dirname, '../src/scripts/release-lock.mjs'), join(scripts, 'release-lock.mjs'));
  const stub = (name: string) => `(await import('node:fs')).appendFileSync(${JSON.stringify(log)}, ${JSON.stringify(name)} + ' ' + process.argv.slice(2).join(' ') + '\\n');\n`;
  writeFileSync(join(scripts, 'release-train.ts'), stub('train'));
  writeFileSync(join(scripts, 'release-prune.mjs'), stub('prune'));
  writeFileSync(join(scripts, 'page-release/npm-final.mjs'), stub('npm'));
  writeFileSync(join(scripts, 'published-guard.mjs'), `${stub('guard')}process.exitCode = ${guardExit};\n`);
  writeFileSync(join(scripts, 'release-production.mjs'), stub('production'));
  mkdirSync(join(root, 'meta/scripts'), {recursive: true});
  writeFileSync(join(root, 'meta/scripts/ship-nudge.mjs'), stub('nudge'));
  writeFileSync(join(root, 'repo-kit/release.sh'), `#!/usr/bin/env bash\necho "kit $*" >> ${JSON.stringify(log)}\nexit ${kitExit}\n`);
  chmodSync(join(root, 'repo-kit/release.sh'), 0o755);
  const lock = join(root, 'release.lock');
  const env = {...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !['WS_REPO_KIT_RELEASE', 'WS_RELEASE_LOCK_PID'].includes(key))), WS_RELEASE_LOCK: lock, WS_LANE_NAME: 'sonnet-rel-test', WS_META_ROOT: join(root, 'meta')};
  const run = (...args: string[]) => {
    const result = spawnSync('bash', [join(scripts, 'release.sh'), ...args], {cwd: engine, encoding: 'utf8', env});
    let calls: string[] = [];
    try { calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean); } catch { /* nothing ran */ }
    rmSync(log, {force: true});
    return {status: result.status, stderr: result.stderr, calls};
  };
  spawnSync('git', ['init', '--quiet', engine], {env});
  return {run, lock, env, engine, script: join(scripts, 'release.sh'), scripts};
}

test('the documented merge-back reaches repo-kit, prunes superseded release branches, proves npm latest, then nudges the Ship rows (meta OJ7)', () => {
  const {run} = rig();
  expect(run('v0.1.105', '--merge-back')).toEqual({status: 0, stderr: '', calls: ['guard v0.1.105 --step=merge-back', 'kit v0.1.105 --merge-back', 'prune v0.1.105', 'npm v0.1.105 --detach', 'nudge --release v0.1.105 --send']});
});

test("repo-kit's other phases go to repo-kit alone; the train keeps every other call", () => {
  const {run} = rig();
  expect(run('v0.1.106', '--prepare', '--from', 'abc', '--notes', 'n.md').calls).toEqual(['kit v0.1.106 --prepare --from abc --notes n.md']);
  expect(run('v0.1.106', '--finish').calls).toEqual(['kit v0.1.106 --finish']);
  expect(run('v0.1.106', '--published').calls).toEqual(['guard v0.1.106 --step=published', 'kit v0.1.106 --published']);
  expect(run('v0.1.106', '--notes', 'n.md', '--require', 'abc').calls).toEqual(['train v0.1.106 --notes n.md --require abc']);
});

// The kit handoff runs the kit as a child while the run holds release.lock (8eb72a4a7); the bare kit line after it is
// --merge-back's alone, so no phase reaches the kit twice, even when the kit fails.
test('with the lock held, each kit phase reaches repo-kit once, and a failing kit is not run again', () => {
  const {run, lock} = rig();
  for (const phase of ['--prepare', '--finish', '--published', '--merge-back']) {
    expect(run('v0.1.108', phase).calls.filter(call => call.startsWith('kit '))).toEqual([`kit v0.1.108 ${phase}`]);
    expect(existsSync(lock)).toBe(false);
  }
  const failing = rig(3);
  const result = failing.run('v0.1.108', '--finish');
  expect(result.status).toBe(3);
  expect(result.calls).toEqual(['kit v0.1.108 --finish']);
});

// Meta FAST-ENGINE-RELEASE FER1: v0.1.107's lane waited 58 minutes in --published before production; it now refuses.
test('--published refuses before production serves the tag, and never reaches repo-kit', () => {
  const {run} = rig(0, 1);
  expect(run('v0.1.107', '--published')).toMatchObject({status: 1, calls: ['guard v0.1.107 --step=published']});
  // FER10: nor does a merge-back finish a release whose page is not live (v0.1.107).
  expect(run('v0.1.107', '--merge-back')).toMatchObject({status: 1, calls: ['guard v0.1.107 --step=merge-back']});
});

test('--production runs the one production half, for the hand path and the timer alike (FER9, FER10)', () => {
  const {run} = rig();
  expect(run('v0.1.107', '--production').calls).toEqual(['production v0.1.107 --production']);
});

test('a refused merge-back prunes nothing and fails', () => {
  const {run} = rig(1);
  const result = run('v0.1.105', '--merge-back');
  expect(result.status).toBe(1);
  expect(result.calls).toEqual(['guard v0.1.105 --step=merge-back', 'kit v0.1.105 --merge-back']);
});

// Meta RETIRE-ODD-JOBS OJ5 (D1): one release at a time. The run takes a lock under its own pid; a second start refuses
// while the first lives and names it; a lock whose process is gone is taken over. The lock is a temp file here, never
// the real ~/.cache/wildshard/release.lock.
test('a second start refuses and names the running release; nothing runs', () => {
  const {run, lock} = rig();
  writeFileSync(lock, `${JSON.stringify({pid: process.pid, tag: 'v0.1.106', lane: 'sonnet-rel106', started: '2026-11-30T16:32:00.000Z'})}\n`);
  const result = run('v0.1.107', '--notes', 'n.md');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('release: v0.1.106 is running, lane sonnet-rel106');
  expect(result.calls).toEqual([]);
  expect(run('v0.1.107', '--notes', 'n.md', '--dry-run').calls, 'a dry run takes no lock').toEqual(['train v0.1.107 --notes n.md --dry-run']);
});

test('a stale lock is taken over; the run holds the lock under its own pid', () => {
  const {run, lock} = rig();
  const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], {encoding: 'utf8'});
  writeFileSync(lock, `${JSON.stringify({pid: Number(dead.stdout), tag: 'v0.1.105', lane: 'gone', started: '2026-11-30T10:00:00.000Z'})}\n`);
  const result = run('v0.1.107', '--notes', 'n.md');
  expect(result.status).toBe(0);
  expect(result.stderr).toContain('took over a stale lock from v0.1.105, lane gone');
  expect(result.calls).toEqual(['train v0.1.107 --notes n.md']);
  expect(existsSync(lock), 'a finished run drops its lock').toBe(false);
  expect(run('v0.1.108', '--finish')).toMatchObject({status: 0, calls: ['kit v0.1.108 --finish']});
  expect(existsSync(lock)).toBe(false);
});

// 2026-12-06: v0.1.124 finished but its lock stayed (release.sh exec'd into its phase, so nothing dropped it), and meta's
// brief named a done release as running. A locked run now waits on its phase, drops its own lock and passes a stop on.
test('a run holds the lock under its own pid while its phase runs, and drops it after, whatever the phase exits', () => {
  const {run, lock, scripts} = rig();
  writeFileSync(join(scripts, 'release-train.ts'), `const fs = await import('node:fs');
fs.writeFileSync(${JSON.stringify(`${lock}.seen`)}, fs.readFileSync(${JSON.stringify(lock)}, 'utf8'));
process.exitCode = 3;\n`);
  const result = run('v0.1.109', '--notes', 'n.md');
  expect(result.status, 'the phase status passes through').toBe(3);
  const seen = JSON.parse(readFileSync(`${lock}.seen`, 'utf8'));
  expect(seen).toMatchObject({tag: 'v0.1.109', lane: 'sonnet-rel-test'});
  expect(seen.pid, 'held by the shell, not the phase').not.toBe(process.pid);
  expect(existsSync(lock)).toBe(false);
});

test("a nested run under a live parent's lock leaves that lock in place", () => {
  const {lock, env, engine, script} = rig();
  writeFileSync(lock, `${JSON.stringify({pid: process.pid, tag: 'v0.1.110', lane: 'parent', started: '2026-12-06T23:00:00.000Z'})}\n`);
  const result = spawnSync('bash', [script, 'v0.1.110', '--finish'], {cwd: engine, encoding: 'utf8', env: {...env, WS_RELEASE_LOCK_PID: String(process.pid)}});
  expect(result.status).toBe(0);
  expect(JSON.parse(readFileSync(lock, 'utf8'))).toMatchObject({pid: process.pid, lane: 'parent'});
});

test('a stop sent to the run reaches its phase, and the lock drops', async () => {
  const {lock, env, engine, script, scripts} = rig();
  const ready = `${lock}.ready`, stopped = `${lock}.stopped`;
  writeFileSync(join(scripts, 'release-train.ts'), `const fs = await import('node:fs');
process.on('SIGTERM', () => { fs.writeFileSync(${JSON.stringify(stopped)}, 'term'); process.exit(143); });
fs.writeFileSync(${JSON.stringify(ready)}, '1'); setTimeout(() => {}, 20_000);\n`);
  const child = spawn('bash', [script, 'v0.1.111', '--notes', 'n.md'], {cwd: engine, env, stdio: 'ignore'});
  for (let tries = 0; !existsSync(ready) && tries < 200; tries++) await new Promise(done => setTimeout(done, 25));
  expect(existsSync(ready)).toBe(true);
  const status = new Promise<number | null>(done => child.on('close', done));
  child.kill('SIGTERM');
  expect(await status).toBe(143);
  expect(readFileSync(stopped, 'utf8')).toBe('term');
  expect(existsSync(lock)).toBe(false);
});

test('dropLock removes only its own pid\'s lock', async () => {
  const {dropLock, takeLock} = await import('../src/scripts/release-lock.mjs');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-lock-')));
  roots.push(root);
  const file = join(root, 'release.lock');
  expect(dropLock({file, pid: process.pid}), 'no lock').toBe(false);
  takeLock({file, pid: process.pid, tag: 'v1.0.0', lane: 'a'});
  expect(dropLock({file, pid: process.pid + 100_000}), 'another pid').toBe(false);
  expect(existsSync(file)).toBe(true);
  expect(dropLock({file, pid: process.pid})).toBe(true);
  expect(existsSync(file)).toBe(false);
});

test('takeLock: a live holder refuses others, passes itself and its child; running() reads only a live holder', async () => {
  const {takeLock, running} = await import('../src/scripts/release-lock.mjs');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'release-lock-')));
  roots.push(root);
  const file = join(root, 'release.lock');
  expect(running(file)).toBeUndefined();
  expect(takeLock({file, pid: process.pid, tag: 'v1.0.0', lane: 'a'})).toEqual({ok: true, took: true});
  expect(running(file)).toMatchObject({tag: 'v1.0.0', lane: 'a', pid: process.pid});
  expect(takeLock({file, pid: process.pid, tag: 'v1.0.0', lane: 'a'})).toEqual({ok: true, took: false});
  expect(takeLock({file, pid: process.pid + 100_000, tag: 'v1.0.0', lane: 'a', parent: process.pid})).toEqual({ok: true, took: false});
  expect(takeLock({file, pid: process.pid + 100_000, tag: 'v1.0.1', lane: 'b'})).toMatchObject({ok: false, holder: {tag: 'v1.0.0', lane: 'a'}});
});
