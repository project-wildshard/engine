import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cancunHM, parseArgs, receiptLine, seconds } from '../../scripts/.kit/wait-for.mjs';

// meta LANE-TOKEN-EFFICIENCY LT1 (J541): one background wait that prints only the outcome.
const SCRIPT = fileURLToPath(new URL('../../scripts/.kit/wait-for.mjs', import.meta.url));
const lane = process.env.WS_LANE_NAME ?? 'wait-for-test';
mkdirSync(resolve('tmp', lane), { recursive: true });
const root = mkdtempSync(join(resolve('tmp', lane), 'wait-for-'));
after(() => rmSync(root, { recursive: true, force: true }));

/** Run wait-for to its end; resolves with its exit code and stdout. @param {string[]} args @param {NodeJS.ProcessEnv} [env] */
function run(args, env = {}) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (b) => (out += b));
    child.on('close', (code) => done({ code, out }));
  });
}

/** A stub `gh` that reports in_progress for `pending` polls, then completes with `conclusion`. */
function stubGh(name, pending, conclusion) {
  const bin = join(root, name);
  mkdirSync(bin, { recursive: true });
  const count = join(bin, 'polls');
  writeFileSync(count, '0');
  const jobs = conclusion === 'success' ? [{ name: 'test', conclusion: 'success' }] : [{ name: 'lint', conclusion: 'success' }, { name: 'test (shard)', conclusion: 'failure' }];
  // A .cjs body behind a shell shim: an extensionless file under a "type": "module" package loads as ESM.
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(join(bin, 'gh.cjs'))} "$@"\n`);
  writeFileSync(
    join(bin, 'gh.cjs'),
    `const fs = require('node:fs');
const args = process.argv.slice(2).join(' ');
if (args.includes('url,jobs')) { process.stdout.write(JSON.stringify({ url: 'https://github.com/o/r/actions/runs/7', jobs: ${JSON.stringify(jobs)} })); process.exit(0); }
const n = Number(fs.readFileSync(${JSON.stringify(count)}, 'utf8')) + 1;
fs.writeFileSync(${JSON.stringify(count)}, String(n));
process.stdout.write(JSON.stringify(n <= ${pending} ? { status: 'in_progress', conclusion: '' } : { status: 'completed', conclusion: ${JSON.stringify(conclusion)} }));
`,
  );
  chmodSync(join(bin, 'gh'), 0o755);
  return { PATH: `${bin}:${process.env.PATH}`, polls: () => Number(readFileSync(count, 'utf8')) };
}

test('a log that grows and ends in land DONE prints one line and exits 0', async () => {
  const log = join(root, 'land-done.log');
  const waiting = run(['--log', log, '--until', 'land DONE', '--fail', 'land STOP', '--timeout', '20s']);
  for (let i = 0; i < 40; i++) appendFileSync(log, `gate step ${i}\n`);
  await new Promise((r) => setTimeout(r, 300));
  appendFileSync(log, 'land DONE pushed main abc1234\n');
  const { code, out } = await waiting;
  assert.equal(code, 0);
  assert.deepEqual(out.trim().split('\n'), ['wait-for: land DONE pushed main abc1234']);
});

test('a log that ends in land STOP prints at most 31 lines and the path, exit 1', async () => {
  const log = join(root, 'land-stop.log');
  writeFileSync(log, Array.from({ length: 50 }, (_, i) => `gate line ${i}`).join('\n') + '\nland STOP: the gate is red\n');
  const { code, out } = await run(['--log', log, '--until', 'land DONE', '--fail', 'land STOP']);
  const lines = out.trim().split('\n');
  assert.equal(code, 1);
  assert.ok(lines.length <= 31, `${lines.length} lines`);
  assert.equal(lines.at(-2), 'land STOP: the gate is red');
  assert.equal(lines.at(-1), `wait-for: failed, log ${log}`);
});

// 12-02, lane opus-cookcache: a reused log's old STOP line ended a fresh wait at once. --new-only waits on what is
// appended after the wait starts; the default still reads the whole log, so a land that refused before the wait began
// is never missed.
test('--new-only ignores the lines a reused log already holds', async () => {
  const log = join(root, 'reused.log');
  writeFileSync(log, 'land STOP: an old refusal\nland DONE an old landing\n');
  const waiting = run(['--log', log, '--until', 'land DONE', '--fail', 'land STOP', '--new-only', '--timeout', '20s']);
  await new Promise((r) => setTimeout(r, 1500));
  appendFileSync(log, 'gate step\nland DONE pushed main def5678\n');
  const { code, out } = await waiting;
  assert.equal(code, 0);
  assert.deepEqual(out.trim().split('\n'), ['wait-for: land DONE pushed main def5678']);
  // A log truncated after the start is a fresh run, read from its top; a log made after the start is all new.
  const fresh = join(root, 'fresh.log');
  const later = run(['--log', fresh, '--until', 'land DONE', '--new-only', '--timeout', '20s']);
  await new Promise((r) => setTimeout(r, 300));
  writeFileSync(fresh, 'land DONE first line\n');
  assert.deepEqual((await later).out.trim().split('\n'), ['wait-for: land DONE first line']);
  assert.equal(parseArgs(['--log', 'x', '--until', 'D', '--new-only'])['new-only'], true);
  assert.throws(() => parseArgs(['--gh-run', '1', '-R', 'o/r', '--new-only']), /--new-only is for --log/u);
});

test('a missing log that never matches times out with its own exit code', async () => {
  const { code, out } = await run(['--log', join(root, 'never.log'), '--until', 'DONE', '--timeout', '1s']);
  assert.equal(code, 3);
  assert.match(out, /^wait-for: still waiting after 1s on /u);
});

test('a CI run that turns green after three polls prints one line, exit 0', async () => {
  const gh = stubGh('gh-green', 3, 'success');
  const { code, out } = await run(['--gh-run', '7', '-R', 'o/r', '--timeout', '20s'], { PATH: gh.PATH, WAIT_FOR_POLL_MS: '20' });
  assert.equal(code, 0);
  assert.equal(gh.polls(), 4);
  assert.deepEqual(out.trim().split('\n'), ['wait-for: https://github.com/o/r/actions/runs/7 success']);
});

test('a detached red run prints nothing and writes one RED line to the receipts', async () => {
  const gh = stubGh('gh-red', 2, 'failure');
  const receipts = join(root, 'receipts.log');
  const { code, out } = await run(['--gh-run', '7', '-R', 'o/r', '--detach', '--row', 'LT1', '--lane', 'opus-x', '--receipts', receipts, '--timeout', '20s'], {
    PATH: gh.PATH,
    WAIT_FOR_POLL_MS: '20',
    CLAUDE_PID: '1',
  });
  assert.equal(code, 0);
  assert.equal(out, '');
  // Up to the run's own 20 s timeout: macOS's first exec of a freshly written stub takes seconds (12-02, 6 s).
  for (let i = 0; i < 800 && !existsSync(receipts); i++) await new Promise((r) => setTimeout(r, 25));
  const lines = readFileSync(receipts, 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\d\d:\d\d Cancún opus-x RED LT1 https:\/\/github\.com\/o\/r\/actions\/runs\/7 test \(shard\)$/u);
});

test('arguments, durations and receipt lines', () => {
  assert.equal(seconds('90s'), 90);
  assert.equal(seconds('9m'), 540);
  assert.equal(seconds('1h'), 3600);
  assert.ok(Number.isNaN(seconds('soon')));
  assert.equal(parseArgs(['--log', 'x', '--until', 'DONE']).timeout, 540);
  assert.equal(parseArgs(['--gh-run', '1', '-R', 'o/r', '--detach', '--row', 'R1', '--lane', 'l']).timeout, 3600);
  assert.throws(() => parseArgs(['--log', 'x']), /--until/u);
  assert.throws(() => parseArgs(['--log', 'x', '--until', 'D', '--detach', '--row', 'R', '--lane', 'l']), /--detach is for --gh-run/u);
  assert.throws(() => parseArgs(['--gh-run', '1']), /-R/u);
  const now = new Date('2026-11-29T23:05:00Z');
  assert.equal(cancunHM(now), '18:05');
  assert.equal(receiptLine({ row: 'R1', lane: 'l' }, { code: 0, url: 'u', failed: [] }, now), '18:05 Cancún l CI-GREEN R1 u');
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--bogus']).status, 2);
});
