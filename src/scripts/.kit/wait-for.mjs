#!/usr/bin/env node
// wait-for: one wait that blocks until something finishes and prints only the outcome (meta
// LANE-TOKEN-EFFICIENCY LT1, J541). A lane starts it once, in the background, and ends its turn; the
// finished task wakes the lane. Never a loop of tails, sleeps or `gh run view` calls.
//
//   node wait-for.mjs --log <file> --until <regex> [--fail <regex>] [--timeout <dur>] [--new-only]
//       a land, push or gate log: exit 0 on a line matching --until, 1 on one matching --fail. It reads the
//       whole log, so a land that refused before the wait began is never missed; on a reused or appended
//       log, --new-only reads only what is written after the wait starts, so an old STOP line never ends a
//       fresh wait (12-02, lane opus-cookcache).
//   node wait-for.mjs --gh-run <id> -R <owner/repo> [--timeout <dur>]
//       a CI run: `gh run view --json status,conclusion` every 60 s inside this script
//   node wait-for.mjs --gh-run <id> -R <owner/repo> --detach --row <row> --lane <lane>
//       after a push: runs detached and prints nothing. Green appends `<HH:MM> Cancún <lane> CI-GREEN <row>
//       <url>` to lane-receipts.log; red appends `… RED <row> <url> <failed job>`, which the lane's
//       receipt wait catches. A red after the lane stopped is a fix row in the pushing plan (J422).
//
// --timeout: 90s, 9m, 1h; default 9m in the foreground (under the 10-minute tool limit) and 60m detached.
// Output: one line on success; on failure at most 30 tail lines and the log's path; on timeout one
// `still waiting` line. Exit 0 done, 1 failed, 2 bad arguments, 3 still waiting.
// --receipts <file> (or WS_RECEIPTS) moves the receipts file, for tests.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXIT = { done: 0, failed: 1, usage: 2, waiting: 3 };
const TAIL = 30;

/** Seconds in `90s`, `9m`, `1h` or a bare number of seconds; NaN when unreadable. @param {string} text */
export function seconds(text) {
  const m = /^(\d+(?:\.\d+)?)([smh]?)$/u.exec(String(text));
  if (!m) return Number.NaN;
  return Number(m[1]) * ({ '': 1, s: 1, m: 60, h: 3600 })[m[2] ?? ''];
}

/** @param {string[]} argv */
export function parseArgs(argv) {
  /** @type {Record<string, string|boolean>} */
  const o = {};
  const flags = new Set(['--detach', '--new-only']);
  const valued = new Set(['--log', '--until', '--fail', '--gh-run', '-R', '--repo', '--timeout', '--row', '--lane', '--receipts']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (flags.has(a)) o[a.slice(2)] = true;
    else if (valued.has(a) && i + 1 < argv.length) o[a === '-R' ? 'repo' : a.replace(/^--/u, '')] = argv[++i] ?? '';
    else throw new Error(`unknown or incomplete argument ${a}`);
  }
  if (Boolean(o.log) === Boolean(o['gh-run'])) throw new Error('give exactly one of --log <file> or --gh-run <id>');
  if (o.log && !o.until) throw new Error('--log needs --until <regex>');
  if (o['gh-run'] && !o.repo) throw new Error('--gh-run needs -R <owner/repo>');
  if (o.detach && !(o['gh-run'] && o.row && o.lane)) throw new Error('--detach is for --gh-run, with --row and --lane');
  if (o['new-only'] && !o.log) throw new Error('--new-only is for --log');
  const timeout = o.timeout === undefined ? (o.detach ? 3600 : 540) : seconds(String(o.timeout));
  if (!(timeout > 0)) throw new Error(`--timeout ${String(o.timeout)} is not a duration like 90s, 9m or 1h`);
  return { ...o, timeout };
}

const sleeper = new Int32Array(new SharedArrayBuffer(4));
/** @param {number} ms */
const sleep = (ms) => Atomics.wait(sleeper, 0, 0, ms);

/** `HH:MM` in Cancún time (UTC-5, no DST). @param {Date} now */
export function cancunHM(now = new Date()) {
  return new Date(now.getTime() - 5 * 3600_000).toISOString().slice(11, 16);
}

/**
 * Wait on a growing log. Reads only the new bytes each poll; a line matching `fail` ends it red, one
 * matching `until` ends it green. With `new-only`, the bytes already there at the start are skipped.
 * @param {{log:string, until:string, fail?:string, timeout:number, 'new-only'?:boolean}} o @returns {{code:number, out:string[]}}
 */
export function waitLog(o, pollMs = 500) {
  const until = new RegExp(o.until, 'u');
  const fail = o.fail ? new RegExp(o.fail, 'u') : undefined;
  const end = Date.now() + o.timeout * 1000;
  /** @type {string[]} */
  const tail = [];
  let offset = o['new-only'] && existsSync(o.log) ? statSync(o.log).size : 0;
  let partial = '';
  for (;;) {
    if (existsSync(o.log)) {
      const fd = openSync(o.log, 'r');
      try {
        const size = fstatSync(fd).size;
        if (size < offset) offset = 0; // truncated: a fresh run
        if (size > offset) {
          const buf = Buffer.alloc(size - offset);
          readSync(fd, buf, 0, buf.length, offset);
          offset = size;
          const lines = (partial + buf.toString('utf8')).split('\n');
          partial = lines.pop() ?? '';
          for (const line of lines) {
            tail.push(line);
            if (tail.length > TAIL) tail.shift();
            if (fail?.test(line)) return { code: EXIT.failed, out: [...tail, `wait-for: failed, log ${o.log}`] };
            if (until.test(line)) return { code: EXIT.done, out: [`wait-for: ${line.trim()}`] };
          }
        }
      } finally {
        closeSync(fd);
      }
    }
    if (Date.now() >= end) return { code: EXIT.waiting, out: [`wait-for: still waiting after ${o.timeout}s on ${o.log}`] };
    sleep(Math.min(pollMs, Math.max(1, end - Date.now())));
  }
}

/** @param {string[]} args @returns {any} */
function gh(args) {
  const r = spawnSync('gh', args, { encoding: 'utf8', timeout: 60_000 });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || `gh exited ${String(r.status)}`).trim().split('\n').pop());
  return JSON.parse(r.stdout);
}

/**
 * Wait on a CI run: one `gh run view --json status,conclusion` per poll (60 s; WAIT_FOR_POLL_MS for tests).
 * @param {{'gh-run':string, repo:string, timeout:number}} o
 * @returns {{code:number, out:string[], url:string, failed:string[]}}
 */
export function waitRun(o, pollMs = Number(process.env.WAIT_FOR_POLL_MS) || 60_000) {
  const id = String(o['gh-run']);
  const end = Date.now() + o.timeout * 1000;
  let last = '';
  for (;;) {
    try {
      const run = gh(['run', 'view', id, '-R', o.repo, '--json', 'status,conclusion']);
      if (run.status === 'completed') {
        const info = gh(['run', 'view', id, '-R', o.repo, '--json', 'url,jobs']);
        const url = String(info.url ?? `run ${id}`);
        /** @type {string[]} */
        const failed = (info.jobs ?? []).filter((/** @type {any} */ j) => !['success', 'skipped', 'neutral'].includes(j.conclusion)).map((/** @type {any} */ j) => String(j.name));
        if (run.conclusion === 'success') return { code: EXIT.done, out: [`wait-for: ${url} success`], url, failed: [] };
        return { code: EXIT.failed, out: [`wait-for: ${url} ${String(run.conclusion)}: ${failed.join(', ') || 'no failed job named'}`], url, failed };
      }
      last = String(run.status);
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    if (Date.now() >= end) return { code: EXIT.waiting, out: [`wait-for: still waiting after ${o.timeout}s on run ${id} (${last})`], url: `run ${id}`, failed: [] };
    sleep(Math.min(pollMs, Math.max(1, end - Date.now())));
  }
}

/** The receipt line a detached CI wait leaves. @param {{row:string, lane:string}} o @param {{code:number, url:string, failed:string[]}} r */
export function receiptLine(o, r, now = new Date()) {
  const head = `${cancunHM(now)} Cancún ${o.lane}`;
  if (r.code === EXIT.done) return `${head} CI-GREEN ${o.row} ${r.url}`;
  if (r.code === EXIT.failed) return `${head} RED ${o.row} ${r.url} ${r.failed.join(', ') || 'no failed job named'}`;
  return `${head} NOTE ${o.row} CI still running after the wait-for timeout: ${r.url}`;
}

/** @param {string[]} argv */
export function main(argv) {
  /** @type {any} */
  let o;
  try {
    o = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`wait-for: ${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT.usage;
  }
  if (o.detach) {
    // Its own process group and no Claude session markers: the session-cleanup hooks kill only marked
    // processes and their groups, and this wait must outlive the lane that pushed (J541 (3)).
    const env = { ...process.env, WAIT_FOR_DETACHED: '1' };
    for (const marker of ['CLAUDECODE', 'CLAUDE_PID', 'CLAUDE_CODE_SESSION_ID']) delete env[marker];
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...argv.filter((a) => a !== '--detach'), '--receipts', o.receipts ?? receiptsPath()], {
      detached: true,
      stdio: 'ignore',
      env,
    });
    child.unref();
    return EXIT.done;
  }
  if (process.env.WAIT_FOR_DETACHED === '1') {
    const r = waitRun(o);
    appendFileSync(o.receipts ?? receiptsPath(), `${receiptLine(o, r)}\n`);
    return r.code;
  }
  const r = o.log ? waitLog(o) : waitRun(o);
  process.stdout.write(`${r.out.join('\n')}\n`);
  return r.code;
}

function receiptsPath() {
  return process.env.WS_RECEIPTS ?? join(homedir(), '.cache/wildshard/lane-receipts.log');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
