// @vitest-environment node
// Meta LEAN-RELEASE LR4 (D5): the release command's prepare, tag and merge-back commits skip the agent-only hooks (line
// width, the changelog push guard) by WS_RELEASE_BOT=1, read only while release.lock's live holder set it. Each hook runs
// with the variable and the lock (passes) and with the variable alone (refuses). A temp lock file; nothing is pushed.
// oxlint-disable-next-line import/no-nodejs-modules -- Runs the real hooks.
import {execFileSync, spawnSync} from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- A temp lock and message.
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Temp paths.
import {tmpdir} from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- Repo paths.
import {join} from 'node:path';
import {afterAll, expect, test} from 'vitest';
import {releaseBot} from '../src/scripts/release-lock.mjs';

const root = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'release-bot-'));
afterAll(() => { rmSync(dir, {recursive: true, force: true}); });
const lock = join(dir, 'release.lock'), none = join(dir, 'none.lock');
writeFileSync(lock, `${JSON.stringify({pid: process.pid, tag: 'v9.9.9', lane: 'test', started: new Date().toISOString()})}\n`);
const base = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:SKIP|ALLOW)_|^WS_RELEASE/u.test(name)));
const bot = {...base, WS_RELEASE_BOT: '1', WS_RELEASE_LOCK_PID: String(process.pid)};
const withLock = {...bot, WS_RELEASE_LOCK: lock}, alone = {...bot, WS_RELEASE_LOCK: none};

test('releaseBot: the variable and its live lock, never the variable alone', () => {
  expect(releaseBot(withLock)).toBe(true);
  expect(releaseBot(alone)).toBe(false);
  expect(releaseBot({...withLock, WS_RELEASE_LOCK_PID: '1'})).toBe(false);
  expect(releaseBot({...withLock, WS_RELEASE_BOT: ''})).toBe(false);
});

test('the commit-message hook: a 90-column body line passes under the lock, refuses on the variable alone', () => {
  const message = join(dir, 'MSG');
  writeFileSync(message, `chore(release): merge v9.9.9\n\n- ${'word '.repeat(18)}\n`);
  const run = (env: NodeJS.ProcessEnv) => spawnSync(process.execPath, [join(root, '.githooks/check-commit-message.mjs'), message], {cwd: root, env, encoding: 'utf8'});
  expect(run(withLock).status).toBe(0);
  const refused = run(alone);
  expect(refused.status).toBe(1);
  expect(refused.stderr).toMatch(/72/u);
});

test('the changelog push guard: a tag with no section passes under the lock, refuses on the variable alone', () => {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
  const refs = `refs/tags/v9.9.9 ${head} refs/tags/v9.9.9 ${'0'.repeat(40)}\n`;
  const run = (env: NodeJS.ProcessEnv) => spawnSync(process.execPath, [join(root, 'src/scripts/changelog.mjs'), 'refs'], {cwd: root, env, input: refs, encoding: 'utf8'});
  expect(run(withLock).status).toBe(0);
  const refused = run(alone);
  expect(refused.status).toBe(1);
  expect(refused.stderr).toMatch(/v9\.9\.9/u);
});
